# grounded

[![CI](https://github.com/forjoa/grounded/actions/workflows/ci.yml/badge.svg)](https://github.com/forjoa/grounded/actions/workflows/ci.yml)

**Cited answers over your own docs**, in a few hundred lines of TypeScript you can read in one sitting:
markdown-aware chunking, hybrid retrieval (BM25 + embeddings fused with Reciprocal Rank Fusion),
answers from Claude that cite the exact passages they rely on, and an eval harness that tells you whether
a retrieval change actually helped.

**Live demo:** [grounded-citations.vercel.app](https://grounded-citations.vercel.app): retrieval and the evals run in your browser
(no backend); paste a free [OpenRouter](https://openrouter.ai/keys) key to get cited answers from free models. The web app
lives in [`web/`](web) and imports this library directly.

**Use it on your own docs:** switch to *Your docs* and drop in Markdown or text files (or paste text). They are chunked,
indexed and searched in your browser and kept in its local storage; only the top passages for a question go to the model,
and only when you ask for an answer.

**Two ways to cite:** with Claude, sources go in as `search_result` blocks and citations come back natively
(`src/answer.ts`). With any other chat model, sources are numbered in the prompt and the `[n]` markers are validated
against what was retrieved: citations to sources that were never given are dropped and uncited answers are flagged
(`src/chat-answer.ts`).

| Ask, with ranked sources | Retrieval evals, live |
| --- | --- |
| ![Hybrid retrieval in the browser](assets/ask.png) | ![Hit rate and MRR per retrieval mode](assets/evals.png) |

Illustrative `ask` output (the exact wording comes from the model):

```
$ grounded ask "Can I get my money back on an annual plan?"

Yes — annual plans can be refunded in full within 14 days of purchase.[1] After that, cancelling only
stops the renewal; there's no partial refund for the remaining months.[1]

[1] billing.md — Billing › Refunds
    “Annual plans can be refunded in full within 14 days of purchase. After that, cancelling stops …”
```

## How it works

```
docs/*.md ──► chunkMarkdown ──► chunks with heading path ("Billing › Refunds")
                                   │
                    ┌──────────────┴──────────────┐
                 BM25 (lexical)            embeddings (dense)
                    └──────────────┬──────────────┘
                        Reciprocal Rank Fusion (k=60)
                                   │ top-k
                 Claude + search_result blocks (citations on)
                                   │
                    answer text with [n] markers + quotes
```

- **Chunking respects structure.** Chunks never cross a heading, fenced code is not mistaken for headings, and every
  chunk carries its heading path — indexed for retrieval and used as the citation title.
- **Hybrid retrieval with RRF.** BM25 scores and cosine similarities live on different scales; RRF fuses ranks instead
  of scores, so neither needs tuning.
- **Pluggable embeddings.** [Voyage AI](https://docs.voyageai.com) when `VOYAGE_API_KEY` is set; otherwise a deterministic,
  offline feature-hashing embedder (words + character trigrams) so everything — tests, CI, evals — runs without keys.
  The index records which embedder built it and refuses to mix them.
- **Citations are native, not prompt-engineered.** Retrieved chunks are sent as `search_result` content blocks with
  citations enabled, so Claude returns structured `search_result_location` citations with the exact quoted text.
  `renderAnswer` turns them into `[n]` markers and a deduplicated source list. Refusals are handled explicitly and
  server-side fallbacks are on.
- **No retrieval, no model call.** If nothing relevant is found, the answer says so without spending tokens.

## Evals

`evals/golden.jsonl` has 25 support-style questions over the sample corpus in `docs/` (a fictional note-taking app),
each labelled with the section that answers it. Questions are deliberately phrased the way users write, not the way
docs are written ("get my money back on a yearly subscription" vs. "annual plans can be refunded").

```bash
npm run index && npm run eval -- --k 3
```

Results with the **offline hashing embedder** (what CI runs on every push):

| mode   | hit@1 | hit@3 | MRR@3 |
| ------ | ----- | ----- | ----- |
| bm25   | 76.0% | 88.0% | 0.820 |
| dense  | 76.0% | 84.0% | 0.800 |
| hybrid | 76.0% | 84.0% | 0.800 |

The misses are the interesting part: *yearly ↔ annual*, *on a plane without internet ↔ offline*,
*laggy ↔ slow*. These are vocabulary gaps that no lexical method — BM25 or hashed n-grams — can close, which is
exactly what semantic embeddings are for. That is the point of keeping the eval in the repo: switch the embedder
(`VOYAGE_API_KEY=… npm run index`) and the same command shows whether the change pays for itself.

### Query expansion (`--expand`)

For vocabulary gaps there is also an LLM option: `--expand` asks Claude (structured outputs, so the reply is always
valid JSON) for three doc-style rewrites of the question, retrieves for each and fuses the rankings with RRF, keeping
the original question in the mix. Any failure (refusal, bad JSON) falls back to the original query.
`npm run eval -- --k 3 --expand` adds an `expand` row next to the offline modes, so its gain can be measured
against its cost (one small extra model call per question) — it needs `ANTHROPIC_API_KEY`, so CI does not run it.

## Usage

```bash
npm install
npm run index                       # or: npx tsx src/cli.ts index <your-docs-dir>
npx tsx src/cli.ts search "sync is stuck" --mode hybrid
ANTHROPIC_API_KEY=… npx tsx src/cli.ts ask "Who can delete a workspace?"
```

| Command | What it does |
| --- | --- |
| `index <dir>` | Chunk every `.md`/`.txt` file and build the BM25 + vector index (`index.json`) |
| `search "<q>"` | Show the top chunks for `--mode bm25 \| dense \| hybrid` |
| `ask "<q>" [--expand]` | Retrieve (optionally with query expansion), then answer with citations (Claude, `claude-opus-5-5` by default; override with `GROUNDED_MODEL`) |
| `eval <golden.jsonl> [--expand]` | hit@k and MRR for each mode (plus `expand`), and the questions each one missed |

## Code map

| File | |
| --- | --- |
| `src/chunk.ts` | Markdown-aware chunker |
| `src/text.ts` | Tokenizer (accent folding, EN/ES stopwords, light stemming) |
| `src/bm25.ts` | Okapi BM25 |
| `src/embed.ts` | `Embedder` interface, hashing and Voyage embedders, cosine |
| `src/retrieve.ts` | `Retriever` (build / save / load / search) and RRF |
| `src/answer.ts` | Request building with `search_result` blocks, citation rendering |
| `src/expand.ts` | LLM query expansion with structured outputs, multi-query RRF |
| `src/evaluate.ts` | hit@k / MRR over a golden set |

Tests (`npm test`) cover each piece, including citation rendering from recorded response shapes, with no network.

## License

MIT
