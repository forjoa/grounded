import { tokenize } from "./text.js";

export interface Embedder {
  readonly name: string;
  embed(texts: string[], kind: "document" | "query"): Promise<number[][]>;
}

function normalize(v: number[]): number[] {
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}

/** FNV-1a 32-bit hash. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Offline embedder based on feature hashing of words and character trigrams.
 * It is not semantic, but it is fuzzy (typos, inflections, compound words), free,
 * deterministic and good enough to show what hybrid fusion adds on top of BM25.
 */
export class HashingEmbedder implements Embedder {
  readonly name: string;
  constructor(private readonly dims = 1024) {
    this.name = `hashing-${dims}`;
  }
  async embed(texts: string[], _kind?: "document" | "query"): Promise<number[][]> {
    return texts.map((text) => {
      const v = new Array<number>(this.dims).fill(0);
      const add = (feature: string, weight: number) => {
        const h = hash(feature);
        v[h % this.dims]! += h & 0x80000000 ? -weight : weight;
      };
      for (const word of tokenize(text)) {
        add(`w:${word}`, 1);
        const padded = ` ${word} `;
        for (let i = 0; i + 3 <= padded.length; i++) add(`c:${padded.slice(i, i + 3)}`, 0.5);
      }
      return normalize(v);
    });
  }
}

/** Voyage AI embeddings (https://docs.voyageai.com) — used when VOYAGE_API_KEY is set. */
export class VoyageEmbedder implements Embedder {
  readonly name: string;
  constructor(
    private readonly apiKey: string,
    private readonly model = "voyage-3.5",
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.name = `voyage:${model}`;
  }
  async embed(texts: string[], kind: "document" | "query"): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 128) {
      const res = await this.fetchFn("https://api.voyageai.com/v1/embeddings", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({ input: texts.slice(i, i + 128), model: this.model, input_type: kind }),
      });
      if (!res.ok) throw new Error(`Voyage embeddings failed: ${res.status} ${await res.text()}`);
      const data = (await res.json()) as { data: { embedding: number[]; index: number }[] };
      out.push(...data.data.sort((a, b) => a.index - b.index).map((d) => d.embedding));
    }
    return out;
  }
}

export function defaultEmbedder(env = process.env): Embedder {
  return env.VOYAGE_API_KEY ? new VoyageEmbedder(env.VOYAGE_API_KEY) : new HashingEmbedder();
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return dot / (Math.sqrt(na * nb) || 1);
}
