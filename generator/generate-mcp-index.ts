/**
 * Builds the search index of the MCP server in mcp/ from the content of this
 * repository: the API specs in static/specs (with the reference overlays
 * applied), the CLI reference in docs/cli/reference and the English
 * documentation in docs/.
 *
 * Usage: npm run generate:mcp-index [-- --dry-run]
 *
 * With --dry-run, nothing is embedded; the chunks are written to
 * mcp/data/chunks.json for inspection instead.
 *
 * Configuration (environment):
 *   EMBEDDINGS_BASE_URL        OpenAI-compatible API (default: mittwald AI hosting)
 *   EMBEDDINGS_API_KEY         API key for it
 *   EMBEDDINGS_MODEL           embedding model (default: Qwen3-Embedding-8B)
 *   EMBEDDINGS_DIMENSIONS      `dimensions` to request (default: 1024; 0: do not send)
 *   EMBEDDINGS_QUERY_TEMPLATE  template for query embeddings, with {task} and
 *                              {query} (default: Qwen3-Embedding's instruction format)
 *   EMBEDDINGS_BATCH_SIZE      texts per request (default: 64)
 *   EMBEDDINGS_CONCURRENCY     parallel requests (default: 4)
 */
import * as fs from "fs";
import * as path from "path";
import {
  createEmbeddings,
  DEFAULT_EMBEDDINGS_BASE_URL,
  DEFAULT_EMBEDDINGS_MODEL,
  type EmbeddingsConfig,
} from "../mcp/src/embeddings";
import {
  encodeVector,
  INDEX_FORMAT_VERSION,
  type SerializedIndex,
} from "../mcp/src/searchIndex";
import { collectApiOperations } from "./util/mcp/apiOperations";
import type { Chunk } from "./util/mcp/chunk";
import { collectCliCommands } from "./util/mcp/cliCommands";
import { collectDocSections } from "./util/mcp/docs";
import { EmbeddingCache } from "./util/mcp/embeddingCache";

const OUTPUT_DIR = path.join("mcp", "data");
const CACHE_FILE = path.join("mcp", ".cache", "embeddings.json");

const DEFAULT_QUERY_TEMPLATE = "Instruct: {task}\nQuery: {query}";

function intFromEnv(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined || value === "") {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative integer, got "${value}"`);
  }
  return parsed;
}

function embeddingsConfig(): EmbeddingsConfig {
  // Unset and empty mean the default (empty is what GitHub Actions passes for
  // undefined variables); 0 means not to send `dimensions` at all
  const dimensions = intFromEnv("EMBEDDINGS_DIMENSIONS", 1024);
  return {
    baseURL: process.env.EMBEDDINGS_BASE_URL || DEFAULT_EMBEDDINGS_BASE_URL,
    apiKey: process.env.EMBEDDINGS_API_KEY || undefined,
    model: process.env.EMBEDDINGS_MODEL || DEFAULT_EMBEDDINGS_MODEL,
    dimensions: dimensions || undefined,
    timeoutMs: 120_000,
    maxRetries: 5,
  };
}

async function collectChunks(): Promise<Chunk[]> {
  const chunks = [
    ...(await collectApiOperations("v2")),
    ...(await collectApiOperations("v1")),
    ...collectCliCommands(),
    ...collectDocSections(),
  ];

  const counts = new Map<string, number>();
  for (const { entry } of chunks) {
    const key =
      entry.kind === "api-operation"
        ? `${entry.kind} (${entry.apiVersion})`
        : entry.kind;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const [kind, count] of counts) {
    console.log(`${kind}: ${count} chunks`);
  }

  return chunks;
}

/** Runs `worker` on all items, with at most `concurrency` at a time */
async function inParallel<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        await worker(items[next++]);
      }
    }),
  );
}

async function embedChunks(
  chunks: Chunk[],
  config: EmbeddingsConfig,
): Promise<Float32Array[]> {
  const cache = EmbeddingCache.load(
    CACHE_FILE,
    config.model,
    config.dimensions,
  );
  const vectors: (Float32Array | undefined)[] = chunks.map(({ text }) =>
    cache.get(text),
  );

  const missing = chunks
    .map((chunk, i) => ({ text: chunk.text, i }))
    .filter(({ i }) => vectors[i] === undefined);
  console.log(
    `${chunks.length - missing.length} embeddings cached, ${missing.length} to create with ${config.model} at ${config.baseURL}`,
  );

  const batchSize = Math.max(intFromEnv("EMBEDDINGS_BATCH_SIZE", 64), 1);
  const batches: (typeof missing)[] = [];
  for (let i = 0; i < missing.length; i += batchSize) {
    batches.push(missing.slice(i, i + batchSize));
  }

  let done = 0;
  await inParallel(
    batches,
    Math.max(intFromEnv("EMBEDDINGS_CONCURRENCY", 4), 1),
    async (batch) => {
      const embeddings = await createEmbeddings(
        config,
        batch.map(({ text }) => text),
      );
      batch.forEach(({ text, i }, j) => {
        vectors[i] = embeddings[j];
        cache.set(text, embeddings[j]);
      });
      done += batch.length;
      console.log(`embedded ${done}/${missing.length}`);
    },
  );

  cache.save();
  return vectors as Float32Array[];
}

(async () => {
  const dryRun = process.argv.includes("--dry-run");
  const chunks = await collectChunks();
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  if (dryRun) {
    const file = path.join(OUTPUT_DIR, "chunks.json");
    fs.writeFileSync(file, JSON.stringify(chunks, null, 2));
    console.log(`dry run: wrote ${chunks.length} chunks to ${file}`);
    return;
  }

  const config = embeddingsConfig();
  if (!config.apiKey) {
    console.warn(
      "EMBEDDINGS_API_KEY is not set; requests to the embeddings API are sent without authentication",
    );
  }

  const vectors = await embedChunks(chunks, config);

  const index: SerializedIndex = {
    formatVersion: INDEX_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    embedding: {
      model: config.model,
      dimensions: config.dimensions,
      queryTemplate:
        process.env.EMBEDDINGS_QUERY_TEMPLATE || DEFAULT_QUERY_TEMPLATE,
    },
    entries: chunks.map(({ entry }, i) => ({
      ...entry,
      embedding: encodeVector(vectors[i]),
    })),
  };

  const file = path.join(OUTPUT_DIR, "index.json");
  fs.writeFileSync(file, JSON.stringify(index));
  console.log(
    `wrote ${index.entries.length} entries to ${file} (${(fs.statSync(file).size / 1024 / 1024).toFixed(1)} MiB)`,
  );
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
