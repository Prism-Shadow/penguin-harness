/**
 * Orthogonal L1a HTTP file-response primitives (`library/http`):
 *
 * - `mimeTypeFor`: IANA MIME lookup (`hono/utils/mime` + source/text overrides);
 * - `diskFileEtag` / `bufferEtag`: RFC 9110 weak ETag validators backed by `etag`;
 * - `resolveSingleByteRange`: RFC 9110 single byte-range resolver backed by `@remix-run/headers/range`;
 * - `serveFile`: single-handle disk and in-memory HTTP file responder backed by
 *   `@remix-run/response/file` (`ETag`, `Last-Modified`, `If-None-Match`, `If-Modified-Since`,
 *   `If-Range`, `Range`, `206`, `416`, `304`, `HEAD`).
 */
import { constants as fsConstants, type Stats } from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { etag } from "etag";
import type { Context } from "hono";
import { COMPRESSIBLE_CONTENT_TYPE_REGEX } from "hono/compress";
import { getMimeType } from "hono/utils/mime";
import { IfNoneMatch } from "@remix-run/headers/if-none-match";
import { Range } from "@remix-run/headers/range";
import { createFileResponse } from "@remix-run/response/file";

type FileLike = Parameters<typeof createFileResponse>[0];

const DISK_OPEN_FLAGS =
  process.platform === "win32" ? "r" : fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0);
const STREAM_CHUNK_BYTES = 64 * 1024;
const COMPRESS_THRESHOLD_BYTES = 1024;
const NO_TRANSFORM_RE = /(?:^|,)\s*no-transform\s*(?:,|$)/i;
const BODY_ONLY_HEADERS = new Set([
  "content-type",
  "content-length",
  "content-disposition",
  "content-encoding",
  "transfer-encoding",
]);
const ERROR_SKIP_HEADERS = new Set([...BODY_ONLY_HEADERS, "cache-control", "expires", "vary"]);

const MIME_OVERRIDES: Readonly<Record<string, string>> = {
  ".svg": "image/svg+xml",
  ".ts": "text/plain; charset=utf-8",
  ".tsx": "text/plain; charset=utf-8",
  ".py": "text/plain; charset=utf-8",
  ".sh": "text/plain; charset=utf-8",
  ".yaml": "text/plain; charset=utf-8",
  ".yml": "text/plain; charset=utf-8",
  ".toml": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".wav": "audio/wav",
};

export function mimeTypeFor(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_OVERRIDES[ext] ?? getMimeType(filePath) ?? "application/octet-stream";
}

/**
 * Weak size+mtime validator matching `@remix-run/response/file`'s weak ETag format
 * (`W/"<size>-<mtimeMs>"`), shared by disk responses and workspace write preconditions.
 */
export function diskFileEtag(stat: { size: number; mtimeMs: number }): string {
  return `W/"${stat.size}-${Math.round(stat.mtimeMs)}"`;
}

const memEtags = new WeakMap<Buffer, string>();

/** Weak content ETag for an in-memory buffer backed by `etag`, cached per `Buffer` instance. */
export function bufferEtag(content: Buffer): string {
  let tag = memEtags.get(content);
  if (tag === undefined) {
    tag = etag(content, { weak: true });
    memEtags.set(content, tag);
  }
  return tag;
}

/** Result of resolving a single `bytes=` Range header against a known byte length. */
export type RangeAnswer =
  { kind: "whole" } | { kind: "partial"; start: number; end: number } | { kind: "unsatisfiable" };

/**
 * Resolves a single `bytes=` range via `@remix-run/headers/range`: malformed ranges, unknown
 * units, and multi-range sets fall back to `{ kind: "whole" }` (200); an unsatisfiable single
 * range returns `{ kind: "unsatisfiable" }` (416).
 */
