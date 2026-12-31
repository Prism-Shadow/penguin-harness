/**
 * Renews committed.json, the figures a build without the network shows. A source that does not
 * answer keeps its old value. The plugin count needs penguin-core built; without it, it is kept.
 *
 *   node packages/landing/scripts/figures/refresh.mjs
 */
import { writeFileSync } from "node:fs";
import { COMMITTED, readFigures } from "./figures.mjs";

async function countPlugins() {
  try {
    const [{ listPlugins }, { fetchPublished, readPublished }] = await Promise.all([
      import("../hub/hub.mjs"),
      import("../hub/published.mjs"),
    ]);
    await fetchPublished({ refresh: true });
    const published = readPublished();
    if (published.index.length > 0) return listPlugins({ published }).length;
  } catch (error) {
    console.warn(`[penguin:figures] could not count the plugins: ${error}`);
  }
  return COMMITTED.plugins;
}

const figures = {
  asOf: new Date().toISOString().slice(0, 10),
  ...(await readFigures()),
  plugins: await countPlugins(),
};
writeFileSync(
  new URL("./committed.json", import.meta.url),
  `${JSON.stringify(figures, null, 2)}\n`,
);
console.log(figures);
