import { useEffect, useMemo, useRef, useState } from "react";
import { answerWithChatModel } from "../../src/chat-answer.ts";
import { chunkMarkdown } from "../../src/chunk.ts";
import { HashingEmbedder } from "../../src/embed.ts";
import { evaluate, type Metrics } from "../../src/evaluate.ts";
import { Retriever, type Hit, type Mode } from "../../src/retrieve.ts";
import { tokenize } from "../../src/text.ts";
import { CHUNKS, DOCS, GOLDEN, getRetriever } from "./corpus.ts";
import { ACCEPTED, MAX_TOTAL_CHARS, loadDocs, mergeDocs, readFiles, saveDocs, totalChars, uniqueName, type Doc } from "./my-docs.ts";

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
  const [source, setSource] = useState<"demo" | "mine">(() => (loadDocs().length ? "mine" : "demo"));
  const [myDocs, setMyDocs] = useState<Doc[]>(() => loadDocs());

  const myChunks = useMemo(() => myDocs.flatMap((d) => chunkMarkdown(d.source, d.text)), [myDocs]);
  const retriever = useMemo(
    () => (source === "demo" ? getRetriever() : Retriever.build(myChunks, new HashingEmbedder())),
    [source, myChunks],
  );
  const chunkCount = source === "demo" ? CHUNKS.length : myChunks.length;

  const switchSource = (s: "demo" | "mine") => {
    setSource(s);
    setAnswer({ status: "idle" });
    setQuery(s === "demo" ? EXAMPLES[0]! : "");
    setTab(s === "mine" && !myDocs.length ? "corpus" : "ask");
  };

  useEffect(() => {
    let live = true;
    if (!query.trim() || chunkCount === 0) {
      setHits([]);
      return;
    }
    const t = performance.now();
    void retriever
      .then((r) => r.search(query, 4, mode))
      .then((h) => {
        if (!live) return;
        setHits(h);
        setSearchMs(performance.now() - t);
      });
    return () => {
      live = false;
    };
  }, [query, mode, retriever, chunkCount]);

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
          Hybrid retrieval (BM25 + embeddings, fused with RRF) runs <strong>entirely in your browser</strong> — over a demo
          documentation set for a fictional notes app, “Nimbus”, or over <strong>your own Markdown and text files</strong>, which
          never leave this browser. Add a free OpenRouter key to get answers whose every claim points back to a source.
        </p>
        <div className="row">
          <span className="label">Documents</span>
          <div className="segmented" role="radiogroup" aria-label="Documents to search">
            <button role="radio" aria-checked={source === "demo"} className={source === "demo" ? "on" : ""} onClick={() => switchSource("demo")}>
              Demo docs (Nimbus)
            </button>
            <button role="radio" aria-checked={source === "mine"} className={source === "mine" ? "on" : ""} onClick={() => switchSource("mine")}>
              Your docs ({myDocs.length})
            </button>
          </div>
        </div>
        <nav className="tabs" role="tablist">
          {(source === "demo" ? (["ask", "evals", "corpus"] as const) : (["ask", "corpus"] as const)).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t === "ask"
                ? "Ask"
                : t === "evals"
                  ? "Retrieval evals"
                  : source === "demo"
                    ? `Corpus (${CHUNKS.length} chunks)`
                    : `Your docs (${myChunks.length} chunks)`}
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
              placeholder={source === "mine" ? "Ask something your documents answer…" : undefined}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setAnswer({ status: "idle" });
              }}
            />
            {source === "mine" && myDocs.length === 0 && (
              <p className="empty">
                No documents yet. <button className="link" onClick={() => setTab("corpus")}>Add Markdown or text files</button> — they stay in
                this browser.
              </p>
            )}
            <div className="chips">
              {(source === "demo" ? EXAMPLES : []).map((ex) => (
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

      {tab === "evals" && source === "demo" && <Evals />}
      {tab === "corpus" && source === "demo" && <Corpus />}
      {tab === "corpus" && source === "mine" && (
        <MyDocs
          docs={myDocs}
          chunks={(name) => myChunks.filter((c) => c.source === name).length}
          onChange={(docs) => {
            setMyDocs(docs);
            setAnswer({ status: "idle" });
            return saveDocs(docs);
          }}
          onAsk={() => setTab("ask")}
        />
      )}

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

function MyDocs({
  docs,
  chunks,
  onChange,
  onAsk,
}: {
  docs: Doc[];
  chunks: (name: string) => number;
  onChange: (docs: Doc[]) => boolean;
  onAsk: () => void;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [pasteName, setPasteName] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const add = (incoming: Doc[], rejected: string[] = []) => {
    const { docs: next, skipped } = mergeDocs(docs, incoming);
    const stored = onChange(next);
    const parts: string[] = [];
    const added = incoming.length - skipped.length;
    if (added) parts.push(`Added ${added} document${added === 1 ? "" : "s"}.`);
    if (rejected.length) parts.push(`Not a text format: ${rejected.join(", ")} (use ${ACCEPTED.join(", ")}).`);
    if (skipped.length) parts.push(`Skipped (empty or over the ${(MAX_TOTAL_CHARS / 1e6).toFixed(0)} MB limit): ${skipped.join(", ")}.`);
    if (!stored) parts.push("This browser would not store them, so they will be gone after a reload.");
    setNotice(parts.join(" "));
  };

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const { docs: read, rejected } = await readFiles(Array.from(files));
    add(read, rejected);
  };

  const used = totalChars(docs);

  return (
    <main className="card wide">
      <h2>Your documents</h2>
      <p className="muted">
        Markdown is split on headings, so citations point to a section; plain text is split by paragraphs. Everything is indexed and
        searched in this browser. Only the top passages for a question are sent to OpenRouter, and only when you ask for an answer.
      </p>
      <div
        className={`drop ${dragging ? "on" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void addFiles(e.dataTransfer.files);
        }}
      >
        <p>Drop .md or .txt files here</p>
        <button className="primary inline" onClick={() => fileInput.current?.click()}>
          Choose files
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept={ACCEPTED.join(",")}
          hidden
          aria-label="Choose documents"
          onChange={(e) => {
            void addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      <details className="paste">
        <summary>…or paste text</summary>
        <label className="label" htmlFor="paste-name">
          Name
        </label>
        <input id="paste-name" className="input" placeholder="team-handbook" value={pasteName} onChange={(e) => setPasteName(e.target.value)} />
        <label className="label" htmlFor="paste-text">
          Text (Markdown headings become citation titles)
        </label>
        <textarea id="paste-text" className="input area" rows={8} value={pasteText} onChange={(e) => setPasteText(e.target.value)} />
        <button
          className="primary inline"
          disabled={!pasteText.trim()}
          onClick={() => {
            add([{ source: uniqueName(pasteName || "pasted", docs), text: pasteText }]);
            setPasteText("");
            setPasteName("");
          }}
        >
          Add document
        </button>
      </details>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {docs.length > 0 && (
        <>
          <table className="table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Chunks</th>
                <th>Size</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.source}>
                  <td>{d.source}</td>
                  <td>{chunks(d.source)}</td>
                  <td>{(d.text.length / 1000).toFixed(1)}k chars</td>
                  <td>
                    <button className="link" aria-label={`Remove ${d.source}`} onClick={() => onChange(docs.filter((x) => x.source !== d.source))}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row">
            <button className="primary inline" onClick={onAsk}>
              Ask your documents →
            </button>
            <span className="muted small">
              {(used / 1000).toFixed(0)}k of {(MAX_TOTAL_CHARS / 1000).toFixed(0)}k characters ·{" "}
              <button
                className="link"
                onClick={() => {
                  if (confirm("Remove all your documents from this browser?")) onChange([]);
                }}
              >
                Remove all
              </button>
            </span>
          </div>
        </>
      )}
    </main>
  );
}
