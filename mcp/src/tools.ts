import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type {
  ApiOperationEntry,
  CliCommandEntry,
  DocSectionEntry,
  EntryKind,
  IndexEntry,
  SearchIndex,
  SearchResult,
} from "./searchIndex.ts";

export interface ToolContext {
  index: SearchIndex;
  /** Returns the L2-normalized embedding of a query for the given kind */
  embedQuery(kind: EntryKind, query: string): Promise<Float32Array>;
  /** Counts a tool call against the caller's rate limit */
  allowCall(): boolean;
}

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const query = z
  .string()
  .trim()
  .min(2)
  .max(500)
  .describe(
    "What you are looking for, in natural language (English works best)",
  );

const limit = z
  .number()
  .int()
  .min(1)
  .max(20)
  .default(5)
  .describe("Maximum number of results");

const score = z
  .number()
  .describe("Cosine similarity between query and result (higher is better)");

const apiOperationResult = z.object({
  operationId: z.string(),
  method: z.string(),
  path: z.string(),
  summary: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  deprecated: z.boolean(),
  url: z.string().describe("Reference page in the mittwald Developer Portal"),
  parameters: z.array(
    z.object({
      name: z.string(),
      in: z.string(),
      required: z.boolean(),
      description: z.string().optional(),
    }),
  ),
  requestBody: z
    .object({
      contentType: z.string(),
      required: z.boolean(),
      properties: z.array(
        z.object({
          name: z.string(),
          type: z.string(),
          required: z.boolean(),
          description: z.string().optional(),
        }),
      ),
    })
    .optional(),
  score,
});

const cliCommandResult = z.object({
  command: z.string(),
  summary: z.string(),
  help: z.string().describe("Help text with usage, arguments and flags"),
  url: z.string().describe("Reference page in the mittwald Developer Portal"),
  score,
});

const docSectionResult = z.object({
  title: z.string().describe("Title of the page"),
  breadcrumbs: z.array(z.string()),
  url: z.string().describe("Link to the section in the Developer Portal"),
  content: z.string().describe("Markdown content of the section"),
  score,
});

function errorResult(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

async function search<T extends IndexEntry>(
  ctx: ToolContext,
  kind: EntryKind,
  queryText: string,
  options: {
    filter: (entry: IndexEntry) => entry is T;
    limit: number;
    weight?: (entry: T) => number;
    groupBy?: (entry: T) => string;
  },
): Promise<SearchResult<T>[] | CallToolResult> {
  if (!ctx.allowCall()) {
    return errorResult(
      "Rate limit exceeded. Wait a minute before searching again.",
    );
  }

  let queryVector: Float32Array;
  try {
    queryVector = await ctx.embedQuery(kind, queryText);
  } catch (err) {
    console.error("embedding the query failed:", err);
    return errorResult(
      "The search is temporarily unavailable. Try again later, or browse https://developer.mittwald.de directly.",
    );
  }

  return ctx.index.search<T>({ ...options, queryVector, queryText });
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function formatApiOperation(
  { entry, score }: SearchResult<ApiOperationEntry>,
  position: number,
): string {
  const lines = [
    `## ${position}. \`${entry.method} ${entry.path}\`${entry.deprecated ? " (deprecated)" : ""}`,
    "",
    `**${entry.summary}**`,
    "",
    `- Operation ID: \`${entry.operationId}\``,
    `- Tags: ${entry.tags.join(", ") || "none"}`,
    `- Reference: ${entry.url}`,
  ];

  if (entry.parameters.length > 0) {
    lines.push(
      `- Parameters: ${entry.parameters
        .map((p) => `\`${p.name}\` (${p.in}${p.required ? ", required" : ""})`)
        .join(", ")}`,
    );
  }

  if (entry.requestBody) {
    const properties = entry.requestBody.properties
      .map((p) => `\`${p.name}\` (${p.type}${p.required ? ", required" : ""})`)
      .join(", ");
    lines.push(
      `- Request body (${entry.requestBody.contentType}${entry.requestBody.required ? ", required" : ""}): ${properties || "see reference"}`,
    );
  }

  lines.push(`- Score: ${round(score)}`);

  if (entry.description) {
    lines.push("", entry.description);
  }

  return lines.join("\n");
}

function formatCliCommand(
  { entry, score }: SearchResult<CliCommandEntry>,
  position: number,
): string {
  return [
    `## ${position}. \`${entry.command}\``,
    "",
    entry.summary,
    "",
    `- Reference: ${entry.url}`,
    `- Score: ${round(score)}`,
    "",
    "```",
    entry.help,
    "```",
  ].join("\n");
}

function formatDocSection(
  { entry, score }: SearchResult<DocSectionEntry>,
  position: number,
): string {
  return [
    `## ${position}. ${entry.breadcrumbs.join(" › ")}`,
    "",
    `- Link: ${entry.url}`,
    `- Score: ${round(score)}`,
    "",
    entry.content,
  ].join("\n");
}

