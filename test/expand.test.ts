import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import type { CreateFn } from "../src/answer.js";
import { chunkMarkdown } from "../src/chunk.js";
import { HashingEmbedder } from "../src/embed.js";
import { expandQuery, searchExpanded } from "../src/expand.js";
import { Retriever } from "../src/retrieve.js";

const reply = (text: string, stop_reason = "end_turn"): CreateFn => async () =>
  ({ content: [{ type: "text", text }], stop_reason, usage: { input_tokens: 0, output_tokens: 0 } }) as unknown as Anthropic.Beta.BetaMessage;

describe("expandQuery", () => {
  it("keeps the original question first and adds the rewrites", async () => {
    const queries = await expandQuery("money back yearly?", reply('{"queries":["annual plan refund","refund policy"]}'));
    expect(queries).toEqual(["money back yearly?", "annual plan refund", "refund policy"]);
  });

  it("asks for JSON via structured outputs", async () => {
    let params: Parameters<CreateFn>[0] | undefined;
    await expandQuery("q", async (p) => {
      params = p;
      return reply('{"queries":["x"]}')(p);
    });
    expect(params?.output_config?.format?.type).toBe("json_schema");
  });

  it.each([["not json"], ['{"queries":[]}'], ['{"other":1}']])("falls back to the question on %s", async (text) => {
    expect(await expandQuery("q", reply(text))).toEqual(["q"]);
  });

  it("falls back on refusal", async () => {
    expect(await expandQuery("q", reply("", "refusal"))).toEqual(["q"]);
  });
});

describe("searchExpanded", () => {
  it("finds a section only a rewrite matches", async () => {
    const chunks = chunkMarkdown(
      "help.md",
      "# Refunds\n\nAnnual plans are refundable within 14 days.\n\n# Offline\n\nThe app works without a connection.",
    );
    const r = await Retriever.build(chunks, new HashingEmbedder(256));
    const hits = await searchExpanded(r, ["get my money back", "annual refund"], 1, "bm25");
    expect(hits[0]!.chunk.title).toBe("Refunds");
  });
});
