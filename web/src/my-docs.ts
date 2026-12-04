/** The visitor's own documents: read from files or pasted text, kept in this browser only. */
export interface Doc {
  source: string;
  text: string;
}

export const MY_DOCS_STORAGE = "grounded/my-docs/v1";
/** localStorage is ~5 MB per origin in most browsers; leave room for everything else. */
export const MAX_TOTAL_CHARS = 2_000_000;
export const ACCEPTED = [".md", ".markdown", ".mdx", ".txt", ".rst"];

export const isAccepted = (name: string) => ACCEPTED.some((ext) => name.toLowerCase().endsWith(ext));

export const totalChars = (docs: Doc[]) => docs.reduce((n, d) => n + d.text.length, 0);

/**
 * Adds documents, replacing any with the same name, and refuses the ones that would push
 * the total over the limit. Returns the new list and the names that were skipped.
 */
export function mergeDocs(current: Doc[], incoming: Doc[], max = MAX_TOTAL_CHARS): { docs: Doc[]; skipped: string[] } {
  const byName = new Map(current.map((d) => [d.source, d]));
  const skipped: string[] = [];
  for (const doc of incoming) {
    const text = doc.text.replace(/\r\n/g, "\n").trim();
    if (!text) {
      skipped.push(doc.source);
      continue;
    }
    const without = [...byName.values()].filter((d) => d.source !== doc.source);
    if (totalChars(without) + text.length > max) {
      skipped.push(doc.source);
      continue;
    }
    byName.set(doc.source, { source: doc.source, text });
  }
  return { docs: [...byName.values()].sort((a, b) => a.source.localeCompare(b.source)), skipped };
}

/** A unique, file-like name for pasted text ("pasted-note.md", "pasted-note-2.md", …). */
export function uniqueName(base: string, existing: Doc[]): string {
  const clean =
    base
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "pasted";
  const stem = clean.replace(/\.(md|markdown|mdx|txt|rst)$/, "");
  const taken = new Set(existing.map((d) => d.source));
  let name = `${stem}.md`;
  for (let i = 2; taken.has(name); i++) name = `${stem}-${i}.md`;
  return name;
}

export function loadDocs(storage: Pick<Storage, "getItem"> = localStorage): Doc[] {
  try {
    const raw = storage.getItem(MY_DOCS_STORAGE);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((d): d is Doc => typeof d?.source === "string" && typeof d?.text === "string");
  } catch {
    return [];
  }
}

/** Returns false when the browser refuses to store them (quota, private mode); the docs still work for this visit. */
export function saveDocs(docs: Doc[], storage: Pick<Storage, "setItem" | "removeItem"> = localStorage): boolean {
  try {
    if (docs.length) storage.setItem(MY_DOCS_STORAGE, JSON.stringify(docs));
    else storage.removeItem(MY_DOCS_STORAGE);
    return true;
  } catch {
    return false;
  }
}

export async function readFiles(files: Iterable<File>): Promise<{ docs: Doc[]; rejected: string[] }> {
  const docs: Doc[] = [];
  const rejected: string[] = [];
  for (const f of files) {
    if (!isAccepted(f.name)) rejected.push(f.name);
    else docs.push({ source: f.name, text: await f.text() });
  }
  return { docs, rejected };
}
