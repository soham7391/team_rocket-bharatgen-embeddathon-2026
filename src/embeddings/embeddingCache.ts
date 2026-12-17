import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface EmbeddingCacheKeyParams {
  modelId: string;
  text: string;
  dimensions?: number;
  instruction?: string;
}

interface CachedVectorRecord {
  model_id: string;
  dimensions: number | null;
  instruction: string | null;
  vector: number[];
}

/**
 * Computes a deterministic cache key for an embedding request so repeated
 * threshold sweeps or normalization experiments do not re-spend API calls.
 */
export function computeEmbeddingCacheKey(params: EmbeddingCacheKeyParams): string {
  const payload = JSON.stringify([
    params.modelId,
    params.dimensions ?? null,
    params.instruction ?? null,
    params.text
  ]);
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

/**
 * Simple per-vector JSON cache on local disk.
 * Each entry is stored by content hash so partial writes never corrupt other keys.
 */
export class EmbeddingCache {
  private readonly cacheDir: string;

  constructor(cacheDir = path.resolve(process.cwd(), '.cache', 'embeddings')) {
    this.cacheDir = cacheDir;
  }

  public getDirectory(): string {
    return this.cacheDir;
  }

  public get(params: EmbeddingCacheKeyParams): number[] | undefined {
    const filePath = this.getFilePath(params);
    if (!fs.existsSync(filePath)) {
      return undefined;
    }

    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<CachedVectorRecord>;
      if (
        !Array.isArray(parsed.vector) ||
        parsed.vector.length === 0 ||
        !parsed.vector.every((v) => typeof v === 'number' && Number.isFinite(v))
      ) {
        return undefined;
      }
      return parsed.vector;
    } catch {
      return undefined;
    }
  }

  public set(params: EmbeddingCacheKeyParams, vector: readonly number[]): void {
    fs.mkdirSync(this.cacheDir, { recursive: true });
    const record: CachedVectorRecord = {
      model_id: params.modelId,
      dimensions: params.dimensions ?? null,
      instruction: params.instruction ?? null,
      vector: [...vector]
    };
    fs.writeFileSync(this.getFilePath(params), JSON.stringify(record), 'utf8');
  }

  private getFilePath(params: EmbeddingCacheKeyParams): string {
    return path.join(this.cacheDir, `${computeEmbeddingCacheKey(params)}.json`);
  }
}
