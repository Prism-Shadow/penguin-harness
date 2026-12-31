/**
 * The Vite plugin behind the Harness Map (`/map/`). It has the map read from the repository
 * (packages/docs/map/src/build.ts, in a process of its own) and serves what the
 * page needs of it (packages/docs/map/src/world.ts) as modules:
 *
 * - `virtual:harness-map` — what the canvas is drawn from;
 * - `virtual:harness-map/parts` — what the parts below it are drawn from, a chunk of its own;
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
import { mapMarkdown } from "../../docs/map/src/markdown";
import type { Atlas, AtlasWorld, NodeSummary } from "../../docs/map/src/types";
import { worldOf } from "../../docs/map/src/world";

const MAIN = "virtual:harness-map";
const PARTS = `${MAIN}/parts`;
const DOCS = join(dirname(fileURLToPath(import.meta.url)), "../../docs");
const CONTENT = join(DOCS, "map/content");

const TEXTS = { "harness-map.md": "en", "harness-map.zh.md": "zh" } as const;

interface HarnessMap {
  atlas: Atlas;
  world: AtlasWorld;
}

/** The groups and their modules, and the repositories. */
const isOnCanvas = ({ id, kind }: NodeSummary) =>
  id.startsWith("capabilities/") || kind === "repository";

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
      resolve({ atlas, world: worldOf(atlas) });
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
      return id === MAIN || id === PARTS ? `\0${id}` : null;
    },
    async load(id) {
      if (!id.startsWith(`\0${MAIN}`)) return null;
      const { world } = await read();
      const { nodes, legends, reach, shipped, repositories } = world;
      const { checklist, downloads, measurement } = world;
      const relations = repositories?.relations ?? [];
      return id === `\0${PARTS}`
        ? `export default ${json({ checklist, downloads, measurement, scenarios: nodes.filter(({ kind }) => kind === "scenario") })};`
        : `export default ${json({ nodes: nodes.filter(isOnCanvas), legends, reach, shipped, relations })};`;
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
