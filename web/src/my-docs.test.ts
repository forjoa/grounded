import { describe, expect, it } from "vitest";
import { isAccepted, loadDocs, mergeDocs, saveDocs, uniqueName, type Doc } from "./my-docs.ts";

const doc = (source: string, text = "hello"): Doc => ({ source, text });

describe("mergeDocs", () => {
  it("adds, replaces by name and keeps the list sorted", () => {
    const { docs } = mergeDocs([doc("b.md"), doc("a.md", "old")], [doc("a.md", "new"), doc("c.txt")]);
    expect(docs.map((d) => [d.source, d.text])).toEqual([
      ["a.md", "new"],
      ["b.md", "hello"],
      ["c.txt", "hello"],
    ]);
  });

  it("skips empty documents and ones that exceed the size budget", () => {
    const { docs, skipped } = mergeDocs([doc("a.md", "x".repeat(8))], [doc("empty.md", "  \n "), doc("big.md", "y".repeat(5)), doc("ok.md", "z")], 10);
    expect(skipped).toEqual(["empty.md", "big.md"]);
    expect(docs.map((d) => d.source)).toEqual(["a.md", "ok.md"]);
  });

  it("lets a replacement use the space of the document it replaces", () => {
    const { docs, skipped } = mergeDocs([doc("a.md", "x".repeat(9))], [doc("a.md", "y".repeat(10))], 10);
    expect(skipped).toEqual([]);
    expect(docs[0]!.text).toHaveLength(10);
  });

  it("normalises Windows line endings", () => {
    expect(mergeDocs([], [doc("w.md", "# T\r\nbody\r\n")]).docs[0]!.text).toBe("# T\nbody");
  });
});

describe("uniqueName", () => {
  it("slugifies and avoids collisions", () => {
    expect(uniqueName("Team Handbook!", [])).toBe("team-handbook.md");
    expect(uniqueName("notes.txt", [doc("notes.md")])).toBe("notes-2.md");
    expect(uniqueName("   ", [])).toBe("pasted.md");
  });
});

describe("storage", () => {
  it("round-trips and ignores corrupt data", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    expect(saveDocs([doc("a.md")], storage)).toBe(true);
    expect(loadDocs(storage)).toEqual([doc("a.md")]);
    store.set("grounded/my-docs/v1", "{not json");
    expect(loadDocs(storage)).toEqual([]);
    expect(saveDocs([], storage)).toBe(true);
    expect(store.size).toBe(0);
  });

  it("reports a full quota instead of throwing", () => {
    const full = {
      setItem: () => {
        throw new DOMException("quota", "QuotaExceededError");
      },
      removeItem: () => {},
    };
    expect(saveDocs([doc("a.md")], full)).toBe(false);
  });
});

it("accepts text formats only", () => {
  expect(["a.md", "B.MARKDOWN", "c.txt", "d.mdx", "e.rst"].every(isAccepted)).toBe(true);
  expect(isAccepted("f.pdf")).toBe(false);
});
