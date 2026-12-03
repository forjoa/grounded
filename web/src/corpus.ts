import { chunkMarkdown, type Chunk } from "../../src/chunk.ts";
import { HashingEmbedder } from "../../src/embed.ts";
import type { GoldenItem } from "../../src/evaluate.ts";
import { Retriever } from "../../src/retrieve.ts";
import goldenRaw from "../../evals/golden.jsonl?raw";

// The demo corpus (fictional "Nimbus" notes app docs) and golden set are bundled at build time.
const files = import.meta.glob("../../docs/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export const DOCS = Object.entries(files)
  .map(([path, text]) => ({ source: path.split("/").pop()!, text }))
  .sort((a, b) => a.source.localeCompare(b.source));

export const CHUNKS: Chunk[] = DOCS.flatMap((d) => chunkMarkdown(d.source, d.text));

export const GOLDEN: GoldenItem[] = goldenRaw
  .split("\n")
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l) as GoldenItem);

let retriever: Promise<Retriever> | null = null;
/** Built once in the browser: hashing embeddings are computed locally, no API call. */
export const getRetriever = () => (retriever ??= Retriever.build(CHUNKS, new HashingEmbedder()));
