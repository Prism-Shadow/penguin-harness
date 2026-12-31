/**
 * The Vite plugin behind the home page's figures (`virtual:penguin-figures`). A build counts them
 * afresh (scripts/figures/figures.mjs); the site is rebuilt every day, so they are at most a day
 * old. The dev server, and a build with PENGUIN_FIGURES_OFFLINE=1, ask nobody and show the
 * committed values. The plugins are those the Plugins page lists, so the two never disagree.
 */
import type { Plugin } from "vite";
import { COMMITTED, readFigures } from "./figures/figures.mjs";
import type { NetworkFigures } from "./figures/figures.mjs";
import { listPlugins } from "./hub/hub.mjs";
import { readPublished } from "./hub/published.mjs";

const ID = "virtual:penguin-figures";

export function figures(): Plugin {
  let network: NetworkFigures = COMMITTED;
  let build = false;
  return {
    name: "penguin:figures",
    configResolved(config) {
      build = config.command === "build";
    },
    async buildStart() {
      if (build && process.env.PENGUIN_FIGURES_OFFLINE !== "1") network = await readFigures();
    },
    resolveId(id) {
      return id === ID ? `\0${ID}` : null;
    },
    // Read after every buildStart, so the plugin index is the copy this build has just fetched.
    load(id) {
      if (id !== `\0${ID}`) return null;
      const published = build ? readPublished() : { index: [] };
      const plugins =
        published.index.length > 0 ? listPlugins({ published }).length : COMMITTED.plugins;
      const downloads = network.releaseDownloads + network.npmDownloads;
      return `export const figures = ${JSON.stringify({ downloads, plugins, stars: network.stars })};`;
    },
  };
}
