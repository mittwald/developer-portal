import type { DeprecationMessages } from "./messages";
import type { OperationReference } from "./schema";
import type { DeprecationSummary } from "./types";

/*
 * MDX for the deprecation pages, compiled by the plugin's mdx-loader rule
 * like docs (MDXComponents, admonitions, Flow sections, …).
 */

const COMPONENTS = "@site/src/components/Deprecations";

/** Escapes text for use in Markdown (titles and summaries are plain text) */
function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}[\]()<>#+\-.!|~]/g, "\\$&");
}

/** A value as JSX attribute expression */
function prop(value: unknown): string {
  return `{${JSON.stringify(value)}}`;
}

function frontMatter(title: string, description: string): string {
  // JSON strings are valid YAML
  return `---\ntitle: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(description)}\n---`;
}

export function overviewMdx({
  messages: m,
  feeds,
  deprecations,
}: {
  messages: DeprecationMessages;
  feeds: { rss: string; atom: string };
  deprecations: DeprecationSummary[];
}): string {
  const sections = [
    ["upcoming", m.upcoming, deprecations.filter((d) => d.status === "active")],
    ["past", m.past, deprecations.filter((d) => d.status === "past")],
  ] as const;

  return [
    frontMatter(m.title, m.description),
    `import { DeprecationFeeds, DeprecationTable } from "${COMPONENTS}";`,
    `# ${escapeMarkdown(m.title)}`,
    `${escapeMarkdown(m.description)}. ${escapeMarkdown(m.intro)}`,
    `<DeprecationFeeds rss=${prop(feeds.rss)} atom=${prop(feeds.atom)} />`,
    deprecations.length === 0 && escapeMarkdown(m.empty),
    ...sections
      .filter(([, , items]) => items.length > 0)
      .map(
        ([id, label, items]) =>
          `## ${label} {#${id}}\n\n<DeprecationTable deprecations=${prop(items)} />`,
      ),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function deprecationMdx({
  messages: m,
  deprecation: d,
  operations,
  description,
  replacement,
}: {
  messages: DeprecationMessages;
  deprecation: DeprecationSummary;
  operations: (OperationReference & { summary?: string })[];
  /** MDX */
  description: string;
  /** MDX */
  replacement?: string;
}): string {
  const operationItems = operations.map(
    (o) =>
      `- <OperationLink operation=${prop(o.operationId)} apiVersion=${prop(o.apiVersion)} />` +
      (o.summary ? ` – ${escapeMarkdown(o.summary)}` : ""),
  );

  return [
    frontMatter(d.title, d.summary),
    `import OperationLink from "@site/src/components/OperationLink";`,
    `import { DeprecationBadges, DeprecationFacts } from "${COMPONENTS}";`,
    `<DeprecationBadges status=${prop(d.status)} scopes=${prop(d.scopes)} />`,
    `# ${escapeMarkdown(d.title)}`,
    `<DeprecationFacts announced=${prop(d.announced)} sunset=${prop(d.sunset ?? null)} />`,
    escapeMarkdown(d.summary),
    operationItems.length > 0 &&
      `## ${escapeMarkdown(m.affectedOperations)} {#affected-operations}\n\n${operationItems.join("\n")}`,
    `## ${escapeMarkdown(m.details)} {#details}\n\n${description.trim()}`,
    replacement &&
      `## ${escapeMarkdown(m.replacement)} {#replacement}\n\n${replacement.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
