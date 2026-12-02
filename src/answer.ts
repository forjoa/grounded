import Anthropic from "@anthropic-ai/sdk";
import type { Hit } from "./retrieve.js";

export const MODEL = process.env.GROUNDED_MODEL ?? "claude-opus-5-5";

export interface Citation {
  /** 1-based number shown to the reader, one per distinct cited chunk. */
  n: number;
  source: string;
  title: string;
  quote: string;
}

export interface Answer {
  /** Answer text with [n] markers after each cited span. */
  text: string;
  citations: Citation[];
  refused: boolean;
  usage: { input: number; output: number };
}

type CreateParams = Anthropic.Beta.MessageCreateParamsNonStreaming;
export type CreateFn = (params: CreateParams) => Promise<Anthropic.Beta.BetaMessage>;

export const SYSTEM_PROMPT = `You answer questions using only the search results provided in the user turn.
Cite the results that support each claim. If the results do not contain the answer, say so plainly instead of guessing.
Be concise: a short paragraph or a few bullet points.`;

export function buildRequest(question: string, hits: Hit[]): CreateParams {
  const results: Anthropic.Beta.BetaSearchResultBlockParam[] = hits.map((h) => ({
    type: "search_result",
    source: h.chunk.source,
    title: h.chunk.title,
    content: [{ type: "text", text: h.chunk.text }],
    citations: { enabled: true },
  }));
  return {
    model: MODEL,
    max_tokens: 4000,
    system: SYSTEM_PROMPT,
    output_config: { effort: "low" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages: [{ role: "user", content: [...results, { type: "text", text: question }] }],
  };
}

/** Turns Claude's cited text blocks into plain text with [n] markers and a deduplicated source list. */
export function renderAnswer(message: Anthropic.Beta.BetaMessage, hits: Hit[]): Answer {
  const usage = { input: message.usage.input_tokens, output: message.usage.output_tokens };
  if (message.stop_reason === "refusal") return { text: "The model declined to answer.", citations: [], refused: true, usage };

  const citations: Citation[] = [];
  const numberFor = new Map<number, number>();
  let text = "";
  for (const block of message.content) {
    if (block.type !== "text") continue;
    text += block.text;
    const markers = new Set<number>();
    for (const c of block.citations ?? []) {
      if (c.type !== "search_result_location") continue;
      const hit = hits[c.search_result_index];
      if (!hit) continue;
      let n = numberFor.get(c.search_result_index);
      if (n === undefined) {
        n = citations.length + 1;
        numberFor.set(c.search_result_index, n);
        citations.push({ n, source: hit.chunk.source, title: hit.chunk.title, quote: c.cited_text.trim() });
      }
      markers.add(n);
    }
    if (markers.size) text += [...markers].map((n) => `[${n}]`).join("");
  }
  return { text: text.trim(), citations, refused: false, usage };
}

export async function answer(question: string, hits: Hit[], create: CreateFn): Promise<Answer> {
  if (hits.length === 0) {
    return { text: "No relevant documents were found.", citations: [], refused: false, usage: { input: 0, output: 0 } };
  }
  return renderAnswer(await create(buildRequest(question, hits)), hits);
}

export function claudeCreate(client = new Anthropic()): CreateFn {
  return (params) => client.beta.messages.create(params);
}
