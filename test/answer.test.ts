import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { answer, buildRequest, renderAnswer } from "../src/answer.js";
import type { Hit } from "../src/retrieve.js";

const hits: Hit[] = [
  { chunk: { id: "b#0", source: "billing.md", title: "Billing › Refunds", text: "Annual plans: 14 days." }, score: 1 },
  { chunk: { id: "b#1", source: "billing.md", title: "Billing › Plans", text: "Pro costs 6 €." }, score: 0.5 },
];

const message = (content: unknown[], stop_reason = "end_turn") =>
  ({ content, stop_reason, usage: { input_tokens: 100, output_tokens: 20 } }) as unknown as Anthropic.Beta.BetaMessage;

const cite = (i: number, text: string) => ({
  type: "search_result_location",
  search_result_index: i,
  source: hits[i]!.chunk.source,
  title: hits[i]!.chunk.title,
  cited_text: text,
  start_block_index: 0,
  end_block_index: 1,
});

describe("buildRequest", () => {
  it("sends each hit as a citable search_result before the question", () => {
    const req = buildRequest("refund?", hits);
    const content = req.messages[0]!.content as Anthropic.Beta.BetaContentBlockParam[];
    expect(content.map((b) => b.type)).toEqual(["search_result", "search_result", "text"]);
    expect(content[0]).toMatchObject({ source: "billing.md", citations: { enabled: true } });
  });
});

describe("renderAnswer", () => {
  it("numbers distinct sources and appends markers after cited spans", () => {
    const res = renderAnswer(
      message([
        { type: "text", text: "You have 14 days", citations: [cite(0, "Annual plans: 14 days.")] },
        { type: "text", text: " and Pro is 6 €", citations: [cite(1, "Pro costs 6 €."), cite(0, "Annual plans: 14 days.")] },
        { type: "text", text: "." },
      ]),
      hits,
    );
    expect(res.text).toBe("You have 14 days[1] and Pro is 6 €[2][1].");
    expect(res.citations.map((c) => [c.n, c.title])).toEqual([
      [1, "Billing › Refunds"],
      [2, "Billing › Plans"],
    ]);
  });

  it("handles refusals", () => {
    expect(renderAnswer(message([], "refusal"), hits).refused).toBe(true);
  });
});

describe("answer", () => {
  it("does not call the model when nothing was retrieved", async () => {
    const res = await answer("q", [], () => Promise.reject(new Error("should not be called")));
    expect(res.citations).toEqual([]);
  });
});
