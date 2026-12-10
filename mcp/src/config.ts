import { DEFAULT_EMBEDDINGS_BASE_URL } from "./embeddings.ts";

export interface ServerConfig {
  port: number;
  indexPath: string;
  embeddingsBaseURL: string;
  embeddingsApiKey?: string;
  /** Tool calls per client and minute; 0 disables the limit */
  rateLimitPerMinute: number;
  /** Number of query embeddings kept in memory */
  queryCacheSize: number;
}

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

/**
 * Reads the configuration from the environment. The embedding model and its
 * dimensions are not configured here: they are taken from the index, because
 * queries must be embedded exactly like the indexed documents.
 */
export function loadConfig(): ServerConfig {
  return {
    port: intFromEnv("PORT", 8080),
    indexPath: process.env.MCP_INDEX_PATH || "data/index.json",
    embeddingsBaseURL:
      process.env.EMBEDDINGS_BASE_URL || DEFAULT_EMBEDDINGS_BASE_URL,
    embeddingsApiKey: process.env.EMBEDDINGS_API_KEY || undefined,
    rateLimitPerMinute: intFromEnv("RATE_LIMIT_PER_MINUTE", 60),
    queryCacheSize: intFromEnv("QUERY_CACHE_SIZE", 1000),
  };
}
