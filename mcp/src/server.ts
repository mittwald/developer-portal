import { readFile } from "node:fs/promises";
import http from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { loadConfig } from "./config.ts";
import { createEmbeddings } from "./embeddings.ts";
import { LRUCache } from "./lruCache.ts";
import { RateLimiter } from "./rateLimit.ts";
import {
  type EntryKind,
  renderQuery,
  SearchIndex,
  type SerializedIndex,
} from "./searchIndex.ts";
import { registerTools } from "./tools.ts";

const SERVER_NAME = "mittwald-developer-portal";
const SERVER_VERSION = "1.0.0";
const MAX_BODY_BYTES = 64 * 1024;

const INSTRUCTIONS = `Searches the mittwald Developer Portal (https://developer.mittwald.de): the mStudio API reference, the reference of the mittwald CLI (mw) and the documentation of the mittwald hosting platform.
Use mittwald_find_api_operation to find API operations, mittwald_find_cli_tool to find CLI commands and mittwald_query_docs for everything else (concepts, guides, platform features).
All tools take a natural-language query; results link to the Developer Portal for further reading.`;

// The ingress may forward requests to /mcp with or without the path prefix
const MCP_PATHS = new Set(["/mcp", "/mcp/", "/"]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

const config = loadConfig();

const index = new SearchIndex(
  JSON.parse(await readFile(config.indexPath, "utf-8")) as SerializedIndex,
);
console.log(
  `loaded index from ${config.indexPath} (created ${index.createdAt}, model ${index.embedding.model}): ` +
    `${index.count("api-operation")} API operations (${index.apiVersions().join(", ")}), ` +
    `${index.count("cli-command")} CLI commands, ${index.count("doc-section")} doc sections`,
);

const embeddingsConfig = {
  baseURL: config.embeddingsBaseURL,
  apiKey: config.embeddingsApiKey,
  model: index.embedding.model,
  dimensions: index.embedding.dimensions,
  timeoutMs: 15_000,
  maxRetries: 1,
};
const queryCache = new LRUCache<string, Float32Array>(config.queryCacheSize);
const rateLimiter = new RateLimiter(config.rateLimitPerMinute);

async function embedQuery(
  kind: EntryKind,
  query: string,
): Promise<Float32Array> {
  const input = renderQuery(index.embedding.queryTemplate, kind, query);
  let vector = queryCache.get(input);
  if (!vector) {
    [vector] = await createEmbeddings(embeddingsConfig, [input]);
    queryCache.set(input, vector);
  }
  return vector;
}

/** The client's address, as seen by the ingress in front of this container */
function clientKey(req: http.IncomingMessage): string {
  const forwardedFor = req.headers["x-forwarded-for"];
  const hops = (
    Array.isArray(forwardedFor) ? forwardedFor.join(",") : forwardedFor
  )
    ?.split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  // The last hop is the one added by our own ingress; earlier ones can be spoofed
  return hops?.at(-1) ?? req.socket.remoteAddress ?? "unknown";
}

function sendJSON(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, {
    "Content-Type": "application/json",
    ...CORS_HEADERS,
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function sendJSONRPCError(
  res: http.ServerResponse,
  status: number,
  code: number,
  message: string,
  headers: Record<string, string> = {},
): void {
  sendJSON(
    res,
    status,
    { jsonrpc: "2.0", error: { code, message }, id: null },
    headers,
  );
}

async function readBody(req: http.IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) {
      return null;
    }
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf-8");
}

async function handleMCPRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const raw = await readBody(req);
  if (raw === null) {
    sendJSONRPCError(res, 413, -32600, "Request body too large");
    return;
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    sendJSONRPCError(res, 400, -32700, "Parse error");
    return;
  }

  // Stateless: a fresh server and transport per request, no sessions
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: INSTRUCTIONS },
  );
  const key = clientKey(req);
  registerTools(server, {
    index,
    embedQuery,
    allowCall: () => rateLimiter.take(key),
  });

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  for (const [name, value] of Object.entries(CORS_HEADERS)) {
    res.setHeader(name, value);
  }

  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}

const httpServer = http.createServer((req, res) => {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");

  if (pathname === "/healthz" && req.method === "GET") {
    sendJSON(res, 200, { status: "ok", indexCreatedAt: index.createdAt });
    return;
  }

  if (!MCP_PATHS.has(pathname)) {
    sendJSON(res, 404, { error: "not found" });
    return;
  }

  switch (req.method) {
    case "POST":
      handleMCPRequest(req, res).catch((err) => {
        console.error("handling MCP request failed:", err);
        if (!res.headersSent) {
          sendJSONRPCError(res, 500, -32603, "Internal server error");
        } else {
          res.end();
        }
      });
      return;
    case "OPTIONS":
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    default:
      // Stateless server: no server-initiated streams (GET), no sessions to
      // terminate (DELETE)
      sendJSONRPCError(res, 405, -32000, "Method not allowed", {
        Allow: "POST, OPTIONS",
      });
  }
});

httpServer.requestTimeout = 30_000;
httpServer.headersTimeout = 10_000;

httpServer.listen(config.port, () => {
  console.log(`MCP server listening on :${config.port}`);
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    console.log(`received ${signal}, shutting down`);
    httpServer.close(() => process.exit(0));
    // Do not wait for keep-alive connections forever
    setTimeout(() => process.exit(0), 5_000).unref();
  });
}
