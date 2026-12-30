/** How much disk space a new installation takes in each place of its data folder. */
import fs from "node:fs";
import path from "node:path";

export const DATA_FOLDER = "packages/docs/map/data-folder.json";

/** `map/data-folder.json`, written by `map:measure-data`. */
export interface DataSnapshot {
  /** `YYYY-MM-DD`, and the version that made the installation. */
  measured: string;
  version: string;
  /** By the path of a place, `projects/<project>/agents/<agent>/traces`. */
  bytes: Record<string, number>;
}

export const readDataSnapshot = (repo: string): DataSnapshot =>
  JSON.parse(fs.readFileSync(path.join(repo, DATA_FOLDER), "utf8")) as DataSnapshot;

const isName = (segment: string) => segment.startsWith("<");

/** The files below a folder, by the names on the way there. Links are not followed. */
function* filesIn(folder: string, above: string[] = []): Generator<string[]> {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const at = [...above, entry.name];
    if (entry.isDirectory()) yield* filesIn(path.join(folder, entry.name), at);
    else if (entry.isFile()) yield at;
  }
}

/** In bytes. Each file counts for the place that names the most of its path. */
export function measureDataFolder(root: string, places: readonly string[]): Record<string, number> {
  const known = places
    .map((place) => ({ place, segments: place.split("/") }))
    .sort(
      (a, b) =>
        b.segments.length - a.segments.length ||
        a.segments.filter(isName).length - b.segments.filter(isName).length,
    );
  const bytes: Record<string, number> = {};
  for (const at of filesIn(root)) {
    const found = known.find(({ segments }) =>
      segments.every((segment, i) => (isName(segment) ? at[i] !== undefined : segment === at[i])),
    );
    if (found)
      bytes[found.place] = (bytes[found.place] ?? 0) + fs.lstatSync(path.join(root, ...at)).size;
  }
  return bytes;
}
