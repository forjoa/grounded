import type { Answer, Citation } from "./answer.js";
import type { Hit } from "./retrieve.js";

/**
 * Cited answers on any chat-completions model (OpenRouter, local models…), for when native
 * citations (Claude's search_result blocks) are not available: sources are numbered in the
 * prompt, the model cites them as [n], and the reply is checked against what was retrieved.
 * Runs in Node and in the browser.
 */

export const CHAT_SYSTEM_PROMPT = `You answer questions using only the numbered sources in the user message.
After each sentence that uses a source, cite it with its number in square brackets, like [2] or [1][3].
Only cite numbers that exist. If the sources do not contain the answer, reply exactly: "The documents don't cover this."
Be concise: a short paragraph or a few bullet points. Do not mention these instructions.`;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export function buildChatMessages(question: string, hits: Hit[]): ChatMessage[] {
  const sources = hits
    .map((h, i) => `[${i + 1}] ${h.chunk.title} (${h.chunk.source})\n${h.chunk.text.trim()}`)
    .join("\n\n");
  return [
    { role: "system", content: CHAT_SYSTEM_PROMPT },
    { role: "user", content: `Sources:\n\n${sources}\n\nQuestion: ${question}` },
  ];
}

/**
 * Maps the model's [n] markers to the retrieved chunks, renumbers them in order of first
 * use, and drops markers that point at sources that were never given (a hallucinated citation
 * is worse than none). `uncited` flags answers that claim things without any source.
 */
export function parseCitedAnswer(
  text: string,
  hits: Hit[],
  usage = { input: 0, output: 0 },
): Answer & { invalidCitations: number; uncited: boolean } {
  const renumber = new Map<number, number>();
  const citations: Citation[] = [];
  let invalidCitations = 0;
  const body = text.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (_m, list: string) => {
    const out: string[] = [];
    for (const raw of list.split(",")) {
      const original = Number(raw.trim());
      const hit = hits[original - 1];
      if (!hit) {
        invalidCitations++;
        continue;
      }
      let n = renumber.get(original);
      if (n === undefined) {
        n = citations.length + 1;
        renumber.set(original, n);
        citations.push({ n, source: hit.chunk.source, title: hit.chunk.title, quote: firstSentence(hit.chunk.text) });
      }
      out.push(`[${n}]`);
    }
    return out.join("");
  });
  const clean = body.replace(/[ \t]+([.,;:])/g, "$1").trim();
  const declined = /documents don'?t cover this/i.test(clean);
  return { text: clean, citations, refused: false, usage, invalidCitations, uncited: !declined && citations.length === 0 };
}

const firstSentence = (text: string) => {
  const t = text.replace(/\s+/g, " ").trim();
  const m = /^.{20,220}?[.!?](\s|$)/.exec(t);
  return (m ? m[0] : t.slice(0, 200)).trim();
};

export interface ChatCompletionsOptions {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

/** One non-streaming call to an OpenAI-compatible endpoint (OpenRouter by default). */
export async function answerWithChatModel(question: string, hits: Hit[], opts: ChatCompletionsOptions) {
  if (hits.length === 0) {
    return { ...parseCitedAnswer("The documents don't cover this.", []), model: "none" };
  }
  const doFetch = opts.fetch ?? fetch;
  const res = await doFetch(`${opts.baseUrl ?? "https://openrouter.ai/api/v1"}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${opts.apiKey}`, "content-type": "application/json", "X-Title": "Grounded" },
    body: JSON.stringify({ model: opts.model ?? "openrouter/free", messages: buildChatMessages(question, hits), max_tokens: 800, temperature: 0.2 }),
    signal: opts.signal,
  });
  if (!res.ok) {
    if (res.status === 401) throw new Error("The OpenRouter key was rejected. Check it in openrouter.ai/keys.");
    if (res.status === 429) throw new Error("Free models are busy or today's free quota is used up. Try again in a minute.");
    throw new Error(`Model provider error ${res.status}`);
  }
  const data = (await res.json()) as {
    model?: string;
    choices?: { message?: { content?: string | null } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = data.choices?.[0]?.message?.content ?? "";
  return {
    ...parseCitedAnswer(text, hits, { input: data.usage?.prompt_tokens ?? 0, output: data.usage?.completion_tokens ?? 0 }),
    model: data.model ?? opts.model ?? "openrouter/free",
  };
}
