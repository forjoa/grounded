export interface Chunk {
  id: string;
  /** Source file, relative to the corpus root. */
  source: string;
  /** Heading path, e.g. "Billing › Refunds". */
  title: string;
  text: string;
}

export interface ChunkOptions {
  /** Soft maximum characters per chunk. */
  maxChars?: number;
}

/**
 * Markdown-aware chunker: splits on headings first so a chunk never mixes two sections,
 * then packs paragraphs up to `maxChars`. Each chunk carries its heading path, which
 * both improves retrieval and gives citations a readable title.
 */
export function chunkMarkdown(source: string, markdown: string, opts: ChunkOptions = {}): Chunk[] {
  const maxChars = opts.maxChars ?? 900;
  const chunks: Chunk[] = [];
  const headings: string[] = [];
  let paragraphs: string[] = [];

  const flushSection = () => {
    const title = headings.filter(Boolean).join(" › ") || source;
    let current = "";
    const push = () => {
      if (current.trim()) chunks.push({ id: `${source}#${chunks.length}`, source, title, text: current.trim() });
      current = "";
    };
    for (const p of paragraphs) {
      if (current && current.length + p.length + 2 > maxChars) push();
      if (p.length > maxChars) {
        // Very long paragraph: split on sentence boundaries.
        for (const sentence of p.match(/[^.!?]+[.!?]*\s*/g) ?? [p]) {
          if (current && current.length + sentence.length > maxChars) push();
          current += sentence;
        }
      } else {
        current += (current ? "\n\n" : "") + p;
      }
    }
    push();
    paragraphs = [];
  };

  let inFence = false;
  let buffer: string[] = [];
  const endParagraph = () => {
    const p = buffer.join("\n").trim();
    if (p) paragraphs.push(p);
    buffer = [];
  };

  for (const line of markdown.split(/\r?\n/)) {
    if (/^```/.test(line)) inFence = !inFence;
    const heading = !inFence && /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      endParagraph();
      flushSection();
      const level = heading[1]!.length;
      headings.length = level - 1;
      headings[level - 1] = heading[2]!.trim();
      continue;
    }
    if (!inFence && !line.trim()) endParagraph();
    else buffer.push(line);
  }
  endParagraph();
  flushSection();
  return chunks;
}
