import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { chunkMarkdown, type Chunk } from "./chunk.js";

/** Reads and chunks every Markdown/text file under `root` (Node only; the web demo bundles its docs). */
export async function loadCorpus(root: string): Promise<Chunk[]> {
  const files: string[] = [];
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (/\.(md|markdown|txt)$/i.test(entry.name)) files.push(path);
    }
  };
  await walk(root);
  files.sort();
  const chunks: Chunk[] = [];
  for (const file of files) chunks.push(...chunkMarkdown(relative(root, file), await readFile(file, "utf8")));
  return chunks;
}
