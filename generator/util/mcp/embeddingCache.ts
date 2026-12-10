import * as fs from "fs";
import * as path from "path";
import { createHash } from "crypto";
import { decodeVector, encodeVector } from "../../../mcp/src/searchIndex";

interface SerializedCache {
  model: string;
  dimensions?: number;
  vectors: Record<string, string>;
}

/**
 * Embeddings of previously indexed texts, so that rebuilding the index only
 * embeds texts that changed. Keyed by the hash of the embedded text; only
 * valid for the model and dimensions it was created with.
 */
export class EmbeddingCache {
  private readonly file: string;
  private readonly model: string;
  private readonly dimensions?: number;
  private readonly previous: Map<string, string>;
  private readonly current = new Map<string, string>();

  private constructor(
    file: string,
    model: string,
    dimensions: number | undefined,
    previous: Map<string, string>,
  ) {
    this.file = file;
    this.model = model;
    this.dimensions = dimensions;
    this.previous = previous;
  }

  static load(
    file: string,
    model: string,
    dimensions: number | undefined,
  ): EmbeddingCache {
    let previous = new Map<string, string>();
    if (fs.existsSync(file)) {
      const cache = JSON.parse(
        fs.readFileSync(file, "utf-8"),
      ) as SerializedCache;
      if (cache.model === model && cache.dimensions === dimensions) {
        previous = new Map(Object.entries(cache.vectors));
      }
    }
    return new EmbeddingCache(file, model, dimensions, previous);
  }

  private static key(text: string): string {
    return createHash("sha256").update(text).digest("hex");
  }

  get(text: string): Float32Array | undefined {
    const key = EmbeddingCache.key(text);
    const encoded = this.current.get(key) ?? this.previous.get(key);
    if (encoded === undefined) {
      return undefined;
    }
    this.current.set(key, encoded);
    return decodeVector(encoded);
  }

  set(text: string, vector: Float32Array): void {
    this.current.set(EmbeddingCache.key(text), encodeVector(vector));
  }

  get size(): number {
    return this.previous.size;
  }

  /** Writes the cache, keeping only the texts used since loading it */
  save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const cache: SerializedCache = {
      model: this.model,
      dimensions: this.dimensions,
      vectors: Object.fromEntries(this.current),
    };
    fs.writeFileSync(this.file, JSON.stringify(cache));
  }
}