export function resolveSingleByteRange(header: string | undefined, size: number): RangeAnswer {
  if (header === undefined) return { kind: "whole" };
  const parsed = Range.from(header);
  if (parsed.unit.toLowerCase() !== "bytes" || parsed.ranges.length !== 1) {
    return { kind: "whole" };
  }
  const normalized = parsed.normalize(size);
  if (normalized.length !== 1) return { kind: "unsatisfiable" };
  return { kind: "partial", start: normalized[0]!.start, end: normalized[0]!.end };
}

export type FileTarget =
  | string
  | {
      bytes: Buffer;
      /** File name or relative path used to infer Content-Type. */
      name: string;
    };

export interface ServeFileOptions {
  /** Enable `ETag` + `If-None-Match` / `If-Modified-Since` -> `304 Not Modified` (default false). */
  revalidate?: boolean;
  /** Additional response headers (`Cache-Control`, `Content-Disposition`, `CSP`, `Content-Type`, etc.). */
  headers?: Record<string, string>;
  /** Custom 404 handler when a disk target is missing or not a regular file (defaults to `c.notFound()`). */
  onNotFound?: () => Response | Promise<Response>;
}

function headerValue(headers: Record<string, string>, lowerName: string): string | undefined {
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lowerName) return v;
  }
  return undefined;
}

function mergeExtraHeaders(
  out: Headers,
  extra: Record<string, string>,
  mode: "body" | "not-modified" | "error",
): void {
  const skip =
    mode === "body" ? null : mode === "not-modified" ? BODY_ONLY_HEADERS : ERROR_SKIP_HEADERS;
  for (const [k, v] of Object.entries(extra)) {
    if (skip?.has(k.toLowerCase())) continue;
    out.set(k, v);
  }
}

/**
 * Omits `Content-Length` on `HEAD 200` when the equivalent `GET` would be compressed by
 * `hono/compress` (whose `ctx.res.body` guard skips bodyless `HEAD` responses).
 */
function alignHeadLength(c: Context, out: Headers, noTransform: boolean): void {
  if (c.req.method !== "HEAD" || noTransform) return;
  const acceptEncoding = c.req.header("accept-encoding");
  if (!acceptEncoding || !/\b(?:gzip|deflate)\b|\*/i.test(acceptEncoding)) return;
  const contentType = out.get("Content-Type") ?? "";
  const contentLength = Number(out.get("Content-Length") ?? "0");
  if (
    contentLength >= COMPRESS_THRESHOLD_BYTES &&
    COMPRESSIBLE_CONTENT_TYPE_REGEX.test(contentType)
  ) {
    out.delete("Content-Length");
  }
}

function openHandleFile(
  fh: fsp.FileHandle,
  stat: Stats,
  name: string,
  contentType: string,
): { file: FileLike; consumed: () => boolean; closeOnce: () => Promise<void> } {
  let closed = false;
  let streamStarted = false;
  const closeOnce = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await fh.close().catch(() => undefined);
  };
  const makeStream = (start: number, endInclusive: number): ReadableStream<Uint8Array> => {
    streamStarted = true;
    let position = start;
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        const remaining = endInclusive - position + 1;
        if (remaining <= 0) {
          await closeOnce();
          controller.close();
          return;
        }
        const size = Math.min(STREAM_CHUNK_BYTES, remaining);
        const chunk = new Uint8Array(size);
        try {
          const { bytesRead } = await fh.read(chunk, 0, size, position);
          if (bytesRead === 0) throw new Error("File truncated while reading.");
          position += bytesRead;
          controller.enqueue(chunk.subarray(0, bytesRead));
        } catch (err) {
          await closeOnce();
          controller.error(err);
        }
      },
      async cancel() {
        await closeOnce();
      },
    });
  };
  const file: FileLike = {
    name,
    size: stat.size,
    type: contentType,
    lastModified: Math.round(stat.mtimeMs),
    stream: () => makeStream(0, stat.size - 1),
    arrayBuffer: async () => {
      streamStarted = true;
      try {
        const buf = await fh.readFile();
        return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      } finally {
        await closeOnce();
      }
    },
    slice: (start = 0, end = stat.size) => ({
      stream: () => makeStream(start, end - 1),
    }),
  };
  return { file, consumed: () => streamStarted, closeOnce };
}

