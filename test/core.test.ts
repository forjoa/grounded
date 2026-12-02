import { describe, expect, it } from "vitest";
import { BM25 } from "../src/bm25.js";
import { chunkMarkdown } from "../src/chunk.js";
import { cosine, HashingEmbedder } from "../src/embed.js";
import { Retriever, rrf } from "../src/retrieve.js";
import { stem, tokenize } from "../src/text.js";

describe("tokenize", () => {
  it("lowercases, strips accents and stopwords, stems plurals", () => {
    expect(tokenize("The Invoices for Café payments")).toEqual(["invoic", "cafe", "payment"]);
    expect(stem("policies")).toBe("policy");
  });
});

describe("chunkMarkdown", () => {
  const md = "# Billing\n\nIntro.\n\n## Refunds\n\nFirst para.\n\nSecond para.\n\n```\n# not a heading\n```\n\n## Plans\n\nPlans text.";

  it("splits by heading and keeps the heading path as title", () => {
    const chunks = chunkMarkdown("billing.md", md);
    expect(chunks.map((c) => c.title)).toEqual(["Billing", "Billing › Refunds", "Billing › Plans"]);
    expect(chunks[1]!.text).toContain("# not a heading");
  });

  it("packs paragraphs under maxChars and splits long ones on sentences", () => {
    const long = "# T\n\n" + "This is one sentence. ".repeat(40);
    const chunks = chunkMarkdown("t.md", long, { maxChars: 200 });
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.every((c) => c.text.length <= 220)).toBe(true);
  });
});

describe("BM25", () => {
  it("ranks the document with the rarer matching term first", () => {
    const bm = new BM25(["refunds for annual plans", "plans and pricing", "sync conflicts"]);
    expect(bm.search("annual refund")[0]!.index).toBe(0);
    expect(bm.search("nothing matches here")).toEqual([]);
  });
});

describe("HashingEmbedder", () => {
  it("is deterministic and puts inflections closer than unrelated text", async () => {
    const e = new HashingEmbedder(512);
    const [a, b, c] = await e.embed(["refunding invoices", "refund invoice", "offline sync"], "document");
    expect(cosine(a!, b!)).toBeGreaterThan(cosine(a!, c!));
    expect(await e.embed(["x"], "query")).toEqual(await e.embed(["x"], "query"));
  });
});

describe("rrf", () => {
  it("rewards documents ranked well by both lists", () => {
    const fused = rrf([
      [{ index: 1, score: 9 }, { index: 2, score: 5 }],
      [{ index: 2, score: 0.9 }, { index: 3, score: 0.8 }],
    ]);
    expect(fused[0]!.index).toBe(2);
  });
});

describe("Retriever", () => {
  it("round-trips through JSON and refuses a different embedder", async () => {
    const chunks = chunkMarkdown("a.md", "# Sync\n\nOffline changes are queued.\n\n# Billing\n\nRefunds within 14 days.");
    const r = await Retriever.build(chunks, new HashingEmbedder(256));
    const loaded = Retriever.load(r.toJSON(), new HashingEmbedder(256));
    expect((await loaded.search("refund", 1))[0]!.chunk.title).toBe("Billing");
    expect(() => Retriever.load(r.toJSON(), new HashingEmbedder(128))).toThrow(/Re-index/);
  });
});
