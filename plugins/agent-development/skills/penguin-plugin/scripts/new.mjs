#!/usr/bin/env node
/**
 * Makes an app from one of the starts, with its names and titles filled in:
 *
 *   node new.mjs <Workspace>/<name> <board|chat|dashboard|detail|document|list|settings> "<title>" "<标题>"
 *
 * It writes a plugin package with the app in `workbenches/<name>/`. With --only-workbench the folder
 * named is the workbench itself, without a package around it. A folder that has files is left alone.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const skill = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const bare = args.includes("--only-workbench");
const [target, start, title, titleZh = title] = args.filter((arg) => arg !== "--only-workbench");
const starts = readdirSync(path.join(skill, "starts"));

function stop(why) {
  console.error(why);
  console.error(
    `Usage: new.mjs <folder> <${starts.join("|")}> "<title>" "<标题>" [--only-workbench]`,
  );
  process.exit(1);
}
if (!target || !title) stop("The folder, the start and the title are needed.");
if (!starts.includes(start)) stop(`There is no start "${start}".`);
const root = path.resolve(target);
const name = path.basename(root);
if (!/^[A-Za-z0-9_-]+$/.test(name))
  stop(`"${name}" can't be a name: use letters, digits, "-" and "_".`);
if (existsSync(root) && readdirSync(root).length > 0) stop(`${root} already has files.`);

const read = (file) => readFileSync(file, "utf8");
/** Text that goes between two double quotes of a source file. */
const quoted = (text) => JSON.stringify(text).slice(1, -1);
const workbench = bare ? root : path.join(root, "workbenches", name);
mkdirSync(workbench, { recursive: true });
cpSync(path.join(skill, "starts", start), workbench, { recursive: true });

const file = path.join(workbench, "package.json");
const manifest = JSON.parse(read(file));
const today = new Date();
const two = (n) => String(n).padStart(2, "0");
manifest.name = name;
manifest.penguin.version = `${today.getFullYear()}.${two(today.getMonth() + 1)}.${two(today.getDate())}.1`;
Object.assign(manifest.penguin.appCenter, { title, titleZh });
const [tab] = manifest.penguin.modules[0].contributes["WebModule.sessionTabs"];
Object.assign(tab, { id: `${name}.main`, title, titleZh });
writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);

const html = path.join(workbench, "ui", "index.html");
const shown = title.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
writeFileSync(
  html,
  read(html).replace(/<title>.*<\/title>/, () => `<title>${shown}</title>`),
);

if (!bare) {
  cpSync(path.join(skill, "package"), root, { recursive: true });
  for (const each of ["package.json", "src/index.ts"]) {
    const text = read(path.join(root, each))
      .replaceAll("my-app", () => name)
      .replaceAll("My app", () => quoted(title))
      .replaceAll("我的应用", () => quoted(titleZh));
    writeFileSync(path.join(root, each), text);
  }
}
console.log(`Made ${root} from "${start}". Change next:`);
console.log(`- ${path.join(workbench, "ui", "app.tsx")}: the page`);
console.log(`- ${path.join(workbench, "index.ts")}: the handler behind it`);
console.log(`- ${file}: "icon", and "iconHue" if one fits`);
if (!bare) console.log(`- ${path.join(root, "src", "index.ts")}: both short descriptions`);
