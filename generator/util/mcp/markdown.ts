import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import type { Heading, PhrasingContent, Root, RootContent } from "mdast";
import type { MdxJsxFlowElement, MdxJsxTextElement } from "mdast-util-mdx-jsx";
import { toString } from "mdast-util-to-string";
import remarkComment from "@slorber/remark-comment";
import remarkFrontmatter from "remark-frontmatter";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import {
  createSlugger,
  escapeMarkdownHeadingIds,
  parseMarkdownHeadingId,
} from "@docusaurus/utils";

// The syntax Docusaurus parses docs with: MDX, front matter, and (for MDX 1
// compatibility) HTML comments and {#id} heading IDs, see preprocessFile()
const parser = unified()
  .use(remarkParse)
  .use(remarkMdx)
  .use(remarkFrontmatter)
  .use(remarkComment);

// Plain Markdown: all MDX nodes are resolved before stringifying
const stringifier = unified().use(remarkStringify, { bullet: "-" });

export interface FrontMatter {
  title?: string;
  description?: string;
  slug?: string;
  id?: string;
  sidebar_label?: string;
  draft?: boolean;
  unlisted?: boolean;
}

/**
 * Parses a Markdown or MDX file into a plain Markdown tree: imported Markdown
 * partials are inlined, and the site's components are replaced with their
 * textual meaning (see renderElement) or with their children.
 */
export function parseFile(file: string): {
  frontMatter: FrontMatter;
  tree: Root;
} {
  const tree = parser.parse(
    escapeMarkdownHeadingIds(fs.readFileSync(file, "utf-8")),
  );

  let frontMatter: FrontMatter = {};
  if (tree.children[0]?.type === "yaml") {
    frontMatter = (yaml.parse(tree.children[0].value) ?? {}) as FrontMatter;
    tree.children.shift();
  }

  resolveMdx(tree, file);
  return { frontMatter, tree };
}

export function stringify(node: RootContent): string {
  return stringifier.stringify({ type: "root", children: [node] }).trim();
}

/**
 * Text and anchor of every heading, as Docusaurus derives them: the explicit
 * {#id}, or the slug of the text, deduplicated within the page. Explicit IDs
 * are removed from the headings.
 */