function toolResult<T extends IndexEntry, R>(
  heading: string,
  results: SearchResult<T>[],
  format: (result: SearchResult<T>, position: number) => string,
  toStructured: (result: SearchResult<T>) => R,
): CallToolResult {
  if (results.length === 0) {
    return {
      content: [{ type: "text", text: "No results." }],
      structuredContent: { results: [] },
    };
  }

  const text = [
    `# ${heading}`,
    ...results.map((result, i) => format(result, i + 1)),
  ].join("\n\n");

  return {
    content: [{ type: "text", text }],
    structuredContent: { results: results.map(toStructured) },
  };
}

function isApiOperation(entry: IndexEntry): entry is ApiOperationEntry {
  return entry.kind === "api-operation";
}

function isCliCommand(entry: IndexEntry): entry is CliCommandEntry {
  return entry.kind === "cli-command";
}

function isDocSection(entry: IndexEntry): entry is DocSectionEntry {
  return entry.kind === "doc-section";
}

export function registerTools(server: McpServer, ctx: ToolContext): void {
  const apiVersions = ctx.index.apiVersions();

  server.registerTool(
    "mittwald_find_api_operation",
    {
      title: "Find mittwald API operations",
      description: [
        "Searches the reference of the mittwald mStudio REST API for operations that perform a task described in natural language,",
        'e.g. "create a MySQL database" or "list the projects of a customer".',
        'An exact operation ID (e.g. "project-list-projects") or "METHOD /path" is matched as well.',
        "Returns HTTP method and path, operation ID, summary, description, parameters, request body properties and a link to the reference page.",
        "Use API version v2 unless the user explicitly works with the legacy v1 API.",
      ].join(" "),
      inputSchema: {
        query,
        apiVersion: z
          .enum(apiVersions as [string, ...string[]])
          .default("v2")
          .describe("API version to search"),
        limit,
      },
      outputSchema: { results: z.array(apiOperationResult) },
      annotations: READ_ONLY,
    },
    async ({ query, apiVersion, limit }) => {
      const results = await search(ctx, "api-operation", query, {
        filter: (entry): entry is ApiOperationEntry =>
          isApiOperation(entry) && entry.apiVersion === apiVersion,
        // Prefer operations that are not deprecated, if they fit as well
        weight: (entry) => (entry.deprecated ? 0.9 : 1),
        limit,
      });
      if (!Array.isArray(results)) {
        return results;
      }

      return toolResult(
        `API ${apiVersion} operations matching "${query}"`,
        results,
        formatApiOperation,
        ({
          entry: { kind: _kind, apiVersion: _version, ...entry },
          score,
        }) => ({
          ...entry,
          score: round(score),
        }),
      );
    },
  );

  server.registerTool(
    "mittwald_find_cli_tool",
    {
      title: "Find mittwald CLI commands",
      description: [
        "Searches the reference of the mittwald CLI (`mw`) for commands that perform a task described in natural language,",
        'e.g. "copy an app installation" or "download a database dump".',
        'A command name such as "mw app copy" is matched as well.',
        "Returns the command, its description, its full help text (usage, arguments and flags) and a link to the reference page.",
      ].join(" "),
      inputSchema: { query, limit },
      outputSchema: { results: z.array(cliCommandResult) },
      annotations: READ_ONLY,
    },
    async ({ query, limit }) => {
      const results = await search(ctx, "cli-command", query, {
        filter: isCliCommand,
        limit,
      });
      if (!Array.isArray(results)) {
        return results;
      }

      return toolResult(
        `CLI commands matching "${query}"`,
        results,
        formatCliCommand,
        ({ entry: { kind: _kind, ...entry }, score }) => ({
          ...entry,
          score: round(score),
        }),
      );
    },
  );

  server.registerTool(
    "mittwald_query_docs",
    {
      title: "Search the mittwald documentation",
      description: [
        "Searches the English documentation of the mittwald Developer Portal for sections relevant to a question,",
        'e.g. "How do I deploy a Node.js app?" or "Which models does the AI hosting offer?".',
        "Covers the hosting platform (containers, databases, workloads, AI hosting), app and deployment guides, API usage guides, CLI usage and agentic integration.",
        "Returns the matching sections with their Markdown content and a link to each.",
        "To look up individual API operations or CLI commands, use mittwald_find_api_operation or mittwald_find_cli_tool instead.",
      ].join(" "),
      inputSchema: { query, limit },
      outputSchema: { results: z.array(docSectionResult) },
      annotations: READ_ONLY,
    },
    async ({ query, limit }) => {
      const results = await search(ctx, "doc-section", query, {
        filter: isDocSection,
        // Long sections are split into several chunks; return each once
        groupBy: (entry) => entry.url,
        limit,
      });
      if (!Array.isArray(results)) {
        return results;
      }

      return toolResult(
        `Documentation sections matching "${query}"`,
        results,
        formatDocSection,
        ({ entry: { kind: _kind, ...entry }, score }) => ({
          ...entry,
          score: round(score),
        }),
      );
    },
  );
}
