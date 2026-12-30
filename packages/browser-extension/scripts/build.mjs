// Builds the extension into dist/ (what "Load unpacked" takes) and zips it beside:
//
//   dist/background.js, dist/pages/{pair,popup,consent}.{html,js}, dist/pages/pages.css
//                                                (the kit's sheet, cut to what the pages draw)
//   dist/icons/icon{,-grey}-{16,32,48,128}.png   (sized and greyed from icons/penguin-128.png)
//   dist/icons/penguin-logo.svg                  (the site's logo, in the pages' headers)
//   dist/_locales/{en,zh_CN}/messages.json       (the manifest's name and description)
//   dist/manifest.json                           (manifest.json + the package version)
//   dist/penguin-browser-extension-<version>.zip (everything above, manifest at the zip root)
//
// The manifest's version is the repo version, which release prep bumps in every package.json;
// a pre-release suffix ("0.3.0-rc.1") goes to `version_name`, since Chrome takes digits only.
import { build } from "esbuild";
import {
  cpSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { compileAppSheet, cutSheet, livesInScripts } from "../../outer-pages/scripts/sheet.mjs";
import { bundlePages, root } from "./pages.mjs";
import { decodePng, encodePng, greyOut, resize } from "./png.mjs";
import { zip } from "./zip.mjs";

const dist = path.join(root, "dist");
const { version } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

rmSync(dist, { recursive: true, force: true });
mkdirSync(path.join(dist, "pages"), { recursive: true });
mkdirSync(path.join(dist, "icons"), { recursive: true });

await build({
  absWorkingDir: root,
  entryPoints: { background: "src/background.ts" },
  outdir: dist,
  bundle: true,
  format: "esm",
  target: "chrome116",
  legalComments: "none",
  logLevel: "warning",
});
const pages = await bundlePages({
  outdir: dist,
  format: "esm",
  // The pages share React and the kit's parts: one file, read once.
  splitting: true,
  chunkNames: "pages/shared-[hash]",
  minify: true,
  metafile: true,
});

// esbuild also writes what the kit's unused parts would load later (diagrams, highlighting): only
// what a page reaches is shipped.
const reached = new Set();
const reach = (file) => {
  if (reached.has(file)) return;
  reached.add(file);
  for (const next of pages.metafile.outputs[file].imports) if (!next.external) reach(next.path);
};
for (const [file, output] of Object.entries(pages.metafile.outputs))
  if (/^pages\//.test(output.entryPoint ?? "")) reach(file);
const files = pages.outputFiles.filter((file) => reached.has(path.relative(root, file.path)));
for (const file of files) writeFileSync(file.path, file.contents);

const htmlFiles = ["pair.html", "popup.html", "consent.html"].map((name) => ({
  name,
  text: readFileSync(path.join(root, "pages", name), "utf8"),
}));
// The html files too: they carry the class that every rule of the kit starts from.
const scripts = [...files, ...htmlFiles].map((file) => file.text).join("\n");
const words = new Set(scripts.match(/[^\s"'`<>\\]+/g));
const sheet = cutSheet(await compileAppSheet(words), {
  lives: livesInScripts(words, scripts, {
    lang: ["en", "zh-CN"],
    "data-theme": ["modern"],
    "data-theme-base": ["modern"],
  }),
  dark: "class",
});
// Every page has a button. Without the kit's rules the pages still build, and open as bare text.
if (!/\.pk-button\b/.test(sheet)) throw new Error("pages.css holds no rule for the kit's button");
writeFileSync(path.join(dist, "pages", "pages.css"), sheet);

const manifest = JSON.parse(readFileSync(path.join(root, "manifest.json"), "utf8"));
const numeric = /^\d+(\.\d+){0,3}/.exec(version)?.[0];
if (numeric === undefined) throw new Error(`package.json version is not a version: ${version}`);
manifest.version = numeric;
if (numeric !== version) manifest.version_name = version;
writeFileSync(path.join(dist, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

for (const { name, text } of htmlFiles) writeFileSync(path.join(dist, "pages", name), text);
cpSync(path.join(root, "_locales"), path.join(dist, "_locales"), { recursive: true });

cpSync(path.join(root, "icons", "penguin-logo.svg"), path.join(dist, "icons", "penguin-logo.svg"));

const source = decodePng(readFileSync(path.join(root, "icons", "penguin-128.png")));
for (const size of [16, 32, 48, 128]) {
  const icon = size === source.width ? source : resize(source, size);
  writeFileSync(path.join(dist, "icons", `icon-${size}.png`), encodePng(size, size, icon.rgba));
  const grey = greyOut(icon);
  writeFileSync(
    path.join(dist, "icons", `icon-grey-${size}.png`),
    encodePng(size, size, grey.rgba),
  );
}

function listFiles(dir, prefix = "") {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    const rel = prefix === "" ? name : `${prefix}/${name}`;
    if (statSync(full).isDirectory()) return listFiles(full, rel);
    return name.endsWith(".zip") ? [] : [{ name: rel, data: readFileSync(full) }];
  });
}

const archive = `penguin-browser-extension-${version}.zip`;
writeFileSync(path.join(dist, archive), zip(listFiles(dist)));
console.log(`browser-extension: dist/ and dist/${archive} (version ${version})`);