export function headingAnchors(
  tree: Root,
): Map<Heading, { text: string; anchor: string }> {
  const slugger = createSlugger();
  const anchors = new Map<Heading, { text: string; anchor: string }>();

  visit(tree, "heading", (heading) => {
    const { text, id } = parseMarkdownHeadingId(toString(heading));
    anchors.set(heading, { text, anchor: id ?? slugger.slug(text) });

    const last = heading.children.at(-1);
    if (id && last?.type === "text") {
      last.value = last.value.replace(/\s*\{#[^}]*\}\s*$/, "");
    }
  });

  return anchors;
}

export interface Section {
  /** Headings (H2, H3) leading to this section; empty for the intro */
  headings: string[];
  /** Anchor of the section's heading; undefined for the intro */
  anchor?: string;
  /** Top-level blocks (paragraphs, lists, code blocks, ...) as Markdown */
  blocks: string[];
}

/**
 * Splits a document into its intro and its H2 and H3 sections; deeper
 * headings remain part of their section. Also returns the H1, if any.
 */
export function splitSections(tree: Root): {
  title?: string;
  sections: Section[];
} {
  const anchors = headingAnchors(tree);
  const sections: Section[] = [];
  let title: string | undefined;
  let h2: string | undefined;
  let current: Section = { headings: [], blocks: [] };

  for (const node of tree.children) {
    if (node.type === "heading" && node.depth <= 3) {
      const { text, anchor } = anchors.get(node)!;
      if (node.depth === 1) {
        title ??= text;
        continue;
      }

      sections.push(current);
      if (node.depth === 2) {
        h2 = text;
      }
      current = {
        headings: node.depth === 2 || !h2 ? [text] : [h2, text],
        anchor,
        blocks: [],
      };
      continue;
    }

    const markdown = stringify(node);
    if (markdown) {
      current.blocks.push(markdown);
    }
  }
  sections.push(current);

  return { title, sections };
}

function resolveImportPath(importPath: string, fromFile: string): string {
  return importPath.startsWith("@site/")
    ? importPath.slice("@site/".length)
    : path.join(path.dirname(fromFile), importPath);
}

/** Markdown partials imported by the file, by the name they are imported as */
function importedPartials(tree: Root, file: string): Map<string, string> {
  const partials = new Map<string, string>();
  const statements = tree.children.flatMap((node) =>
    node.type === "mdxjsEsm" ? (node.data?.estree?.body ?? []) : [],
  );
  for (const statement of statements) {
    if (statement.type !== "ImportDeclaration") {
      continue;
    }
    const source = String(statement.source.value);
    const specifier = statement.specifiers.find(
      (s) => s.type === "ImportDefaultSpecifier",
    );
    if (specifier && /\.mdx?$/.test(source)) {
      partials.set(specifier.local.name, resolveImportPath(source, file));
    }
  }
  return partials;
}

/** Value of a string attribute, or the source of an expression attribute */
function attribute(
  element: MdxJsxFlowElement | MdxJsxTextElement,
  name: string,
): string | undefined {
  const value = element.attributes.find(
    (attr) => attr.type === "mdxJsxAttribute" && attr.name === name,
  )?.value;
  return typeof value === "string" ? value : value?.value.trim();
}

/** What replaces a JSX element in the indexed content */
function renderElement(
  element: MdxJsxFlowElement | MdxJsxTextElement,
  partials: Map<string, string>,
): RootContent[] {
  const children = element.children as RootContent[];
  // Phrasing content must be wrapped in a paragraph where a block is expected
  const inline = (...nodes: PhrasingContent[]): RootContent[] =>
    element.type === "mdxJsxFlowElement"
      ? [{ type: "paragraph", children: nodes }]
      : nodes;

  const partial = element.name ? partials.get(element.name) : undefined;
  if (partial) {
    return parseFile(partial).tree.children;
  }

  switch (element.name) {
    case "OperationLink":
    case "OperationHint":
    case "OperationExample": {
      // A single operation ID, or an array of them, e.g. {["a", "b"]}
      const operation = attribute(element, "operation") ?? "";
      const quoted = [...operation.matchAll(/["'`]([^"'`]+)["'`]/g)];
      const ids = quoted.length ? quoted.map((m) => m[1]) : [operation];
      return [
        ...children,
        ...inline(
          ...ids
            .filter(Boolean)
            .flatMap((id, i): PhrasingContent[] => [
              ...(i ? [{ type: "text" as const, value: ", " }] : []),
              { type: "inlineCode", value: id },
            ]),
        ),
      ];
    }
    case "TerraformResourceHint": {
      const resource = attribute(element, "resource");
      return resource
        ? inline(
            { type: "text", value: "Terraform resource " },
            { type: "inlineCode", value: `mittwald_${resource}` },
          )
        : [];
    }
    case "SchemaWithExample": {
      // The schema is an object literal; its source documents the fields
      const schema = attribute(element, "schema");
      return schema ? [{ type: "code", lang: "js", value: schema }] : [];
    }
    case "TabItem": {
      const label = attribute(element, "label") ?? attribute(element, "value");
      return label
        ? [
            ...inline({
              type: "strong",
              children: [{ type: "text", value: `${label}:` }],
            }),
            ...children,
          ]
        : children;
    }
    default:
      // Other components and HTML elements: keep their content
      return children;
  }
}

/**
 * Removes imports, exports and expressions (e.g. {/* comments *\/}), and
 * replaces JSX elements, see renderElement.
 */
function resolveMdx(tree: Root, file: string): void {
  const partials = importedPartials(tree, file);

  visit(tree, (node, index, parent) => {
    if (!parent || index === undefined) {
      return;
    }

    let replacement: RootContent[];
    switch (node.type) {
      case "mdxjsEsm":
      case "mdxFlowExpression":
      case "mdxTextExpression":
        replacement = [];
        break;
      case "mdxJsxFlowElement":
      case "mdxJsxTextElement":
        replacement = renderElement(node, partials);
        break;
      default:
        return;
    }

    (parent.children as RootContent[]).splice(index, 1, ...replacement);
    // Continue with the replacement, which may contain elements itself
    return index;
  });
}
