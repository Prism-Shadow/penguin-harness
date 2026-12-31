/**
 * Writes the manifest of the home page's films from the files in `.home-films/`:
 *
 *   node scripts/home-films/pin.mjs <commit of penguin-harness-community that has them>
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sha256 } from "./fetch.mjs";

const landing = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const dir = path.join(landing, ".home-films");
const commit = process.argv[2];
if (!commit) throw new Error("name the commit of penguin-harness-community that has the films");
const films = Object.fromEntries(
  readdirSync(dir)
    .filter((name) => name.endsWith(".mp4") || name.endsWith(".webp"))
    .sort()
    .map((name) => [name, sha256(readFileSync(path.join(dir, name)))]),
);
writeFileSync(
  path.join(landing, "src/lib/home-films.json"),
  `${JSON.stringify({ commit, films }, null, 2)}\n`,
);
console.log(`${Object.keys(films).length} files pinned at ${commit}`);
