import { useEffect, useMemo, useState } from "react";
import { answerWithChatModel } from "../../src/chat-answer.ts";
import { evaluate, type Metrics } from "../../src/evaluate.ts";
import type { Hit, Mode } from "../../src/retrieve.ts";
import { tokenize } from "../../src/text.ts";
import { CHUNKS, DOCS, GOLDEN, getRetriever } from "./corpus.ts";

const EXAMPLES = [
  "How do I get a refund?",
  "What happens if I edit the same note on two devices?",
  "Can I share a notebook with someone who has no account?",
  "How long do you keep my notes after I delete my account?",
  "Does Nimbus support printing on Linux?",
];

const KEY_STORAGE = "grounded/openrouter-key";

type AnswerState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; text: string; citations: { n: number; source: string; title: string; quote: string }[]; model: string; uncited: boolean; invalid: number };

export function App() {
  const [query, setQuery] = useState(EXAMPLES[0]!);
  const [mode, setMode] = useState<Mode>("hybrid");
  const [hits, setHits] = useState<Hit[]>([]);
  const [searchMs, setSearchMs] = useState(0);
  const [key, setKey] = useState(() => localStorage.getItem(KEY_STORAGE) ?? "");
  const [answer, setAnswer] = useState<AnswerState>({ status: "idle" });
  const [tab, setTab] = useState<"ask" | "evals" | "corpus">("ask");

  useEffect(() => {
    let live = true;
    const t = performance.now();
    void getRetriever()
      .then((r) => r.search(query, 4, mode))
      .then((h) => {
        if (!live) return;
        setHits(h);
        setSearchMs(performance.now() - t);
      });
    return () => {
      live = false;
    };
  }, [query, mode]);

  const ask = async () => {
    if (!key.trim()) return;
    setAnswer({ status: "loading" });
    try {
      const a = await answerWithChatModel(query, hits, { apiKey: key.trim() });
      setAnswer({ status: "done", text: a.text, citations: a.citations, model: a.model, uncited: a.uncited, invalid: a.invalidCitations });
    } catch (e) {
      setAnswer({ status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  };

  const saveKey = (v: string) => {
    setKey(v);
    if (v.trim()) localStorage.setItem(KEY_STORAGE, v.trim());
    else localStorage.removeItem(KEY_STORAGE);
  };

  return (
    <div className="page">
      <header className="hero">
        <div className="brand">📎 Grounded</div>
        <h1>Cited answers over your docs</h1>
        <p className="lead">
          Hybrid retrieval (BM25 + embeddings, fused with RRF) runs <strong>entirely in your browser</strong> over a small
          documentation set for a fictional notes app, “Nimbus”. Add a free OpenRouter key to get answers whose every claim
          points back to a source — and see the retrieval evals that keep it honest.
        </p>
        <nav className="tabs" role="tablist">
          {(["ask", "evals", "corpus"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t === "ask" ? "Ask" : t === "evals" ? "Retrieval evals" : `Corpus (${CHUNKS.length} chunks)`}
            </button>
          ))}
        </nav>
      </header>

      {tab === "ask" && (
        <main className="grid">
          <section className="card">
            <label className="label" htmlFor="q">
              Question
            </label>
            <input
              id="q"
              className="input"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setAnswer({ status: "idle" });
              }}
            />
            <div className="chips">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  className="chip"
                  onClick={() => {
                    setQuery(ex);
                    setAnswer({ status: "idle" });
                  }}
                >
                  {ex}
                </button>
              ))}
            </div>
            <div className="row">
              <span className="label">Retrieval</span>
              <div className="segmented" role="radiogroup" aria-label="Retrieval mode">
                {(["hybrid", "bm25", "dense"] as const).map((m) => (
                  <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>
                    {m === "bm25" ? "BM25" : m === "dense" ? "Embeddings" : "Hybrid (RRF)"}
                  </button>
                ))}
              </div>
              <span className="muted small">{searchMs.toFixed(1)} ms</span>
            </div>
            <ol className="hits">
              {hits.map((h, i) => (
                <li key={h.chunk.id} className="hit" id={`src-${i + 1}`}>
                  <div className="hit-head">
                    <span className="badge">{i + 1}</span>
                    <span className="hit-title">{h.chunk.title}</span>
                    <span className="muted small">
                      {h.chunk.source} · {h.score.toFixed(3)}
                    </span>
                  </div>
                  <p className="hit-text">
                    <Highlight text={h.chunk.text} query={query} />
                  </p>
                </li>
              ))}
            </ol>
          </section>

          <section className="card">
            <h2>Answer</h2>
            <label className="label" htmlFor="key">
              OpenRouter key (free at{" "}
              <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">
                openrouter.ai/keys
              </a>
              )
            </label>
            <input
              id="key"
              className="input mono"
              type="password"
              placeholder="sk-or-v1-…"
              value={key}
              onChange={(e) => saveKey(e.target.value)}
              autoComplete="off"
            />
            <p className="muted small">Stored only in this browser and sent only to OpenRouter. Uses free models (openrouter/free).</p>
            <button className="primary" disabled={!key.trim() || answer.status === "loading" || hits.length === 0} onClick={ask}>
              {answer.status === "loading" ? "Answering…" : "Answer with citations"}
            </button>
            {answer.status === "error" && <p className="error">{answer.message}</p>}
            {answer.status === "done" && (
              <div className="answer">
                <p>
                  <Cited text={answer.text} />
                </p>
                {answer.uncited && <p className="warn">⚠ No citations: treat this answer as unverified.</p>}
                {answer.invalid > 0 && <p className="warn">Removed {answer.invalid} citation(s) to sources that were never retrieved.</p>}
                {answer.citations.length > 0 && (
                  <ul className="sources">
                    {answer.citations.map((c) => (
                      <li key={c.n}>
                        <span className="badge">{c.n}</span> <strong>{c.title}</strong> <span className="muted small">{c.source}</span>
                        <div className="quote">“{c.quote}”</div>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="muted small">Model: {answer.model}</p>
              </div>
            )}
            {answer.status === "idle" && !key && (
              <p className="muted">Without a key you can still explore retrieval on the left: switch modes and watch the ranking change.</p>
            )}
          </section>
        </main>
      )}

      {tab === "evals" && <Evals />}
      {tab === "corpus" && <Corpus />}

      <footer className="foot">
        <a href="https://github.com/forjoa/grounded">Source on GitHub</a> · TypeScript, no backend · Same library powers the CLI, which uses
        Claude's native citations.
      </footer>
    </div>
  );
}

function Highlight({ text, query }: { text: string; query: string }) {
  // Short words ("get", "can") match everywhere and add noise.
  const terms = useMemo(() => new Set(tokenize(query).filter((t) => t.length > 3)), [query]);
  const parts = text.split(/(\s+)/);
  return (
    <>
      {parts.map((p, i) => {
        const t = tokenize(p)[0];
        return t && terms.has(t) ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>;
      })}
    </>
  );
}

function Cited({ text }: { text: string }) {
  const parts = text.split(/(\[\d+\])/);
  return (
    <>
      {parts.map((p, i) => {
        const m = /^\[(\d+)\]$/.exec(p);
        return m ? (
          <sup key={i} className="cite">
            {m[1]}
          </sup>
        ) : (
          <span key={i}>{p}</span>
        );
      })}
    </>
  );
}

function Evals() {
  const [rows, setRows] = useState<Metrics[] | null>(null);
  const [k, setK] = useState(3);
  useEffect(() => {
    let live = true;
    setRows(null);
    void (async () => {
      const r = await getRetriever();
      const out: Metrics[] = [];
      for (const mode of ["bm25", "dense", "hybrid"] as const) {
        out.push(await evaluate((q, kk) => r.search(q, kk, mode), GOLDEN, mode, k));
      }
      if (live) setRows(out);
    })();
    return () => {
      live = false;
    };
  }, [k]);
  return (
    <main className="card wide">
      <h2>Retrieval evals, computed live</h2>
      <p className="muted">
        {GOLDEN.length} hand-written questions, each labelled with the document section that answers it. A retriever change ships only if
        these don’t regress — the same numbers run in CI on every push.
      </p>
      <div className="row">
        <span className="label">Top k</span>
        <div className="segmented">
          {[1, 3, 5].map((v) => (
            <button key={v} className={k === v ? "on" : ""} onClick={() => setK(v)}>
              {v}
            </button>
          ))}
        </div>
      </div>
      {!rows ? (
        <p>Running…</p>
      ) : (
        <>
          <table className="table">
            <thead>
              <tr>
                <th>Mode</th>
                <th>Hit rate @{k}</th>
                <th>MRR</th>
                <th>Misses</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label}>
                  <td>{r.label === "bm25" ? "BM25" : r.label === "dense" ? "Embeddings (hashing)" : "Hybrid (RRF)"}</td>
                  <td>
                    <div className="bar">
                      <div style={{ width: `${r.recall * 100}%` }} />
                      <span>{(r.recall * 100).toFixed(0)}%</span>
                    </div>
                  </td>
                  <td>{r.mrr.toFixed(2)}</td>
                  <td>{r.misses.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <details>
            <summary>Questions the hybrid retriever misses at k={k}</summary>
            <ul>
              {rows.find((r) => r.label === "hybrid")!.misses.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </details>
          <p className="muted small">
            The offline embedder hashes words and character trigrams: it is fuzzy, not semantic. With real embeddings (Voyage, in the CLI) the
            dense and hybrid rows improve; the point of the harness is to measure that instead of assuming it.
          </p>
        </>
      )}
    </main>
  );
}

function Corpus() {
  return (
    <main className="card wide">
      <h2>The corpus</h2>
      <p className="muted">
        {DOCS.length} Markdown files, split on headings into {CHUNKS.length} chunks that keep their heading path as a title.
      </p>
      {DOCS.map((d) => (
        <details key={d.source}>
          <summary>
            {d.source} <span className="muted small">({CHUNKS.filter((c) => c.source === d.source).length} chunks)</span>
          </summary>
          <pre className="doc">{d.text}</pre>
        </details>
      ))}
    </main>
  );
}
