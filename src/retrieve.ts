import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { BM25, type Scored } from "./bm25.js";
import { chunkMarkdown, type Chunk } from "./chunk.js";
import { cosine, type Embedder } from "./embed.js";

export type Mode = "bm25" | "dense" | "hybrid";

export interface Hit {
  chunk: Chunk;
  score: number;
}

export interface SerializedIndex {
  version: 1;
  embedder: string;
  chunks: Chunk[];
  vectors: number[][];
}

/** Reciprocal Rank Fusion: robust to the very different score scales of BM25 and cosine. */
export function rrf(rankings: Scored[][], k = 60): Scored[] {
  const fused = new Map<number, number>();
  for (const ranking of rankings) {
    ranking.forEach(({ index }, rank) => fused.set(index, (fused.get(index) ?? 0) + 1 / (k + rank + 1)));
  }
  return [...fused].map(([index, score]) => ({ index, score })).sort((a, b) => b.score - a.score);
}

export class Retriever {
  private readonly bm25: BM25;

  private constructor(
    readonly chunks: Chunk[],
    private readonly vectors: number[][],
    private readonly embedder: Embedder,
  ) {
    // Index the heading path too: it is often the best summary of a chunk.
    this.bm25 = new BM25(chunks.map((c) => `${c.title}\n${c.text}`));
  }

  static async build(chunks: Chunk[], embedder: Embedder): Promise<Retriever> {
    const vectors = await embedder.embed(
      chunks.map((c) => `${c.title}\n${c.text}`),
      "document",
    );
    return new Retriever(chunks, vectors, embedder);
  }

  static load(index: SerializedIndex, embedder: Embedder): Retriever {
    if (index.embedder !== embedder.name) {
      throw new Error(`Index was built with ${index.embedder}, but the current embedder is ${embedder.name}. Re-index.`);
    }
    return new Retriever(index.chunks, index.vectors, embedder);
  }

  toJSON(): SerializedIndex {
    return { version: 1, embedder: this.embedder.name, chunks: this.chunks, vectors: this.vectors };
  }

  async search(query: string, k = 5, mode: Mode = "hybrid"): Promise<Hit[]> {
    const depth = Math.max(k * 4, 20);
    const lexical = mode === "dense" ? [] : this.bm25.search(query, depth);
    let dense: Scored[] = [];
    if (mode !== "bm25") {
      const [q] = await this.embedder.embed([query], "query");
      dense = this.vectors
        .map((v, index) => ({ index, score: cosine(q!, v) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, depth);
    }
    const ranked = mode === "bm25" ? lexical : mode === "dense" ? dense : rrf([lexical, dense]);
    return ranked.slice(0, k).map(({ index, score }) => ({ chunk: this.chunks[index]!, score }));
  }
}

export async function loadCorpus(root: string): Promise<Chunk[]> {
  const files: string[] = [];
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (/\.(md|markdown|txt)$/i.test(entry.name)) files.push(path);
    }
  };
  await walk(root);
  files.sort();
  const chunks: Chunk[] = [];
  for (const file of files) chunks.push(...chunkMarkdown(relative(root, file), await readFile(file, "utf8")));
  return chunks;
}
