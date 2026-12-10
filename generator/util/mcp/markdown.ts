import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { createSlugger, parseMarkdownHeadingId } from "@docusaurus/utils";

interface Segment {
  text: string;
  code: boolean;
}

const FENCE = /^\s*(`{3,}|~{3,})/;

/** Splits Markdown into fenced code blocks and everything else */
export function splitCodeFences(source: string): Segment[] {
  const segments: Segment[] = [];
  let current: string[] = [];
  let fence: string | undefined;

  const flush = (code: boolean) => {
    if (current.length > 0) {
      segments.push({ text: current.join("\n"), code });
      current = [];
    }
  };

  for (const line of source.split("\n")) {
    const match = FENCE.exec(line);
    if (!fence && match) {
      flush(false);
      fence = match[1];
      current.push(line);
    } else if (
      fence &&
      match &&
      match[1][0] === fence[0] &&
      match[1].length >= fence.length &&
      line.trim() === match[1]
    ) {
      current.push(line);
      flush(true);
      fence = undefined;
    } else {
      current.push(line);
    }
  }
  flush(fence !== undefined);

  return segments;
}

export interface FrontMatter {
  title?: string;
  description?: string;
  slug?: string;
  id?: string;
  draft?: boolean;
  unlisted?: boolean;
  [key: string]: unknown;
}

export function parseFrontMatter(source: string): {
  frontMatter: FrontMatter;
  body: string;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!match) {
    return { frontMatter: {}, body: source };
  }
  return {
    frontMatter: (yaml.parse(match[1]) ?? {}) as FrontMatter,
    body: source.slice(match[0].length),
  };
}

const IMPORT = /^import\s+([\s\S]*?)\s+from\s+["']([^"']+)["'];?[ \t]*$/gm;
// Attribute values may contain < and >, e.g. label="< Node.js 20.6"
const JSX_TAG =
  /<(\/?)([A-Z][\w.]*)((?:"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\}|[^<>"'{}])*?)(\/?)>/g;

function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(
    `\\b${name}=(?:"([^"]*)"|'([^']*)'|\\{["'\`]([^"'\`]*)["'\`]\\})`,
  ).exec(attributes);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

/** Text that replaces a component of the site in the indexed content */
function renderComponent(
  name: string,
  closing: boolean,
  attributes: string,
): string {
  if (closing) {
    return "";
  }

  switch (name) {
    case "OperationLink":
    case "OperationHint":
    case "OperationExample": {
      const operation = attribute(attributes, "operation");
      return operation ? `\`${operation}\`` : "";
    }
    case "TerraformResourceHint": {
      const resource = attribute(attributes, "resource");
      return resource ? `Terraform resource \`mittwald_${resource}\`` : "";
    }
    case "TabItem": {
      const label =
        attribute(attributes, "label") ?? attribute(attributes, "value");
      return label ? `\n**${label}:**\n` : "";
    }
    default:
      return "";
  }
}

function resolveImportPath(importPath: string, fromFile: string): string {
  if (importPath.startsWith("@site/")) {
    return importPath.slice("@site/".length);
  }
  return path.join(path.dirname(fromFile), importPath);
}

/**
 * Turns MDX into plain Markdown for indexing: removes imports, exports and
 * comments, inlines imported Markdown partials, and replaces the components
 * imported on the page with their textual meaning (or nothing). Code blocks
 * are left untouched, and so is everything that merely looks like a tag, such
 * as `<CONTAINER-ID>` placeholders.
 */
export function mdxToMarkdown(source: string, file: string, depth = 0): string {
  const components = new Set<string>();
  const partials = new Map<string, string>();

  for (const segment of splitCodeFences(source)) {
    if (segment.code) {
      continue;
    }
    for (const [, clause, importPath] of segment.text.matchAll(IMPORT)) {
      const names = clause.replace(/[{}]/g, " ").split(/[\s,]+/);
      for (const name of names.filter((n) => /^[A-Z]/.test(n))) {
        components.add(name);
        if (/\.mdx?$/.test(importPath) && clause.trim() === name) {
          partials.set(name, resolveImportPath(importPath, file));
        }
      }
    }
  }

  return splitCodeFences(source)
    .map((segment) => {
      if (segment.code) {
        return segment.text;
      }
      return segment.text
        .replace(IMPORT, "")
        .replace(/^export\s.*$/gm, "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
        .replace(
          JSX_TAG,
          (tag, closing: string, name: string, attributes: string) => {
            const root = name.split(".")[0];
            if (!components.has(root)) {
              return tag;
            }
            const partial = partials.get(name);
            if (partial && depth < 3) {
              const partialSource = fs.readFileSync(partial, "utf-8");
              return (
                "\n" +
                mdxToMarkdown(
                  parseFrontMatter(partialSource).body,
                  partial,
                  depth + 1,
                ) +
                "\n"
              );
            }
            return renderComponent(name, closing === "/", attributes);
          },
        );
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface Section {
  /** Headings (H2, H3) leading to this section; empty for the intro */
  headings: string[];
  /** Anchor of the section's heading; undefined for the intro */
  anchor?: string;
  body: string;
}

/** Plain text of a heading, as Docusaurus derives its anchor from it */
function headingText(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/\*\*?|`/g, "")
    .trim();
}

/**
 * Splits a Markdown document into its intro and its H2 and H3 sections; deeper
 * headings remain part of their section. Also returns the H1, if any.
 */
export function splitSections(markdown: string): {
  title?: string;
  sections: Section[];
} {
  const slugger = createSlugger();
  const sections: Section[] = [];
  let title: string | undefined;
  let h2: string | undefined;
  let current: Section = { headings: [], body: "" };
  const lines: string[] = [];

  const flush = () => {
    current.body = lines.join("\n").trim();
    sections.push(current);
    lines.length = 0;
  };

  for (const segment of splitCodeFences(markdown)) {
    if (segment.code) {
      lines.push(segment.text);
      continue;
    }

    for (const line of segment.text.split("\n")) {
      const match = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (!match) {
        lines.push(line);
        continue;
      }

      const level = match[1].length;
      const { text, id } = parseMarkdownHeadingId(match[2]);
      const plain = headingText(text);
      const anchor = id ?? slugger.slug(plain);

      if (level === 1) {
        title ??= plain;
      } else if (level === 2 || level === 3) {
        flush();
        if (level === 2) {
          h2 = plain;
        }
        current = {
          headings: level === 2 || !h2 ? [plain] : [h2, plain],
          anchor,
          body: "",
        };
      } else {
        lines.push(line);
      }
    }
  }
  flush();

  return { title, sections };
}

/**
 * Splits text at paragraph boundaries (outside of code blocks) into parts of
 * at most `maxChars` characters; a single paragraph longer than that is cut.
 */
export function splitLongText(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) {
    return [text];
  }

  const paragraphs = splitCodeFences(text).flatMap((segment) =>
    segment.code ? [segment.text] : segment.text.split(/\n{2,}/),
  );

  const parts: string[] = [];
  let current = "";
  for (const paragraph of paragraphs) {
    if (current && current.length + paragraph.length + 2 > maxChars) {
      parts.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${paragraph}` : paragraph;
    while (current.length > maxChars) {
      parts.push(current.slice(0, maxChars));
      current = current.slice(maxChars);
    }
  }
  if (current.trim()) {
    parts.push(current);
  }
  return parts;
}
