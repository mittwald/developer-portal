import * as fs from "fs";
import * as path from "path";
import { toString } from "mdast-util-to-string";
import type { CliCommandEntry } from "../../../mcp/src/searchIndex";
import { type Chunk, truncate } from "./chunk";
import { headingAnchors, parseFile } from "./markdown";

const CLI_REFERENCE_DIR = "docs/cli/reference";
const CLI_REFERENCE_URL = "https://developer.mittwald.de/docs/v2/cli/reference";

const MAX_HELP_CHARS = 6000;

/**
 * Collects the commands of the CLI reference (docs/cli/reference), which is
 * generated from the CLI's help texts: one file per topic, one H2 section per
 * command, with a short description followed by the help text in a code block.
 */
export function collectCliCommands(): Chunk[] {
  const chunks: Chunk[] = [];

  const files = fs
    .readdirSync(CLI_REFERENCE_DIR)
    .filter((file) => file.endsWith(".md"))
    .sort();

  for (const file of files) {
    const topic = path.basename(file, ".md");
    const { tree } = parseFile(path.join(CLI_REFERENCE_DIR, file));
    const anchors = headingAnchors(tree);

    let current:
      | { command: string; anchor: string; summary: string[]; help?: string }
      | undefined;

    const flush = () => {
      if (!current) {
        return;
      }
      const summary = current.summary.join("\n");
      const help = truncate(current.help ?? "", MAX_HELP_CHARS);
      const entry: CliCommandEntry = {
        kind: "cli-command",
        command: current.command,
        summary,
        help,
        url: `${CLI_REFERENCE_URL}/${topic}/#${current.anchor}`,
      };
      chunks.push({
        entry,
        text: `CLI command: ${current.command}\n\n${summary}\n\n${help}`,
      });
    };

    for (const node of tree.children) {
      if (node.type === "heading") {
        flush();
        const { text, anchor } = anchors.get(node)!;
        current =
          node.depth === 2 && text.startsWith("mw ")
            ? { command: text, anchor, summary: [] }
            : undefined;
      } else if (current && node.type === "code") {
        current.help ??= node.value;
      } else if (current && current.help === undefined) {
        current.summary.push(toString(node));
      }
    }
    flush();
  }

  return chunks;
}
