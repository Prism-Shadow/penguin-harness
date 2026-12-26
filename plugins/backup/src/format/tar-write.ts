/**
 * Writing a backup: a POSIX tar (ustar, with a PAX record for a name longer than its 100 bytes, one
 * not in ASCII, or a size past 8 GiB) through one gzip stream into a `Writable`, entry by entry, so
 * no file is held whole in memory. Any tar reader opens it: the restore's (./tar-read.ts), and the
 * file managers of Windows 11, macOS and Linux.
 */
import { createReadStream } from "node:fs";
import { once } from "node:events";
import type { Writable } from "node:stream";
import { finished } from "node:stream/promises";
import zlib from "node:zlib";

const BLOCK = 512;
const MAX_OCTAL_SIZE = 0o77777777777;

function octal(value: number, width: number): string {
  return value.toString(8).padStart(width - 1, "0") + "\0";
}

/** One PAX record: `<length> <key>=<value>\n`, the length counting itself. */
function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let len = Buffer.byteLength(body) + 1;
  while (String(len).length + Buffer.byteLength(body) !== len) len += 1;
  return `${len}${body}`;
}

function header(name: string, size: number, mtime: Date, type: "0" | "x"): Buffer {
  const buf = Buffer.alloc(BLOCK);
  buf.write(name.slice(0, 100), 0, 100, "utf8");
  buf.write(octal(0o644, 8), 100, "ascii");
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
  private readonly done: Promise<void>;

  constructor(private readonly out: Writable) {
    this.gzip.pipe(out);
    this.done = finished(out);
    // Surfaced by the next write, or by close().
    this.done.catch(() => {});
  }

  private async push(chunk: Buffer): Promise<void> {
    if (chunk.length === 0) return;
    if (!this.gzip.write(chunk)) await once(this.gzip, "drain");
  }

  private async begin(name: string, size: number, mtime: Date): Promise<void> {
    if (needsPax(name, size)) {
      let records = paxRecord("path", name);
      if (size > MAX_OCTAL_SIZE) records += paxRecord("size", String(size));
      const body = Buffer.from(records, "utf8");
      await this.push(header(`PaxHeader/${name.slice(-80)}`, body.length, mtime, "x"));
      await this.push(body);
      await this.push(pad(body.length));
      name = name.slice(-100);
    }
    await this.push(header(name, size, mtime, "0"));
  }

  /** Adds `bytes` as the file entry `name`. */
  async addBuffer(name: string, bytes: Uint8Array, mtime = new Date()): Promise<void> {
    await this.begin(name, bytes.length, mtime);
    await this.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    await this.push(pad(bytes.length));
  }

  /** Adds `value` as the JSON entry `name`. */
  async addJson(name: string, value: unknown): Promise<void> {
    await this.addBuffer(name, Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8"));
  }

  /**
   * Adds the file at `file` as the entry `name`, `size` bytes of it: what it held when it was
   * listed. A file that grew since (a Trace still being written) is cut there; one that shrank is
   * filled out with zeros, so the entry is always as long as its header says.
   */
  async addFile(name: string, file: string, size: number, mtime: Date): Promise<void> {
    await this.begin(name, size, mtime);
    let written = 0;
    if (size > 0) {
      const stream = createReadStream(file, { start: 0, end: size - 1, highWaterMark: 1 << 20 });
      try {
        for await (const chunk of stream) {
          await this.push(chunk as Buffer);
          written += (chunk as Buffer).length;
        }
      } finally {
        stream.destroy();
      }
    }
    if (written < size) await this.push(Buffer.alloc(size - written));
    await this.push(pad(size));
  }

  /** Ends the archive (two empty blocks) and the stream. */
  async close(): Promise<void> {
    await this.push(Buffer.alloc(BLOCK * 2));
    this.gzip.end();
    await this.done;
  }

  /** Stops writing: the reader sees a stream that ends in an error, never a complete file. */
  abort(err: Error): void {
    this.gzip.destroy(err);
    this.out.destroy(err);
  }
}
