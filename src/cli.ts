#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { answer, claudeCreate } from "./answer.js";
import { defaultEmbedder } from "./embed.js";
import { evaluate, type GoldenItem } from "./evaluate.js";
import { expandQuery, searchExpanded } from "./expand.js";
import { loadCorpus } from "./corpus.js";
import { Retriever, type Hit, type Mode, type SerializedIndex } from "./retrieve.js";

const HELP = `grounded — cited answers over your markdown docs

Usage:
  grounded index <docs-dir> [--out index.json]
  grounded search "<query>" [--index index.json] [--k 5] [--mode hybrid|bm25|dense]
  grounded ask "<question>" [--index index.json] [--k 5] [--expand]
  grounded eval <golden.jsonl> [--index index.json] [--k 5] [--expand]

--expand rewrites the question into doc-style queries with Claude before retrieving.

Embeddings: Voyage AI when VOYAGE_API_KEY is set, otherwise an offline hashing embedder.
Answers use Claude (ANTHROPIC_API_KEY).`;

async function openIndex(path: string): Promise<Retriever> {
  const data = JSON.parse(await readFile(path, "utf8")) as SerializedIndex;
  return Retriever.load(data, defaultEmbedder());
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string", default: "index.json" },
      index: { type: "string", default: "index.json" },
      k: { type: "string", default: "5" },
      mode: { type: "string", default: "hybrid" },
      help: { type: "boolean", short: "h" },
      expand: { type: "boolean", default: false },
    },
  });
  const [command, arg] = positionals;
  const k = Number(values.k);
  if (values.help || !command || !arg) return console.log(HELP);

  switch (command) {
    case "index": {
      const chunks = await loadCorpus(arg);
      const retriever = await Retriever.build(chunks, defaultEmbedder());
      await writeFile(values.out!, JSON.stringify(retriever.toJSON()));
      console.log(`Indexed ${chunks.length} chunks from ${new Set(chunks.map((c) => c.source)).size} files → ${values.out}`);
      break;
    }
    case "search": {
      const hits = await (await openIndex(values.index!)).search(arg, k, values.mode as Mode);
      for (const [i, h] of hits.entries()) {
        console.log(`${i + 1}. ${h.chunk.source} — ${h.chunk.title}  (${h.score.toFixed(3)})`);
        console.log(`   ${h.chunk.text.slice(0, 160).replaceAll("\n", " ")}…`);
      }
      break;
    }
    case "ask": {
      const retriever = await openIndex(values.index!);
      const create = claudeCreate();
      let hits;
      if (values.expand) {
        const queries = await expandQuery(arg, create);
        console.log(`queries: ${queries.map((q) => `"${q}"`).join(", ")}`);
        hits = await searchExpanded(retriever, queries, k);
      } else {
        hits = await retriever.search(arg, k);
      }
      const result = await answer(arg, hits, create);
      console.log(`\n${result.text}\n`);
      for (const c of result.citations) console.log(`[${c.n}] ${c.source} — ${c.title}\n    “${c.quote}”`);
      console.log(`\n(${result.usage.input} input / ${result.usage.output} output tokens)`);
      break;
    }
    case "eval": {
      const retriever = await openIndex(values.index!);
      const golden = (await readFile(arg, "utf8"))
        .split("\n")
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l) as GoldenItem);
      console.log(`${golden.length} questions, k=${k}\n`);
      console.log("mode     hit@k    MRR");
      const runs: [string, (q: string, k: number) => Promise<Hit[]>][] = (["bm25", "dense", "hybrid"] as const).map(
        (mode) => [mode, (q, n) => retriever.search(q, n, mode)],
      );
      if (values.expand) {
        const create = claudeCreate();
        runs.push(["expand", async (q, n) => searchExpanded(retriever, await expandQuery(q, create), n)]);
      }
      for (const [label, search] of runs) {
        const m = await evaluate(search, golden, label, k);
        console.log(`${label.padEnd(8)} ${(m.recall * 100).toFixed(1).padStart(5)}%  ${m.mrr.toFixed(3)}`);
        if (m.misses.length) console.log(`         misses: ${m.misses.map((q) => `"${q}"`).join(", ")}`);
      }
      break;
    }
    default:
      console.log(HELP);
      process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
