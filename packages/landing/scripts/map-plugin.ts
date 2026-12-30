/**
 * The Vite plugin behind the Harness Map (`/map/`). It has the map read from the repository
 * (packages/docs/map/src/build.ts, in a process of its own) and serves it as modules, cut the way
 * the page loads it (packages/docs/map/src/chunks.ts):
 *
 * - `virtual:harness-map` — what the architecture is drawn from, plus `loadIndex()` and
 *   `loadRegion(id)`;
 * - `virtual:harness-map/parts` — what the parts below it are drawn from;
 * - `virtual:harness-map/index` and `virtual:harness-map/<region>` — each a chunk of its own;
 * - `/harness-map.md` and `/harness-map.zh.md` — all of it as one text, for an Agent to read.
 *
 * A build stops at a reference into the code that no longer holds. The dev server shows the rest
 * and reloads the page when a content file changes.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { splitAtlas } from "../../docs/map/src/chunks";
import type { AtlasChunks } from "../../docs/map/src/chunks";
import { mapMarkdown } from "../../docs/map/src/markdown";
import type { Atlas, NodeSummary } from "../../docs/map/src/types";

const MAIN = "virtual:harness-map";
const DOCS = join(dirname(fileURLToPath(import.meta.url)), "../../docs");
const CONTENT = join(DOCS, "map/content");

const TEXTS = { "harness-map.md": "en", "harness-map.zh.md": "zh" } as const;

interface HarnessMap extends AtlasChunks {
  atlas: Atlas;
}

/** The groups and their modules, and the principles. */
const isInArchitecture = ({ id, kind }: NodeSummary) =>
  id.startsWith("capabilities/") || kind === "principle";

const json = (value: unknown) => JSON.stringify(value);

/** Rebuilds `map/dist/atlas.json` when something it is read from has changed. */
function readMap(strict: boolean): Promise<HarnessMap> {
  const tsx = createRequire(join(DOCS, "package.json")).resolve("tsx/cli");
  const args = [tsx, join(DOCS, "map/src/build.ts"), ...(strict ? ["--strict"] : [])];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: DOCS, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code !== 0) return reject(new Error(`[harness-map] the map could not be read (${code})`));
      const { atlas } = JSON.parse(readFileSync(join(DOCS, "map/dist/atlas.json"), "utf8"));
      resolve({ ...splitAtlas(atlas), atlas });
    });
  });
}

export function harnessMap(): Plugin {
  let strict = false;
  let chunks: Promise<HarnessMap> | undefined;
  const read = () => (chunks ??= readMap(strict));
  return {
    name: "penguin:harness-map",
    configResolved(config) {
      strict = config.command === "build";
    },
    buildStart() {
      // Started early and awaited where it is used. A failure is reported there.
      read().catch(() => undefined);
    },
    resolveId(id) {
      return id === MAIN || id.startsWith(`${MAIN}/`) ? `\0${id}` : null;
    },
    async load(id) {
      if (!id.startsWith(`\0${MAIN}`)) return null;
      const { world, index, regions } = await read();
      const name = id.slice(MAIN.length + 2);
      const { repositories, checklist, measurement, ...first } = world;
      if (name === "parts")
        return `export default ${json({ repositories, checklist, measurement, nodes: world.nodes })};`;
      if (name === "") {
        const loaders = Object.keys(regions).map(
          (region) => `${json(region)}: () => import(${json(`${MAIN}/${region}`)})`,
        );
        return [
          `export const world = ${json({ ...first, nodes: first.nodes.filter(isInArchitecture) })};`,
          `const regions = {${loaders.join(",")}};`,
          `export const loadIndex = () => import(${json(`${MAIN}/index`)}).then((m) => m.default);`,
          `export const loadRegion = (id) => regions[id]().then((m) => m.default);`,
        ].join("\n");
      }
      const chunk = name === "index" ? index : regions[name as keyof typeof regions];
      if (chunk === undefined) throw new Error(`[harness-map] no ${name}`);
      return `export default ${json(chunk)};`;
    },
    async generateBundle() {
      const { atlas } = await read();
      for (const [fileName, locale] of Object.entries(TEXTS))
        this.emitFile({ type: "asset", fileName, source: mapMarkdown(atlas, locale) });
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = request.url?.split("?")[0]!.split("/").at(-1);
        const text = Object.entries(TEXTS).find(([name]) => name === file);
        if (!text) return next();
        read().then(({ atlas }) => {
          response.setHeader("Content-Type", "text/markdown; charset=utf-8");
          response.end(mapMarkdown(atlas, text[1]));
        }, next);
      });
      server.watcher.add(CONTENT);
      server.watcher.on("all", (_event, file) => {
        if (!file.startsWith(CONTENT)) return;
        chunks = undefined;
        for (const module of server.moduleGraph.idToModuleMap.values())
          if (module.id?.startsWith(`\0${MAIN}`)) server.moduleGraph.invalidateModule(module);
        server.ws.send({ type: "full-reload" });
      });
    },
  };
}
