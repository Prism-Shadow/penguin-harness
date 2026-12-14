/**
 * Writing the backup file: a POSIX tar (ustar, with a PAX record for a name longer than its 100
 * bytes, one not in ASCII, or a size past 8 GiB) through one gzip stream, entry by entry, so no
 * file is held in memory and a backup has no size limit. Every file entry's SHA-256 is kept for
 * `checksums.json`. Any tar reader opens it — the restore's (`tar`'s), and the file managers of
 * Windows 11, macOS and Linux.
 */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import { once } from "node:events";
import { finished } from "node:stream/promises";
import zlib from "node:zlib";

const BLOCK = 512;
const MAX_OCTAL_SIZE = 0o77777777777;

function octal(value: number, width: number): string {
  return value.toString(8).padStart(width - 1, "0") + "\0";
}

function writeString(buf: Buffer, offset: number, width: number, value: string): void {
  buf.write(value.slice(0, width), offset, width, "utf8");
}

/** One PAX record: `<length> <key>=<value>\n`, the length counting itself. */
function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let len = Buffer.byteLength(body) + 1;
  while (String(len).length + Buffer.byteLength(body) !== len) len += 1;
  return `${len}${body}`;
}

function header(
  name: string,
  size: number,
  mode: number,
  mtime: Date,
  type: "0" | "5" | "x",
): Buffer {
  const buf = Buffer.alloc(BLOCK);
  writeString(buf, 0, 100, name);
  buf.write(octal(mode & 0o7777, 8), 100, "ascii");
  buf.write(octal(0, 8), 108, "ascii");
  buf.write(octal(0, 8), 116, "ascii");
  buf.write(octal(Math.min(size, MAX_OCTAL_SIZE), 12), 124, "ascii");
  buf.write(octal(Math.max(0, Math.floor(mtime.getTime() / 1000)), 12), 136, "ascii");
  buf.fill(" ", 148, 156);
  buf.write(type, 156, "ascii");
  buf.write("ustar\0", 257, "ascii");
  buf.write("00", 263, "ascii");
  let sum = 0;
  for (const byte of buf) sum += byte;
  buf.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "ascii");
  return buf;
}

function pad(size: number): Buffer {
  const rest = size % BLOCK;
  return Buffer.alloc(rest === 0 ? 0 : BLOCK - rest);
}

function needsPax(name: string, size: number): boolean {
  return Buffer.byteLength(name) > 100 || /[^\x20-\x7e]/.test(name) || size > MAX_OCTAL_SIZE;
}

export class TarGzWriter {
  private readonly gzip = zlib.createGzip({ level: 6 });
  private readonly out: WriteStream;
  private readonly done: Promise<void>;
  /** Each file entry's SHA-256, by entry name. */
  readonly checksums: Record<string, string> = {};
  /** Bytes of file bodies written so far (before compression). */
  bytesWritten = 0;

  constructor(file: string) {
    this.out = createWriteStream(file, { mode: 0o600 });
    this.gzip.pipe(this.out);
    this.done = finished(this.out);
    // Surfaced by the next write, or by close().
    this.done.catch(() => {});
  }

  /** The compressed bytes written to the file so far. */
  get fileBytes(): number {
    return this.out.bytesWritten;
  }

  private async push(chunk: Buffer): Promise<void> {
    if (chunk.length === 0) return;
    if (!this.gzip.write(chunk)) await once(this.gzip, "drain");
  }

  private async begin(name: string, size: number, mode: number, mtime: Date, type: "0" | "5") {
    if (needsPax(name, size)) {
      let records = paxRecord("path", name);
      if (size > MAX_OCTAL_SIZE) records += paxRecord("size", String(size));
      const body = Buffer.from(records, "utf8");
      await this.push(header(`PaxHeader/${name.slice(-80)}`, body.length, 0o644, mtime, "x"));
      await this.push(body);
      await this.push(pad(body.length));
      name = name.slice(-100);
    }
    await this.push(header(name, size, mode, mtime, type));
  }

  async addDir(name: string, mode = 0o755, mtime = new Date()): Promise<void> {
    await this.begin(`${name.replace(/\/+$/, "")}/`, 0, mode, mtime, "5");
  }

  /** Adds `bytes` as the file entry `name`. */
  async addBuffer(name: string, bytes: Buffer, mode = 0o644, mtime = new Date()): Promise<void> {
    await this.begin(name, bytes.length, mode, mtime, "0");
    await this.push(bytes);
    await this.push(pad(bytes.length));
    this.checksums[name] = createHash("sha256").update(bytes).digest("hex");
    this.bytesWritten += bytes.length;
  }

  /**
   * Adds the file at `file` as the entry `name`, `size` bytes of it: what it held when it was
   * listed. A file that grew since (a Trace still being written) is cut there; one that shrank is
   * filled out with zeros, so the entry is always as long as its header says.
   */
  async addFile(
    name: string,
    file: string,
    size: number,
    mode: number,
    mtime: Date,
    onBytes?: (n: number) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.begin(name, size, mode, mtime, "0");
    const hash = createHash("sha256");
    let written = 0;
    if (size > 0) {
      const stream = createReadStream(file, { start: 0, end: size - 1, highWaterMark: 1 << 20 });
      try {
        for await (const chunk of stream) {
          signal?.throwIfAborted();
          const buf = chunk as Buffer;
          hash.update(buf);
          await this.push(buf);
          written += buf.length;
          onBytes?.(buf.length);
        }
      } finally {
        stream.destroy();
      }
    }
    if (written < size) {
      const zeros = Buffer.alloc(size - written);
      hash.update(zeros);
      await this.push(zeros);
    }
    await this.push(pad(size));
    this.checksums[name] = hash.digest("hex");
    this.bytesWritten += size;
  }

  /** Ends the archive (two empty blocks) and the file. */
  async close(): Promise<void> {
    await this.push(Buffer.alloc(BLOCK * 2));
    this.gzip.end();
    await this.done;
  }

  /** Stops writing; the caller removes the file. */
  async abort(): Promise<void> {
    this.gzip.destroy();
    this.out.destroy();
    await this.done.catch(() => {});
  }
}