/**
 * Serves one authorized file (disk path or in-memory `Buffer`) via `@remix-run/response/file`.
 * Disk targets open the regular file once so metadata, validators, and streamed bytes come from
 * the same file handle without TOCTOU races.
 */
export async function serveFile(
  c: Context,
  target: FileTarget,
  opts: ServeFileOptions = {},
): Promise<Response> {
  const extra = opts.headers ?? {};
  const cacheControl = headerValue(extra, "cache-control");
  const noTransform = cacheControl !== undefined && NO_TRANSFORM_RE.test(cacheControl);

  if (typeof target !== "string") {
    const contentType = mimeTypeFor(target.name);
    const weakTag = bufferEtag(target.bytes);
    if (
      opts.revalidate &&
      IfNoneMatch.from(c.req.header("if-none-match") ?? null).matches(weakTag)
    ) {
      const out = new Headers({ ETag: weakTag });
      mergeExtraHeaders(out, extra, "not-modified");
      return new Response(null, { status: 304, headers: out });
    }
    const file = new File([new Uint8Array(target.bytes)], path.basename(target.name), {
      type: contentType,
    });
    const res = await createFileResponse(file, c.req.raw, {
      etag: false,
      lastModified: false,
      acceptRanges: false,
      cacheControl,
    });
    const out = new Headers(res.headers);
    if (res.status === 200) {
      out.set("ETag", weakTag);
      out.set("Content-Type", contentType);
      mergeExtraHeaders(out, extra, "body");
      alignHeadLength(c, out, noTransform);
    } else if (res.status === 304) {
      out.set("ETag", weakTag);
      mergeExtraHeaders(out, extra, "not-modified");
    } else {
      out.set("Cache-Control", "no-store");
      mergeExtraHeaders(out, extra, "error");
    }
    return new Response(res.body, { status: res.status, headers: out });
  }

  let fh: fsp.FileHandle;
  let stat: Stats;
  try {
    fh = await fsp.open(target, DISK_OPEN_FLAGS);
    try {
      stat = await fh.stat();
    } catch (err) {
      await fh.close().catch(() => undefined);
      throw err;
    }
  } catch {
    return opts.onNotFound ? await opts.onNotFound() : await c.notFound();
  }
  if (!stat.isFile()) {
    await fh.close().catch(() => undefined);
    return opts.onNotFound ? await opts.onNotFound() : await c.notFound();
  }

  const contentType = mimeTypeFor(target);
  const { file, consumed, closeOnce } = openHandleFile(
    fh,
    stat,
    path.basename(target),
    contentType,
  );
  let res: Response;
  try {
    res = await createFileResponse(file, c.req.raw, {
      etag: opts.revalidate ? "weak" : false,
      lastModified: Boolean(opts.revalidate),
      acceptRanges: true,
      cacheControl,
    });
  } catch (err) {
    await closeOnce();
    throw err;
  }
  if (!consumed()) await closeOnce();

  try {
    const out = new Headers(res.headers);
    if (res.status === 200 || res.status === 206) {
      out.set("Content-Type", contentType);
      mergeExtraHeaders(out, extra, "body");
      if (res.status === 200) alignHeadLength(c, out, noTransform);
    } else if (res.status === 304) {
      mergeExtraHeaders(out, extra, "not-modified");
    } else {
      out.set("Cache-Control", "no-store");
      if (res.status === 416) out.set("Accept-Ranges", "bytes");
      mergeExtraHeaders(out, extra, "error");
    }
    return new Response(res.body, { status: res.status, headers: out });
  } catch (err) {
    await res.body?.cancel().catch(() => undefined);
    await closeOnce();
    throw err;
  }
}
