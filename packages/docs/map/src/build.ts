/**
 * Writes the map as JSON for the site's build: `tsx map/src/build.ts [--strict]`, to
 * `map/dist/atlas.json`. A run is skipped while nothing it reads has changed. Its own process, so
 * the site's bundler loads neither the TypeScript compiler nor the content files.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildAtlas, loadContent, readCommit } from "./atlas";
import type { AtlasResult } from "./atlas";
import { gapsOf } from "./checklist";
import { downloadGaps } from "./downloads";
import { trackedFiles } from "./extract/tracked";

const MAP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = process.env.PENGUIN_REFS_REPO || path.resolve(MAP_ROOT, "../../..");
const OUT = path.join(MAP_ROOT, "dist/atlas.json");

/** What `atlas.json` holds. */
export type AtlasFile = Pick<AtlasResult, "atlas" | "owners"> & { key: string };

/** Changes whenever a file the map is read from does: its path, size or time of change. */
function inputsKey(repo: string): string {
  const hash = createHash("sha256").update(readCommit(repo).commit);
  // Some files are only counted, so a name is all that matters of them.
  hash.update(trackedFiles(repo).join("\0"));
  const inputs = [
    "package.json",
    ...fs.globSync(
      [
        "{library,packages,plugins}/*/package.json",
        "{library,packages,plugins}/*/src/**/*.{ts,tsx,mjs}",
        "packages/docs/{map,references}/**/*.{ts,json}",
        "packages/docs/content/*.md",
        "{.agents,plugins/*}/skills/**/*",
        "*.md",
        "{library,packages,plugins}/*/*.md",
        ".github/workflows/*.yml",
        "scripts/**/*.{mjs,sh,ts}",
      ],
      { cwd: repo, exclude: (name) => ["node_modules", "dist"].includes(path.basename(name)) },
    ),
  ].sort();
  for (const file of inputs) {
    const stat = fs.statSync(path.join(repo, file), { throwIfNoEntry: false });
    if (stat?.isFile()) hash.update(`${file}\0${stat.size}\0${stat.mtimeMs}\n`);
  }
  return hash.digest("hex");
}

const started = Date.now();
const key = inputsKey(REPO);
if (fs.existsSync(OUT) && (JSON.parse(fs.readFileSync(OUT, "utf8")) as AtlasFile).key === key) {
  console.log(`[harness-map] unchanged (${Date.now() - started} ms)`);
} else {
  const content = await loadContent(path.join(MAP_ROOT, "content"));
  const { atlas, owners, errors, omissions } = buildAtlas(REPO, content);
  for (const line of [...gapsOf(atlas.checklist), ...downloadGaps(atlas.downloads)])
    console.log(`[harness-map] ${line}`);
  for (const line of omissions) console.warn(`[harness-map] ${line}`);
  for (const line of errors) console.error(`[harness-map] error: ${line}`);
  if (errors.length > 0 && process.argv.includes("--strict")) process.exit(1);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ key, atlas, owners } satisfies AtlasFile));
  console.log(
    `[harness-map] ${atlas.nodes.length} places, ${atlas.edges.length} edges, ${atlas.dependencies ?? 0} outside dependencies (${Date.now() - started} ms)`,
  );
}
