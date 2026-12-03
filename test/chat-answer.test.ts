import { describe, expect, it } from "vitest";
import { answerWithChatModel, buildChatMessages, parseCitedAnswer } from "../src/chat-answer.js";
import type { Hit } from "../src/retrieve.js";

const hit = (source: string, title: string, text: string): Hit => ({ chunk: { id: source + title, source, title, text }, score: 1 });
const hits = [
  hit("billing.md", "Billing › Refunds", "Refunds are available within 14 days of purchase. Contact support to request one."),
  hit("sync.md", "Sync › Conflicts", "When two devices edit the same note, Nimbus keeps both versions and marks a conflict."),
  hit("account.md", "Account › Delete", "Deleting your account removes all notes after 30 days."),
];

describe("buildChatMessages", () => {
  it("numbers the sources with their titles", () => {
    const [system, user] = buildChatMessages("Can I get a refund?", hits);
    expect(system!.content).toMatch(/square brackets/);
    expect(user!.content).toContain("[1] Billing › Refunds (billing.md)");
    expect(user!.content).toContain("[3] Account › Delete (account.md)");
    expect(user!.content.endsWith("Question: Can I get a refund?")).toBe(true);
  });
});

describe("parseCitedAnswer", () => {
  it("renumbers citations in order of use and keeps the sources", () => {
    const a = parseCitedAnswer("Conflicts keep both versions [2]. Refunds last 14 days [1][2].", hits);
    expect(a.text).toBe("Conflicts keep both versions [1]. Refunds last 14 days [2][1].");
    expect(a.citations.map((c) => [c.n, c.source])).toEqual([
      [1, "sync.md"],
      [2, "billing.md"],
    ]);
    expect(a.citations[1]!.quote).toBe("Refunds are available within 14 days of purchase.");
    expect(a.uncited).toBe(false);
  });

  it("drops citations to sources that were never given and handles [1, 3]", () => {
    const a = parseCitedAnswer("Yes [7]. Also this [1, 3].", hits);
    expect(a.text).toBe("Yes. Also this [1][2].");
    expect(a.invalidCitations).toBe(1);
  });

  it("flags answers with no citations, but not an honest 'not covered'", () => {
    expect(parseCitedAnswer("Probably yes.", hits).uncited).toBe(true);
    expect(parseCitedAnswer("The documents don't cover this.", hits).uncited).toBe(false);
  });
});

describe("answerWithChatModel", () => {
  it("calls the chat endpoint and parses the reply", async () => {
    let body: any;
    const fetchFn = (async (_url: string, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      return new Response(
        JSON.stringify({ model: "x/y:free", choices: [{ message: { content: "Within 14 days [1]." } }], usage: { prompt_tokens: 50, completion_tokens: 8 } }),
      );
    }) as unknown as typeof fetch;
    const a = await answerWithChatModel("refund?", hits, { apiKey: "k", fetch: fetchFn });
    expect(body.model).toBe("openrouter/free");
    expect(a).toMatchObject({ text: "Within 14 days [1].", model: "x/y:free", usage: { input: 50, output: 8 } });
  });

  it("explains a rejected key", async () => {
    const fetchFn = (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
    await expect(answerWithChatModel("q", hits, { apiKey: "bad", fetch: fetchFn })).rejects.toThrow(/rejected/);
  });
});
