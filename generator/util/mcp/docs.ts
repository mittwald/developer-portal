import * as fs from "fs";
import * as path from "path";
import getSlug from "@docusaurus/plugin-content-docs/lib/slug";
import {
  DefaultNumberPrefixParser,
  stripNumberPrefix,
} from "@docusaurus/plugin-content-docs/lib/numberPrefix";
import type { DocSectionEntry } from "../../../mcp/src/searchIndex";
import type { Chunk } from "./chunk";
import { parseFile, splitSections } from "./markdown";

const DOCS_DIR = "docs";
const DOCS_BASE_URL = "https://developer.mittwald.de/docs/v2";

/**
 * Directories below docs/ that are not indexed as documentation: generated
 * API reference pages (covered by the API operations, which are indexed from
 * the spec), and the CLI reference (indexed per command).
 */
const EXCLUDED_DIRS = ["reference", "preview", "cli/reference"];

const MAX_CHUNK_CHARS = 4000;
const MIN_CHUNK_CHARS = 40;

function listDocFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    // Partials (_foo.md) and hidden files are not pages of their own
    if (entry.name.startsWith("_") || entry.name.startsWith(".")) {
      continue;
    }
    const entryPath = path.join(dir, entry.name);
    const relative = path.relative(DOCS_DIR, entryPath);
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRS.includes(relative)) {
        files.push(...listDocFiles(entryPath));
      }
    } else if (/\.mdx?$/.test(entry.name)) {
      files.push(entryPath);
    }
  }
  return files.sort();
}

/** URL of a doc, as Docusaurus computes it (trailingSlash is enabled) */
function docURL(file: string, frontMatterSlug?: string, id?: string): string {
  const relative = path.relative(DOCS_DIR, file);
  const sourceDirName = path.dirname(relative);
  const baseID =
    id ??
    stripNumberPrefix(
      path.basename(relative).replace(/\.mdx?$/, ""),
      DefaultNumberPrefixParser,
    );

  const slug = getSlug({
    baseID,
    frontMatterSlug,
    source: `@site/${file}`,
    sourceDirName,
  });

  return DOCS_BASE_URL + slug.replace(/\/?$/, "/");
}

/**
 * Joins blocks into parts of at most `maxChars` characters; a single block
 * longer than that is cut.
 */
function joinBlocks(blocks: string[], maxChars: number): string[] {
  const parts: string[] = [];
  let current = "";
  for (const block of blocks) {
    if (current && current.length + block.length + 2 > maxChars) {
      parts.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${block}` : block;
    while (current.length > maxChars) {
      parts.push(current.slice(0, maxChars));
      current = current.slice(maxChars);
    }
  }
  if (current) {
    parts.push(current);
  }
  return parts;
}

/** Collects the sections of the English documentation */
export function collectDocSections(): Chunk[] {
  const chunks: Chunk[] = [];

  for (const file of listDocFiles(DOCS_DIR)) {
    const { frontMatter, tree } = parseFile(file);
    if (frontMatter.draft || frontMatter.unlisted) {
      continue;
    }

    const pageURL = docURL(file, frontMatter.slug, frontMatter.id);
    const { title: contentTitle, sections } = splitSections(tree);
    const title =
      frontMatter.title ??
      contentTitle ??
      frontMatter.sidebar_label ??
      path.basename(file).replace(/\.mdx?$/, "");

    for (const section of sections) {
      const breadcrumbs = [title, ...section.headings];
      const url = section.anchor ? `${pageURL}#${section.anchor}` : pageURL;
      // The description helps to find pages by their topic, not only by their
      // wording; it is not shown on the page, so it only goes into the
      // embedding of the intro
      const description =
        section.headings.length === 0 && frontMatter.description
          ? `${frontMatter.description}\n\n`
          : "";

      for (const content of joinBlocks(section.blocks, MAX_CHUNK_CHARS)) {
        if (content.replace(/\s/g, "").length < MIN_CHUNK_CHARS) {
          continue;
        }

        const entry: DocSectionEntry = {
          kind: "doc-section",
          title,
          breadcrumbs,
          url,
          content,
        };
        chunks.push({
          entry,
          text: `${breadcrumbs.join(" > ")}\n\n${description}${content}`,
        });
      }
    }
  }

  return chunks;
}
