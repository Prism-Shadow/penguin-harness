/**
 * The racing game of the Harness OS section as a set of files for an Agent to build after,
 * served under `/recreate/night-racer/`: the section's own source, a README that says how it
 * becomes an app, and the checksums. The section is read whenever they are, so they cannot fall
 * behind it. The folder's own address shows the README to who opens it in a browser.
 *
 * Imports get the `.js` that the app's compiler asks for; nothing else is changed.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { RECREATE_PATH } from "../src/sections/harness-os/recreate/address";

const SECTION = fileURLToPath(new URL("../src/sections/harness-os/", import.meta.url));
const LICENSE = fileURLToPath(new URL("../../../LICENSE", import.meta.url));

const code = (file: string) =>
  readFileSync(file, "utf8").replace(/((?:from |import\()"\.[^"]*?)(?:\.js)?"/g, '$1.js"');

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  webp: "image/webp",
};

const escaped = (text: string) =>
  text.replace(/[&<>]/g, (sign) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[sign]!);

const page = (readme: string, files: string[], folder: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Night racer: build this app in your PenguinHarness</title>
    <style>
      :root { color-scheme: light dark; }
      body { max-width: 52rem; margin: 2rem auto; padding: 0 1.25rem; font: 1rem/1.6 system-ui, sans-serif; }
      pre { font: 0.875rem/1.6 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
    </style>
  </head>
  <body>
    <p>Files: ${files.map((file) => `<a href="${folder}${file}">${file}</a>`).join(", ")}</p>
    <pre>${escaped(readme)}</pre>
  </body>
</html>
`;

/** Every file that is served, by its path below `/recreate/night-racer/` of a site at `base`. */
export function recreateFiles(base = "/"): Map<string, string | Buffer> {
  const files = new Map<string, string | Buffer>([["LICENSE", readFileSync(LICENSE)]]);
  for (const file of readdirSync(path.join(SECTION, "game")).sort())
    files.set(`game/${file}`, code(path.join(SECTION, "game", file)));
  files.set("race.css", readFileSync(path.join(SECTION, "race.css")));
  files.set("race.tsx", code(path.join(SECTION, "race.tsx")));
  for (const file of readdirSync(path.join(SECTION, "stills")).sort())
    files.set(`stills/${file}`, readFileSync(path.join(SECTION, "stills", file)));

  const sums = [...files].map(
    ([name, content]) => `${createHash("sha256").update(content).digest("hex")}  ${name}\n`,
  );
  files.set("SHA256SUMS", sums.join(""));
  const readme = readFileSync(path.join(SECTION, "recreate/README.md"), "utf8");
  files.set("README.md", readme);
  files.set("index.html", page(readme, [...files.keys()], base + RECREATE_PATH));
  return files;
}

export function recreate(): Plugin {
  let base = "/";
  return {
    name: "penguin:recreate",
    configResolved(config) {
      base = config.base;
    },
    generateBundle() {
      for (const [name, source] of recreateFiles(base))
        this.emitFile({ type: "asset", fileName: RECREATE_PATH + name, source });
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const { pathname } = new URL(request.url ?? "/", "http://localhost");
        const folder = `/${RECREATE_PATH}`;
        const at = pathname.indexOf(folder);
        if (at < 0) {
          if (!`${pathname}/`.endsWith(folder)) return next();
          response.writeHead(302, { Location: `${pathname}/` }).end();
          return;
        }
        const name = pathname.slice(at + folder.length) || "index.html";
        const content = recreateFiles(base).get(name);
        if (content === undefined) return next();
        const type = TYPES[path.extname(name).slice(1)] ?? "text/plain; charset=utf-8";
        response.setHeader("Content-Type", type);
        response.end(content);
      });
    },
  };
}
