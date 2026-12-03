import { z } from "zod";
import { MODEL, type CreateFn } from "./answer.js";
import type { Hit, Mode, Retriever } from "./retrieve.js";
import { rrf } from "./retrieve.js";

const Expansion = z.object({ queries: z.array(z.string().min(1)).min(1).max(5) });

export const EXPAND_PROMPT = `Rewrite a user's question into search queries for a documentation search engine.
Users phrase things differently from docs ("money back" vs "refund", "on a plane" vs "offline").
Return 3 short queries that use the vocabulary documentation would use. Do not answer the question.`;

/**
 * Query expansion: ask Claude for doc-style rewrites of the question. Uses structured
 * outputs so the reply is always parseable JSON; falls back to the original query alone.
 */
export async function expandQuery(question: string, create: CreateFn): Promise<string[]> {
  const message = await create({
    model: MODEL,
    max_tokens: 1000,
    system: EXPAND_PROMPT,
    output_config: {
      effort: "low",
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: { queries: { type: "array", items: { type: "string" } } },
          required: ["queries"],
          additionalProperties: false,
        },
      },
    },
    messages: [{ role: "user", content: question }],
  });
  const text = message.content.find((b) => b.type === "text");
  if (message.stop_reason === "refusal" || !text || text.type !== "text") return [question];
  try {
    const parsed = Expansion.safeParse(JSON.parse(text.text));
    return parsed.success ? [question, ...parsed.data.queries.filter((q) => q !== question)] : [question];
  } catch {
    return [question];
  }
}

/** Retrieve for each query variant and fuse the rankings with RRF. */
export async function searchExpanded(retriever: Retriever, queries: string[], k = 5, mode: Mode = "hybrid"): Promise<Hit[]> {
  const depth = Math.max(k * 4, 20);
  const runs = await Promise.all(queries.map((q) => retriever.search(q, depth, mode)));
  const rankings = runs.map((hits) => hits.map((h) => ({ index: retriever.chunks.indexOf(h.chunk), score: h.score })));
  return rrf(rankings)
    .slice(0, k)
    .map(({ index, score }) => ({ chunk: retriever.chunks[index]!, score }));
}
