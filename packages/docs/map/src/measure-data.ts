/**
 * Counts the files of a data folder for the map's tree of data and writes `map/data-files.json`:
 * `pnpm --filter @prismshadow/penguin-docs map:measure-data <data folder>`. The folder is that of
 * an installation of this version that was started and has held one conversation, nothing more.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadContent } from "./atlas";
import { countDataFiles, DATA_FILES } from "./extract/data-files";
import type { DataSnapshot } from "./extract/data-files";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const [root] = process.argv.slice(2);
if (!root || !fs.existsSync(path.join(root, "projects")))
  throw new Error("Give the data folder of an installation: the one with `projects/` in it.");

const { nodes } = await loadContent(path.join(REPO, "packages/docs/map/content"));
const places = nodes.flatMap(({ source }) =>
  source?.startsWith("file:") ? [source.slice("file:".length)] : [],
);
const counts = countDataFiles(root, places);
const { version } = JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8")) as {
  version: string;
};
const snapshot: DataSnapshot = {
  measured: new Date().toISOString().slice(0, 10),
  version,
  files: Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1))),
};
fs.writeFileSync(path.join(REPO, DATA_FILES), `${JSON.stringify(snapshot, null, 2)}\n`);
for (const [place, files] of Object.entries(snapshot.files)) console.log(`${files}\t${place}`);
