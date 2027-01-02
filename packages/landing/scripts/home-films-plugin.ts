/**
 * Has the home page's films in `.home-films/` before a build reads them (home-films/fetch.mjs).
 * The dev server fetches nothing: it plays what is there and shows the stills otherwise.
 */
import path from "node:path";
import type { Plugin } from "vite";
import manifest from "../src/lib/home-films.json";
import { fetchHomeFilms } from "./home-films/fetch.mjs";

export function homeFilms(): Plugin {
  let dir = "";
  let build = false;
  return {
    name: "penguin:home-films",
    configResolved(config) {
      build = config.command === "build";
      dir = path.join(config.root, ".home-films");
    },
    async buildStart() {
      if (!build) return;
      const { own, missing } = await fetchHomeFilms({ manifest, dir });
      for (const name of own) this.warn(`${name}: a local copy, not the pinned film`);
      for (const { name, reason } of missing)
        this.warn(`${name}: left out, the page shows its still (${reason})`);
    },
  };
}
