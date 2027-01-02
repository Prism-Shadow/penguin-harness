/**
 * Orthogonal L1a HTTP file-response primitives (`library/http`):
 *
 * - `mimeTypeFor`: IANA MIME lookup (`hono/utils/mime` + source/text overrides);
 * - `diskFileEtag` / `bufferEtag`: HTTP ETag validators;
 * - `serveFile`: thin HTTP file responder over `@hono/node-server/serve-static` (disk) and
 *   in-memory `Buffer`s, with optional `ETag`/`304` revalidation.
 */
import { createHash } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import type { Context } from "hono";
import { getMimeType } from "hono/utils/mime";
import { serveStatic } from "@hono/node-server/serve-static";
import { ifNoneMatchHits } from "./json-validators.js";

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

/** Weak size+mtime validator shared by disk static hosting and workspace write preconditions. */
export function diskFileEtag(stat: { size: number; mtimeMs: number }): string {
  return `W/"${stat.size}-${Math.round(stat.mtimeMs)}"`;
}

const memEtags = new WeakMap<Buffer, string>();

/** Content SHA-256 ETag for an in-memory buffer, cached per `Buffer` instance. */
export function bufferEtag(content: Buffer): string {
  let tag = memEtags.get(content);
  if (tag === undefined) {
    tag = `"${createHash("sha256").update(content).digest("base64url").slice(0, 16)}"`;
    memEtags.set(content, tag);
  }
  return tag;
}

export type FileTarget =
  | string
  | {
      bytes: Buffer;
      /** File name or relative path used to infer Content-Type. */
      name: string;
    };

export interface ServeFileOptions {
  /** Enable `ETag` + `If-None-Match` -> `304 Not Modified` revalidation (default false). */
  revalidate?: boolean;
  /** Explicit ETag validator (otherwise derived from `stat` for disk or SHA-256 for bytes). */
  etag?: string;
  /** Additional response headers (`Cache-Control`, `Content-Disposition`, `CSP`, `Content-Type`, etc.). */
  headers?: Record<string, string>;
}

const noopNext = async () => undefined;

/**
 * Serves one authorized file (disk path or in-memory `Buffer`):
 * disk targets delegate streaming and `Range`/`206`/`416`/`HEAD` to
 * `@hono/node-server/serve-static`; in-memory targets answer `200`/`HEAD`; both support `304`.
 */
export async function serveFile(
  c: Context,
  target: FileTarget,
  opts: ServeFileOptions = {},
): Promise<Response> {
  const extra = opts.headers ?? {};

  if (typeof target !== "string") {
    const etag = opts.etag ?? bufferEtag(target.bytes);
    const out = new Headers({
      "Content-Type": mimeTypeFor(target.name),
      "Content-Length": String(target.bytes.byteLength),
      ETag: etag,
    });
    for (const [k, v] of Object.entries(extra)) out.set(k, v);
    if (opts.revalidate && ifNoneMatchHits(c.req.header("if-none-match"), etag)) {
      out.delete("Content-Type");
      out.delete("Content-Length");
      return new Response(null, { status: 304, headers: out });
    }
    const body = c.req.method === "HEAD" ? null : new Uint8Array(target.bytes);
    return new Response(body, { status: 200, headers: out });
  }

  let etag = opts.etag;
  if (opts.revalidate) {
    if (etag === undefined) {
      let stat;
      try {
        stat = await fsp.stat(target);
      } catch {
        return await c.notFound();
      }
      etag = diskFileEtag(stat);
    }
    if (ifNoneMatchHits(c.req.header("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers: { ETag: etag, ...extra } });
    }
  }

  const res = (await serveStatic({ root: "", path: target })(c, noopNext)) ?? (await c.notFound());
  if (res.status !== 200 && res.status !== 206) return res;
  const out = new Headers(res.headers);
  out.set("Accept-Ranges", "bytes");
  out.set("Content-Type", mimeTypeFor(target));
  if (etag !== undefined) out.set("ETag", etag);
  for (const [k, v] of Object.entries(extra)) out.set(k, v);
  return new Response(res.body, { status: res.status, headers: out });
}
