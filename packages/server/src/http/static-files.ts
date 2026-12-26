/**
 * Serving the files a package ships for an iframe page: a server module's route hands a path
 * under its own `ui/` folder here (PRFC-0036: a plugin's page is an iframe of its own files,
 * served by its own route). One content-type table and one set of response headers, so every
 * framed document is served alike. A code plugin reaches both functions through
 * `@prismshadow/penguin-server/plugin`.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { Context } from "hono";
import { isHtmlFile, withPageAudio } from "@prismshadow/penguin-library-http/page-audio";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

// One containment rule for every folder a route serves from (library/http's contained-file.ts):
// a code plugin's page and a domain library's folder are held to the same check.
export { containedFile, isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";

/**
 * The file as a response: its content type by extension, revalidated on every load. A page comes
 * with the audio script first in its head, as a workbench's does, so the app can show its sound
 * and mute it (`@prismshadow/penguin-library-http/page-audio`).
 */
export async function uiFileResponse(c: Context, file: string): Promise<Response> {
  const body = await fs.readFile(file);
  const headers = {
    "content-type": CONTENT_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
    "cache-control": "no-cache",
  };
  if (!isHtmlFile(file)) return c.body(body, 200, headers);
  return c.body(withPageAudio(body.toString("utf8")), 200, headers);
}
