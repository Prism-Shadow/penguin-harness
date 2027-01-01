/**
 * The apps of the home page as sets of files for an Agent to build after, each served under
 * `/recreate/<id>/`: the app's own source, a README that says how it becomes an app, and the
 * checksums. The sources are read whenever they are, so they cannot fall behind the page. The
 * folder's own address shows the README to who opens it in a browser.
 *
 * The racing game is a part of its section (src/sections/harness-os) and has a README for itself.
 * A use case is a whole folder (src/cases/<id>); its README has what is its own, and the steps that
 * are the same for all of them come from src/cases/build.md.
 *
 * Imports get the `.js` that the app's compiler asks for; nothing else is changed.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { parse } from "yaml";
import { RECREATABLE, recreatePath } from "../src/components/recreate/address";
import type { RecreatableId } from "../src/components/recreate/address";

const at = (place: string) => fileURLToPath(new URL(place, import.meta.url));
const GAME = at("../src/sections/harness-os/");
const CASES = at("../src/cases/");
const LICENSE = at("../../../LICENSE");

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  webp: "image/webp",
  svg: "image/svg+xml",
  bin: "application/octet-stream",
};

const read = (file: string) =>
  /\.tsx?$/.test(file)
    ? readFileSync(file, "utf8").replace(/((?:from |import\()"\.[^"]*?)(?:\.js)?"/g, '$1.js"')
    : readFileSync(file);

/** All files of a folder and its folders, by their paths in it. */
const filesIn = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .map((name) => name.split(path.sep).join("/"))
    .sort();

function sourcesOf(id: RecreatableId): [string, string | Buffer][] {
  const folder = id === "night-racer" ? GAME : path.join(CASES, id);
  const wanted = id === "night-racer" ? /^(?:game\/|stills\/|race\.)/ : /^(?!README\.md$)/;
  return filesIn(folder)
    .filter((name) => wanted.test(name))
    .map((name) => [name, read(path.join(folder, name))]);
}

/** One command for each folder and kind of file. */
function commands(names: string[]): string {
  const groups = new Map<string, string[]>();
  for (const name of names) {
    const { dir, name: stem, ext } = path.posix.parse(name);
    const group = `${dir && `${dir}/`}|${ext}`;
    groups.set(group, [...(groups.get(group) ?? []), stem]);
  }
  return [...groups]
    .map(([group, stems]) => {
      const [dir, ext] = group.split("|");
      return stems.length > 1
        ? `curl -fsS --create-dirs "$BASE/${dir}{${stems.join(",")}}${ext}" -o "${dir}#1${ext}"`
        : `curl -fsS --create-dirs "$BASE/${dir}${stems[0]}${ext}" -o "${dir}${stems[0]}${ext}"`;
    })
    .join("\n");
}

/** What a case's README says of itself before its text. */
interface Own {
  category: string;
  /** When nothing moves by itself. */
  still: string;
  /** Further rows of the table of props. */
  props?: string;
  /** What is to be seen when it works. */
  look: string[];
}

function readmeOf(id: RecreatableId, names: string[]): string {
  if (id === "night-racer") return readFileSync(path.join(GAME, "recreate/README.md"), "utf8");
  const [, head, text] = /^---\n(.*?)\n---\n(.*)$/s.exec(
    readFileSync(path.join(CASES, id, "README.md"), "utf8"),
  )!;
  const own = parse(head!) as Own;
  const { app, en, zh } = RECREATABLE[id];
  const facts: Record<string, string> = {
    ...{ id, app, en, zh, category: own.category, still: own.still, props: own.props ?? "" },
    workbench: app.replaceAll("-", "_"),
    look: own.look.map((line) => `   - ${line}`).join("\n"),
    download: commands([...names, "SHA256SUMS"]),
  };
  const build = readFileSync(path.join(CASES, "build.md"), "utf8").trimEnd();
  const filled = text!
    .replace("{{build}}", () => build)
    .replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
      if (facts[name] === undefined) throw new Error(`${id}: no {{${name}}}`);
      return facts[name];
    });
  return `# ${en}: build this app in your PenguinHarness

This page is written for an Agent whose user pressed "Recreate this app" (一键复刻) on the PenguinHarness home page. Build the whole app on the user's App Center. Reply in the user's language.

The files beside this page are the source of the app that runs on the home page, written out each time the site is built. They are under the Apache License 2.0 (\`LICENSE\`).

${filled}`;
}

const escaped = (text: string) =>
  text.replace(/[&<>]/g, (sign) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[sign]!);

const page = (title: string, readme: string, files: string[], folder: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}: build this app in your PenguinHarness</title>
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

/** Every file of an app, by its path below `/recreate/<id>/` of a site at `base`. */
export function recreateFiles(id: RecreatableId, base = "/"): Map<string, string | Buffer> {
  const files = new Map<string, string | Buffer>([
    ["LICENSE", readFileSync(LICENSE)],
    ...sourcesOf(id),
  ]);
  const readme = readmeOf(id, [...files.keys()]);
  const sums = [...files].map(
    ([name, content]) => `${createHash("sha256").update(content).digest("hex")}  ${name}\n`,
  );
  files.set("SHA256SUMS", sums.join(""));
  files.set("README.md", readme);
  files.set(
    "index.html",
    page(RECREATABLE[id].en, readme, [...files.keys()], base + recreatePath(id)),
  );
  return files;
}

const IDS = Object.keys(RECREATABLE) as RecreatableId[];

export function recreate(): Plugin {
  let base = "/";
  return {
    name: "penguin:recreate",
    configResolved(config) {
      base = config.base;
    },
    generateBundle() {
      for (const id of IDS)
        for (const [name, source] of recreateFiles(id, base))
          this.emitFile({ type: "asset", fileName: recreatePath(id) + name, source });
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const { pathname } = new URL(request.url ?? "/", "http://localhost");
        const asked = /\/recreate\/([^/]+)(\/?)(.*)$/.exec(pathname);
        const id = IDS.find((one) => one === asked?.[1]);
        if (!asked || !id) return next();
        if (!asked[2]) {
          response.writeHead(302, { Location: `${pathname}/` }).end();
          return;
        }
        const name = asked[3] || "index.html";
        const content = recreateFiles(id, base).get(name);
        if (content === undefined) return next();
        const type = TYPES[path.extname(name).slice(1)] ?? "text/plain; charset=utf-8";
        response.setHeader("Content-Type", type);
        response.end(content);
      });
    },
  };
}
