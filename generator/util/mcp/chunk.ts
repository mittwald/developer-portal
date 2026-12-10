import type { IndexEntry } from "../../../mcp/src/searchIndex";

/** An entry of the search index, along with the text that is embedded for it */
export interface Chunk {
  entry: IndexEntry;
  text: string;
}

export function truncate(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  return trimmed.slice(0, maxChars).replace(/\s+\S*$/, "") + " …";
}
