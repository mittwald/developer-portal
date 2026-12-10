/**
 * Minimal client for OpenAI-compatible `/embeddings` endpoints.
 *
 * Shared by the MCP server (query embeddings) and the index generator in the
 * repository root (document embeddings), so it must not depend on any package.
 */

export const DEFAULT_EMBEDDINGS_BASE_URL =
  "https://llm.aihosting.mittwald.de/v1";
export const DEFAULT_EMBEDDINGS_MODEL = "Qwen3-Embedding-8B";

export interface EmbeddingsConfig {
  baseURL: string;
  apiKey?: string;
  model: string;
  /** Sent as `dimensions`; leave undefined for models that do not support it */
  dimensions?: number;
  /** Timeout of a single request */
  timeoutMs?: number;
  /** Retries on HTTP 429, 5xx and network errors */
  maxRetries?: number;
}

interface EmbeddingsResponse {
  data: { index: number; embedding: number[] }[];
}

export class EmbeddingsError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "EmbeddingsError";
    this.status = status;
  }
}

function isRetryable(err: unknown): boolean {
  if (err instanceof EmbeddingsError) {
    return err.status === undefined || err.status === 429 || err.status >= 500;
  }
  // Network errors and timeouts
  return true;
}

/** Scales a vector to unit length, so that cosine similarity is a dot product */
export function normalize(vector: ArrayLike<number>): Float32Array {
  const result = Float32Array.from(vector);
  let norm = 0;
  for (const value of result) {
    norm += value * value;
  }
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < result.length; i++) {
      result[i] /= norm;
    }
  }
  return result;
}

async function requestEmbeddings(
  config: EmbeddingsConfig,
  inputs: string[],
): Promise<Float32Array[]> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  const response = await fetch(
    `${config.baseURL.replace(/\/+$/, "")}/embeddings`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: config.model,
        input: inputs,
        encoding_format: "float",
        ...(config.dimensions ? { dimensions: config.dimensions } : {}),
      }),
      signal: AbortSignal.timeout(config.timeoutMs ?? 30_000),
    },
  );

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new EmbeddingsError(
      `embeddings request failed with HTTP ${response.status}: ${body.slice(0, 500)}`,
      response.status,
    );
  }

  const { data } = (await response.json()) as EmbeddingsResponse;
  if (!Array.isArray(data) || data.length !== inputs.length) {
    throw new EmbeddingsError(
      `expected ${inputs.length} embeddings, got ${data?.length ?? 0}`,
    );
  }

  const vectors: Float32Array[] = new Array(inputs.length);
  for (const item of data) {
    vectors[item.index] = normalize(item.embedding);
  }
  return vectors;
}

/**
 * Embeds all inputs in one request and returns L2-normalized vectors in the
 * order of the inputs. Callers are responsible for batching.
 */
export async function createEmbeddings(
  config: EmbeddingsConfig,
  inputs: string[],
): Promise<Float32Array[]> {
  const maxRetries = config.maxRetries ?? 3;

  for (let attempt = 0; ; attempt++) {
    try {
      return await requestEmbeddings(config, inputs);
    } catch (err) {
      if (attempt >= maxRetries || !isRetryable(err)) {
        throw err;
      }
      const delay = 500 * 2 ** attempt + Math.random() * 250;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
