import { promisify } from "node:util";
import zlib from "node:zlib";

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
const cache = new Map<string, Buffer>();
const pending = new Map<string, Promise<Buffer>>();
const MAX_BYTES = 16 * 1024 * 1024;
let cachedBytes = 0;
let queuedBytes = 0;
let tail = Promise.resolve();

/** One cold asset at a time leaves workers for startup reads. Hits never wait in line. */
export function compressedBody(
  content: Buffer,
  encoding: "br" | "gzip",
  digest: string,
  identityAllowed: boolean,
): Promise<Buffer> | null {
  const key = `${encoding} ${digest}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const active = pending.get(key);
  if (active) return active;
  // Shed optional work first. Clients that refuse identity must still receive their
  // negotiated encoding, even when the optional queue is full.
  if (
    identityAllowed &&
    (pending.size >= 32 || (pending.size > 0 && queuedBytes + content.length > MAX_BYTES))
  ) {
    return null;
  }
  queuedBytes += content.length;

  const task = tail.then(async () => {
    try {
      const bytes =
        encoding === "br"
          ? await brotli(content, {
              params: {
                [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
                [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
                [zlib.constants.BROTLI_PARAM_SIZE_HINT]: content.byteLength,
              },
            })
          : await gzip(content, { level: 6 });
      if (bytes.length <= MAX_BYTES) {
        for (const [oldest, body] of cache) {
          if (cache.size < 128 && cachedBytes + bytes.length <= MAX_BYTES) break;
          cache.delete(oldest);
          cachedBytes -= body.length;
        }
        cache.set(key, bytes);
        cachedBytes += bytes.length;
      }
      return bytes;
    } finally {
      queuedBytes -= content.length;
      pending.delete(key);
    }
  });
  pending.set(key, task);
  // A failed encoding must neither poison its key nor block the next request.
  tail = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}
