import * as fs from "fs";
import * as path from "path";
import { createSlugger } from "@docusaurus/utils";
import type { CliCommandEntry } from "../../../mcp/src/searchIndex";
import { type Chunk, truncate } from "./chunk";
import { splitCodeFences } from "./markdown";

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
    const source = fs.readFileSync(path.join(CLI_REFERENCE_DIR, file), "utf-8");
    // One slugger per page, so that duplicate headings get the same suffixes
    // as on the rendered page
    const slugger = createSlugger();

    for (const section of source.split(/^(?=## )/m).slice(1)) {
      const heading = /^## (.*)$/m.exec(section)![1].trim();
      const anchor = slugger.slug(heading.replace(/`/g, ""));
      if (!heading.startsWith("`mw ")) {
        continue;
      }

      const command = heading.replace(/`/g, "");
      const segments = splitCodeFences(
        section.slice(section.indexOf("\n") + 1),
      );
      const summary = segments
        .slice(
          0,
          Math.max(
            segments.findIndex((s) => s.code),
            1,
          ),
        )
        .filter((s) => !s.code)
        .map((s) => s.text.trim())
        .join("\n")
        .trim();
      const helpBlock = segments.find((s) => s.code)?.text ?? "";
      const help = truncate(
        helpBlock.replace(/^\s*```\w*\n?/, "").replace(/\n?```\s*$/, ""),
        MAX_HELP_CHARS,
      );

      const entry: CliCommandEntry = {
        kind: "cli-command",
        command,
        summary,
        help,
        url: `${CLI_REFERENCE_URL}/${topic}/#${anchor}`,
      };
      chunks.push({
        entry,
        text: `CLI command: ${command}\n\n${summary}\n\n${help}`,
      });
    }
  }

  return chunks;
}
