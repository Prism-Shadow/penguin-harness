/**
 * Serving the files a package ships for an iframe page: a server module's route hands a path
 * under its own `ui/` folder here (PRFC-0036: a plugin's page is an iframe of its own files,
 * served by its own route). One content-type table and one set of response headers, so every
 * framed document is served alike. A code plugin reaches both functions through
 * `@prismshadow/penguin-server/plugin`.
 */
import fs from "node:fs/promises";
import { serveFile } from "@prismshadow/penguin-library-http/static-files";
import type { Context } from "hono";
import { isHtmlFile, withPageAudio } from "@prismshadow/penguin-library-http/page-audio";
export { containedFile, isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";

/**
 * The file as a response: its content type by extension, revalidated on every load. A page comes
 * with the audio script first in its head, as a workbench's does, so the app can show its sound
 * and mute it (`@prismshadow/penguin-library-http/page-audio`).
 */
export async function uiFileResponse(c: Context, file: string): Promise<Response> {
  const headers = { "Cache-Control": "no-cache" };
  if (!isHtmlFile(file)) return serveFile(c, file, { headers });
  const bytes = Buffer.from(withPageAudio(await fs.readFile(file, "utf8")));
  return serveFile(c, { bytes, name: file }, { headers });
}
