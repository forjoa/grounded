import type { Hit } from "./retrieve.js";

export interface GoldenItem {
  question: string;
  /** Any chunk from one of these sources counts as relevant ("file.md" or "file.md#Heading"). */
  relevant: string[];
}

export type SearchFn = (question: string, k: number) => Promise<Hit[]>;

export interface Metrics {
  label: string;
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
export async function evaluate(search: SearchFn, golden: GoldenItem[], label: string, k = 5): Promise<Metrics> {
  let found = 0;
  let rr = 0;
  const misses: string[] = [];
  for (const item of golden) {
    const hits = await search(item.question, k);
    const rank = hits.findIndex((h) => item.relevant.some((r) => matches(h.chunk.source, h.chunk.title, r)));
    if (rank >= 0) {
      found++;
      rr += 1 / (rank + 1);
    } else {
      misses.push(item.question);
    }
  }
  return { label, k, recall: found / golden.length, mrr: rr / golden.length, misses };
}
