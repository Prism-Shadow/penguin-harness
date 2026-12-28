/**
 * The compositions of the penguin-plugin Skill as a page of an app shows them: checked and emitted
 * by the server's own compiler against the kit of this commit, and served with the stylesheets and
 * the import map a page gets. `show.tsx` draws one of them, by the address, or all without a name.
 *
 *   ?name=<composition>&state=<state>&lang=zh&dark
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import fs from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import {
  compileWorkbenchUi,
  PAGE_CLASSES_FILE,
  PAGE_LINKS_FILE,
  type PageLinks,
} from "../../../../library/workbench/src/compile-ui.js";
import { withUiRuntime } from "../../../../library/workbench/src/page-html.js";
import { partSpecifiers } from "../../../../library/workbench/src/page-imports.js";
import type { WorkbenchFolder } from "../../../../library/workbench/src/store.js";
import { requireUiRuntime } from "../../../../library/workbench/src/ui-runtime.js";
import { wholeRuntimeAssets } from "../../../../packages/ui/src/vite-plugin.js";

const repo = path.join(import.meta.dirname, "../../../..");
export const COMPOSITIONS = path.join(
  import.meta.dirname,
  "../../skills/penguin-plugin/compositions",
);
/** The compositions by name: `<name>.tsx` of the folder. */
export const names = readdirSync(COMPOSITIONS)
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => file.slice(0, -4))
  .sort();
/** The finished pages to look at, by name: `<name>/app.tsx` of the folder. */
export const EXAMPLES = path.join(COMPOSITIONS, "../examples");
export const examples = readdirSync(EXAMPLES, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const typescript = createRequire(path.join(repo, "library/workbench/package.json"))(
  "typescript",
) as typeof import("typescript");

/** A half of the page runtime, built if there is none or its sources are newer. */
function built(pkg: "kit" | "ui", script: string): string {
  const root = path.join(repo, "packages", pkg);
  const made = path.join(root, "dist/workbench/manifest.json");
  const sources = readdirSync(path.join(root, "src"), { recursive: true, encoding: "utf8" });
  const newest = Math.max(...sources.map((rel) => statSync(path.join(root, "src", rel)).mtimeMs));
  if (!existsSync(made) || statSync(made).mtimeMs < newest) {
    const { status, stderr } = spawnSync(process.execPath, [path.join(root, "scripts", script)], {
      cwd: root,
      encoding: "utf8",
    });
    if (status !== 0) throw new Error(`packages/${pkg}/scripts/${script}: ${stderr}`);
  }
  return path.dirname(made);
}

/** Compiles the compositions into `root` as the pages of one app; throws what the server would say. */
export async function compile(root: string) {
  const web = path.join(root, "web");
  const parts = [built("ui", "build-dist.mjs"), built("kit", "build-workbench.mjs")] as const;
  for (const { fileName, source } of wholeRuntimeAssets(...parts)) {
    await fs.mkdir(path.dirname(path.join(web, fileName)), { recursive: true });
    await fs.writeFile(path.join(web, fileName), source);
  }
  const source = new Map([
    ["package.json", Buffer.from('{ "type": "module" }')],
    ["ui/app.tsx", readFileSync(path.join(import.meta.dirname, "show.tsx"))],
    ...names.map((name) => {
      const file = `${name}.tsx`;
      return [`ui/${file}`, readFileSync(path.join(COMPOSITIONS, file))] as const;
    }),
    ...examples.map(
      (name) =>
        [`ui/example-${name}.tsx`, readFileSync(path.join(EXAMPLES, name, "app.tsx"))] as const,
    ),
  ]);
  const folder = {
    id: "show",
    dir: path.join(root, "show"),
    revision: "1",
    files: [...source.keys()].sort(),
  } as WorkbenchFolder;
  const runtime = requireUiRuntime({ kind: "dir", dir: web });
  return { runtime, ...(await compileWorkbenchUi(typescript, folder, source, runtime)) };
}

const TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".webp": "image/webp",
};
const HTML = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body><div id="root"></div><script type="module" src="app.js"></script></body></html>`;

/** Serves what `compile` made on a free port of this machine. */
export async function serve({ runtime, files }: Awaited<ReturnType<typeof compile>>) {
  const { kit, imports } = runtime.manifest;
  const links = JSON.parse(files.get(`ui/${PAGE_LINKS_FILE}`)!) as PageLinks;
  const page = withUiRuntime(HTML, 0, {
    imports: { ...imports, ...kit!.imports, ...partSpecifiers(kit!) },
    stylesheets: [kit!.stylesheet],
    classes: PAGE_CLASSES_FILE,
    preload: links.files,
  });
  const server = http.createServer((req, res) => {
    void (async () => {
      const { pathname, searchParams } = new URL(req.url!, "http://localhost");
      if (pathname === "/ui/") {
        const lang = searchParams.get("lang") === "zh" ? "zh-CN" : "en";
        const dark = searchParams.has("dark") ? ' class="dark"' : "";
        res.setHeader("content-type", "text/html; charset=utf-8");
        return void res.end(page.replace("<html>", `<html lang="${lang}"${dark}>`));
      }
      const own = files.get(pathname.slice(1));
      const body = own ?? (await runtime.file(pathname.replace("/sdk/ui/", "")))?.body;
      res.statusCode = body === undefined ? 404 : 200;
      res.setHeader("content-type", TYPES[path.extname(pathname)] ?? "text/plain");
      res.end(body);
    })();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/ui/`,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
