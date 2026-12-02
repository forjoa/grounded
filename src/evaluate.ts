import type { Mode, Retriever } from "./retrieve.js";

export interface GoldenItem {
  question: string;
  /** Any chunk from one of these sources counts as relevant ("file.md" or "file.md#Heading"). */
  relevant: string[];
}

export interface Metrics {
  mode: Mode;
  k: number;
  recall: number;
  mrr: number;
  misses: string[];
}

const matches = (source: string, title: string, target: string) => {
  const [file, heading] = target.split("#");
  return source === file && (!heading || title.toLowerCase().includes(heading.toLowerCase()));
};

/** Hit-rate@k (did any relevant chunk appear in the top k) and MRR over a golden set. */
export async function evaluate(retriever: Retriever, golden: GoldenItem[], mode: Mode, k = 5): Promise<Metrics> {
  let found = 0;
  let rr = 0;
  const misses: string[] = [];
  for (const item of golden) {
    const hits = await retriever.search(item.question, k, mode);
    const rank = hits.findIndex((h) => item.relevant.some((r) => matches(h.chunk.source, h.chunk.title, r)));
    if (rank >= 0) {
      found++;
      rr += 1 / (rank + 1);
    } else {
      misses.push(item.question);
    }
  }
  return { mode, k, recall: found / golden.length, mrr: rr / golden.length, misses };
}
