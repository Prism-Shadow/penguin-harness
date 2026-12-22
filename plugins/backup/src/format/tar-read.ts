/**
 * Reading a backup file: gunzip (`DecompressionStream`, which checks gzip's CRC-32 and length at
 * the end of the stream) and a tar reader over web streams, so the page reads a picked `File` and
 * the CLI a file on disk the same way. Regular files are yielded; folders, links and other kinds
 * are passed over. A PAX record's `path` and `size` apply to the entry after it.
 *
 * Every failure of the bytes is a `BackupFormatError`: `not_a_backup` before a first valid header
 * (not gzip, or not a tar), `damaged` after one (a truncated stream, a changed byte, a header
 * whose checksum does not add up). After the tar's end the rest of the stream is read, so a CRC
 * or length mismatch in gzip's trailer is caught too.
 */
import { BackupFormatError } from "./format.js";

const BLOCK = 512;

/** One regular file of the archive. Read its body before asking for the next entry, or it is skipped. */
export interface TarEntry {
  name: string;
  size: number;
  bytes(): Promise<Uint8Array>;
  text(): Promise<string>;
}

class ByteReader {
  private chunks: Uint8Array[] = [];
  private buffered = 0;
  /** Whether a first header was read: a failure after it is damage, before it not a backup. */
  started = false;

  constructor(private readonly reader: ReadableStreamDefaultReader<Uint8Array>) {}

  private fail(err: unknown): never {
    if (err instanceof BackupFormatError) throw err;
    const detail = err instanceof Error ? err.message : String(err);
    throw this.started
      ? new BackupFormatError("damaged", `The file is damaged or incomplete (${detail}).`)
      : new BackupFormatError("not_a_backup", `The file is not a backup (${detail}).`);
  }

  private async fill(n: number): Promise<boolean> {
    while (this.buffered < n) {
      let next: Awaited<ReturnType<ReadableStreamDefaultReader<Uint8Array>["read"]>>;
      try {
        next = await this.reader.read();
      } catch (err) {
        this.fail(err);
      }
      if (next.done) return false;
      if (next.value.length > 0) {
        this.chunks.push(next.value);
        this.buffered += next.value.length;
      }
    }
    return true;
  }

  /** Exactly `n` bytes, or a `damaged` refusal when the stream ends first. */
  async take(n: number): Promise<Uint8Array> {
    if (!(await this.fill(n))) this.fail(new Error("unexpected end of the file"));
    const first = this.chunks[0]!;
    let out: Uint8Array;
    if (first.length >= n) {
      out = first.subarray(0, n);
      if (first.length === n) this.chunks.shift();
      else this.chunks[0] = first.subarray(n);
    } else {
      out = new Uint8Array(n);
      let at = 0;
      while (at < n) {
        const chunk = this.chunks[0]!;
        const part = Math.min(chunk.length, n - at);
        out.set(chunk.subarray(0, part), at);
        at += part;
        if (part === chunk.length) this.chunks.shift();
        else this.chunks[0] = chunk.subarray(part);
      }
    }
    this.buffered -= n;
    return out;
  }

  /** Passes over exactly `n` bytes without keeping them. */
  async skip(n: number): Promise<void> {
    let left = n;
    while (left > 0) {
      if (this.chunks.length === 0 && !(await this.fill(1))) {
        this.fail(new Error("unexpected end of the file"));
      }
      const chunk = this.chunks[0]!;
      const part = Math.min(chunk.length, left);
      if (part === chunk.length) this.chunks.shift();
      else this.chunks[0] = chunk.subarray(part);
      this.buffered -= part;
      left -= part;
    }
  }

  /** Reads the stream to its end, so gzip's trailer is checked. */
  async drain(): Promise<void> {
    this.chunks = [];
    this.buffered = 0;
    for (;;) {
      try {
        if ((await this.reader.read()).done) return;
      } catch (err) {
        this.fail(err);
      }
    }
  }

  cancel(): void {
    void this.reader.cancel().catch(() => undefined);
  }
}

const decoder = new TextDecoder();

function cString(block: Uint8Array, at: number, width: number): string {
  const field = block.subarray(at, at + width);
  const end = field.indexOf(0);
  return decoder.decode(end === -1 ? field : field.subarray(0, end));
}

function octalField(block: Uint8Array, at: number, width: number): number {
  const text = cString(block, at, width).trim();
  return text === "" ? 0 : parseInt(text, 8);
}

function checksumOk(block: Uint8Array): boolean {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : block[i]!;
  return sum === octalField(block, 148, 8);
}

/** The `path` and `size` of a PAX extended header's records. */
function paxFields(body: Uint8Array): { path?: string; size?: number } {
  const out: { path?: string; size?: number } = {};
  for (const line of decoder.decode(body).split("\n")) {
    const m = /^\d+ ([^=]+)=(.*)$/.exec(line);
    if (m?.[1] === "path") out.path = m[2]!;
    if (m?.[1] === "size" && /^\d+$/.test(m[2]!)) out.size = Number(m[2]);
  }
  return out;
}

const padded = (size: number) => Math.ceil(size / BLOCK) * BLOCK;

/** The regular files of the gzip'd tar `file`, in order. */
export async function* readTarGz(file: ReadableStream<Uint8Array>): AsyncGenerator<TarEntry> {
  let gunzipped: ReadableStream<Uint8Array>;
  try {
    // The DOM and Node typings disagree on the stream's buffer type; the bytes are the same.
    const gunzip = new DecompressionStream("gzip") as unknown as TransformStream<
      Uint8Array,
      Uint8Array
    >;
    gunzipped = file.pipeThrough(gunzip);
  } catch (err) {
    throw new BackupFormatError("not_a_backup", `The file cannot be read (${String(err)}).`);
  }
  const r = new ByteReader(gunzipped.getReader());
  let ended = false;
  try {
    let pax: { path?: string; size?: number } = {};
    for (;;) {
      const block = await r.take(BLOCK);
      if (block.every((b) => b === 0)) {
        await r.drain();
        ended = true;
        return;
      }
      if (!checksumOk(block)) {
        throw new BackupFormatError(
          r.started ? "damaged" : "not_a_backup",
          r.started
            ? "The file is damaged: an entry's header does not add up."
            : "The file is not a backup.",
        );
      }
      r.started = true;
      const type = String.fromCharCode(block[156]!);
      const prefix = cString(block, 345, 155);
      const name = pax.path ?? (prefix !== "" ? `${prefix}/` : "") + cString(block, 0, 100);
      const size = pax.size ?? octalField(block, 124, 12);
      pax = {};
      if (type === "x") {
        pax = paxFields((await r.take(padded(size))).subarray(0, size));
        continue;
      }
      if (type !== "0" && type !== "\0") {
        await r.skip(padded(size));
        continue;
      }
      const body: { read: Promise<Uint8Array> | null } = { read: null };
      const bytes = () => {
        body.read ??= r.take(padded(size)).then((b) => b.subarray(0, size));
        return body.read;
      };
      yield { name, size, bytes, text: async () => decoder.decode(await bytes()) };
      if (body.read === null) await r.skip(padded(size));
      else await body.read;
    }
  } finally {
    if (!ended) r.cancel();
  }
}
