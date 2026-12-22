/**
 * The Vite plugin behind the Harness Map (`/map/`). It serves the atlas as modules, cut the way
 * the page loads it (packages/docs/map/src/chunks.ts):
 *
 * - `virtual:harness-map` — the world level, plus `loadIndex()` and `loadRegion(id)`;
 * - `virtual:harness-map/index` and `virtual:harness-map/<region>` — each a chunk of its own.
 */
import type { Plugin } from "vite";
import { splitAtlas } from "../../docs/map/src/chunks";
import type { AtlasChunks } from "../../docs/map/src/chunks";
import { fixtureAtlas } from "../../docs/map/src/fixture";

const MAIN = "virtual:harness-map";

const json = (value: unknown) => JSON.stringify(value);

export function harnessMap(): Plugin {
  let chunks: AtlasChunks | undefined;
  const read = () => (chunks ??= splitAtlas(fixtureAtlas));
  return {
    name: "penguin:harness-map",
    resolveId(id) {
      return id === MAIN || id.startsWith(`${MAIN}/`) ? `\0${id}` : null;
    },
    load(id) {
      if (!id.startsWith(`\0${MAIN}`)) return null;
      const { world, index, regions } = read();
      const name = id.slice(MAIN.length + 2);
      if (name === "") {
        const loaders = Object.keys(regions).map(
          (region) => `${json(region)}: () => import(${json(`${MAIN}/${region}`)})`,
        );
        return [
          `export const world = ${json(world)};`,
          `const regions = {${loaders.join(",")}};`,
          `export const loadIndex = () => import(${json(`${MAIN}/index`)}).then((m) => m.default);`,
          `export const loadRegion = (id) => regions[id]().then((m) => m.default);`,
        ].join("\n");
      }
      const chunk = name === "index" ? index : regions[name as keyof typeof regions];
      if (chunk === undefined) throw new Error(`[harness-map] no ${name}`);
      return `export default ${json(chunk)};`;
    },
  };
}
