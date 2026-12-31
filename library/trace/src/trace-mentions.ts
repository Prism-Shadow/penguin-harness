/**
 * Whether a Trace file has `text` in it. The file is read as a stream and never parsed, so a search
 * over many Traces costs their bytes once and holds a chunk at a time; the caller indexes the one
 * that has it. A file last written before `since` (epoch ms) is not opened, and one that cannot be
 * read has nothing. `observeRead` hears each file opened, and its size.
 */
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";

export async function traceMentions(
  file: string,
  text: string,
  since: number,
  observeRead?: (file: string, bytes: number) => void,
): Promise<boolean> {
  const wanted = Buffer.from(text, "utf8");
  try {
    const { mtimeMs, size } = await fs.stat(file);
    if (mtimeMs < since) return false;
    observeRead?.(file, size);
    // The end of the chunk before, where the text may have begun.
    let tail: Buffer = Buffer.alloc(0);
    for await (const chunk of createReadStream(file) as AsyncIterable<Buffer>) {
      const joined = Buffer.concat([tail, chunk]);
      if (joined.includes(wanted)) return true;
      tail = joined.subarray(Math.max(0, joined.length - wanted.length + 1));
    }
  } catch {
    // Gone or unreadable.
  }
  return false;
}
