/** Build a static site from one trusted Workbench directory. No app code runs during packaging. */
import { build } from "esbuild";
import { cp, copyFile, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { inlineRefs } from "@prismshadow/penguin-core/kernel";
import { containedFile } from "@prismshadow/penguin-library-http/contained-file";
import { parseWorkbenchPackage, webSlotsDecl } from "../src/runtime.ts";
import { workbenchUiEntryPath } from "../src/ui-entry.ts";

const [source, output] = process.argv.slice(2);
if (!source || !output)
  throw Error("Expected a trusted Workbench directory and a new output directory");
const dir = await realpath(source);
const pkg = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8"));
const { manifests, main } = parseWorkbenchPackage(pkg);
const ui = workbenchUiEntryPath({ manifests });
if (!ui?.startsWith("ui/") || !(await containedFile(dir, ui)))
  throw Error("Expected a static Workbench page under ui/");
const root = path.resolve(import.meta.dirname, "../../..");
const server = JSON.parse(
  await readFile(path.join(root, "packages/server/src/ifaces.json"), "utf8"),
);
const table = {
  types: {},
  ifaces: inlineRefs(
    {
      "penguin#WorkbenchHost": server.ifaces["penguin#WorkbenchHost"],
      "penguin#WorkbenchMain": server.ifaces["penguin#WorkbenchMain"],
      "penguin.server#WebShell": webSlotsDecl(server),
    },
    server.types,
  ),
};
const file = main ?? "index.ts";
const entry = await containedFile(dir, file.startsWith("./") ? file.slice(2) : file);
if (!entry) throw Error("Missing Workbench entry: " + file);
const result = await build({
  stdin: {
    resolveDir: import.meta.dirname,
    contents: `import {serve} from "./worker.mjs";
    import * as entry from ${JSON.stringify(entry)};
    serve(${JSON.stringify({ name: pkg.name, version: pkg.version, type: pkg.type, penguin: { modules: pkg.penguin.modules } })},entry,${JSON.stringify(table)});`,
  },
  bundle: true,
  platform: "browser",
  format: "esm",
  minify: true,
  write: false,
});
const out = path.resolve(output);
if (out.startsWith(path.join(dir, "ui") + path.sep)) throw Error("Output cannot be inside ui/");
await mkdir(out);
await cp(path.join(dir, "ui"), path.join(out, "ui"), {
  recursive: true,
  filter: async (file) => {
    if ((await realpath(file)) !== file) throw Error("Linked UI asset: " + file);
    return true;
  },
});
await copyFile(
  path.join(root, "packages/web/public/workbench-ui.css"),
  path.join(out, "workbench-ui.css"),
);
await writeFile(path.join(out, "worker.js"), result.outputFiles[0].contents);
await writeFile(
  path.join(out, "index.html"),
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style>
<script type="module">
try {
  await navigator.serviceWorker.register("./worker.js",{type:"module"});
  await navigator.serviceWorker.ready;
  const frame = document.createElement("iframe");
  frame.title = "Workbench";
  frame.onload = () => { document.title = frame.contentDocument.title; };
  frame.src = ${JSON.stringify(ui).replaceAll("<", "\\u003c")};
  document.body.append(frame);
} catch (error) { document.body.textContent=error.message; }
</script><body>`,
);
