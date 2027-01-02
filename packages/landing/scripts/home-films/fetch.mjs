/**
 * Fetches the home page's films for a build. They live in the community repository; the manifest
 * (src/lib/home-films.json) pins the commit and the sha256 of each, and what arrives is kept only
 * if it is that file. A film that cannot be had is reported and left out: the page shows its still.
 *
 * A film already in the folder is not fetched again, also when it differs from the pinned one: it
 * is a new take somebody is looking at, which the report says.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { homeFilmUrl } from "../../src/lib/community-assets.ts";

const AT_ONCE = 8;
const TIMEOUT_MS = 30_000;

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function download(url, fetcher) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Resolves to what to tell the reader of the build log; it never rejects because of a film. */
export async function fetchHomeFilms({ manifest, dir, fetcher = fetch }) {
  mkdirSync(dir, { recursive: true });
  const report = { fetched: [], own: [], missing: [] };
  const queue = Object.entries(manifest.films);
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [name, pinned] = next;
      const file = path.join(dir, name);
      if (existsSync(file)) {
        if (sha256(readFileSync(file)) !== pinned) report.own.push(name);
        continue;
      }
      try {
        const bytes = await download(homeFilmUrl(manifest.commit, name), fetcher);
        if (sha256(bytes) !== pinned) throw new Error("not the pinned file (sha256 differs)");
        writeFileSync(file, bytes);
        report.fetched.push(name);
      } catch (error) {
        report.missing.push({ name, reason: error instanceof Error ? error.message : `${error}` });
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return report;
}
