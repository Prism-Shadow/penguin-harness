/**
 * The Vite plugin that serves what a reader's Agent needs to make a Harness Map of its own project,
 * under `/map-kit/`: `map-kit.mjs`, one script (map-kit/build.ts), and `guide.md` and `guide.zh.md`.
 * The dev server builds the script when it is asked for, and again after a change.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const LANDING = join(dirname(fileURLToPath(import.meta.url)), "..");
const KIT = join(LANDING, "map-kit");
const FOLDER = "map-kit";
const SCRIPT = "map-kit.mjs";
const GUIDES = ["guide.md", "guide.zh.md"];

export function mapKit(): Plugin {
  let script: Promise<string> | undefined;
  // Loaded here, so that the other commands of this site do not wait for it.
  const read = () => (script ??= import("../map-kit/build").then(({ buildKit }) => buildKit()));
  const guide = (name: string) => readFileSync(join(KIT, name), "utf8");
  return {
    name: "penguin:map-kit",
    async generateBundle() {
      const emit = (name: string, source: string) =>
        this.emitFile({ type: "asset", fileName: `${FOLDER}/${name}`, source });
      for (const name of GUIDES) emit(name, guide(name));
      emit(SCRIPT, await read());
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const [folder, name] = (request.url ?? "").split("?")[0]!.split("/").slice(-2);
        if (folder !== FOLDER || (name !== SCRIPT && !GUIDES.includes(name!))) return next();
        const isScript = name === SCRIPT;
        Promise.resolve(isScript ? read() : guide(name!)).then((source) => {
          response.setHeader(
            "Content-Type",
            `text/${isScript ? "javascript" : "markdown"}; charset=utf-8`,
          );
          response.end(source);
        }, next);
      });
      server.watcher.on("all", (_event, file) => {
        if (file.startsWith(KIT) || file.startsWith(join(LANDING, "src"))) script = undefined;
      });
    },
  };
}
