#!/usr/bin/env node
/**
 * Ports shadcn/ui's Base UI components and their demos into the kit.
 *
 *   node packages/kit/scripts/port-shadcn.mjs <path to a shadcn-ui/ui checkout>
 *
 * shadcn/ui is MIT (see packages/kit/NOTICE). What the script changes:
 * - the `cn-*` hook classes become `pk-*`, and `.style-nova` becomes `.style-penguin`;
 * - `<IconPlaceholder lucide="XIcon" … />` becomes `<XIcon … />` imported from lucide-react;
 * - registry imports become relative kit imports, and demo imports become the kit package.
 *
 * It overwrites only the files it writes. Hand edits made after a port are kept by not
 * re-running it on that file (pass component names to limit the run).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [, , srcRoot, ...only] = process.argv;
if (!srcRoot) {
  console.error("usage: port-shadcn.mjs <shadcn checkout> [component …]");
  process.exit(1);
}
const kitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = path.join(srcRoot, "apps/v4/registry/bases/base");
const ICON_LIBS = /^(lucide|tabler|hugeicons|phosphor|remixicon)$/;

function replaceIcons(source) {
  const icons = new Set();
  const out = source.replace(/<IconPlaceholder\b([\s\S]*?)\/>/g, (_m, attrs) => {
    const kept = [];
    let name = null;
    for (const m of attrs.matchAll(/\{\.\.\.[\w.]+\}|([\w:-]+)(=("[^"]*"|\{[^}]*\}))?/g)) {
      const [whole, key, , value] = m;
      if (whole.startsWith("{...")) kept.push(whole);
      else if (key === "lucide") name = value.slice(1, -1);
      else if (!ICON_LIBS.test(key)) kept.push(value ? `${key}=${value}` : key);
    }
    if (!name) throw new Error(`IconPlaceholder without lucide name: ${attrs}`);
    icons.add(name);
    return `<${name}${kept.length ? " " + kept.join(" ") : ""} />`;
  });
  return { out, icons };
}

function addImport(source, names, from) {
  if (!names.size) return source;
  const line = `import { ${[...names].sort().join(", ")} } from "${from}"\n`;
  const firstImport = source.search(/^import /m);
  return firstImport < 0 ? line + source : source.slice(0, firstImport) + line + source.slice(firstImport);
}

function portComponent(file) {
  let s = fs.readFileSync(path.join(base, "ui", file), "utf8");
  s = s.replace(/^import \{ IconPlaceholder \} from "[^"]+"\n/m, "");
  const { out, icons } = replaceIcons(s);
  s = addImport(out, icons, "lucide-react");
  s = s
    .replace(/from "cn"/g, 'from "../lib/utils"')
    .replace(/from "@\/registry\/bases\/base\/ui\/([\w-]+)"/g, 'from "./$1"')
    .replace(/from "@\/registry\/bases\/base\/hooks\/([\w-]+)"/g, 'from "../hooks/$1"')
    .replace(/\bcn-/g, "pk-");
  return s;
}

function portDemo(file) {
  let s = fs.readFileSync(path.join(srcRoot, "apps/v4/examples/base", file), "utf8");
  s = s
    .replace(/from "@\/styles\/base-[\w-]+\/ui(-rtl)?\/[\w-]+"/g, 'from "@prismshadow/penguin-kit"')
    .replace(/from "@\/registry\/bases\/base\/(ui|hooks|lib)\/[\w-]+"/g, 'from "@prismshadow/penguin-kit"')
    .replace(/\bcn-/g, "pk-");
  return s;
}

function write(rel, content) {
  const target = path.join(kitRoot, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

const want = (name) => only.length === 0 || only.includes(name);

const components = fs
  .readdirSync(path.join(base, "ui"))
  .filter((f) => f.endsWith(".tsx") && want(f.replace(/\.tsx$/, "")));
for (const f of components) write(`src/components/${f}`, portComponent(f));
console.log(`ported ${components.length} components`);

if (only.length === 0) {
  const style = fs
    .readFileSync(path.join(srcRoot, "apps/v4/registry/styles/style-nova.css"), "utf8")
    .replace(/\.style-nova\b/g, ".style-penguin")
    .replace(/\bcn-/g, "pk-");
  write("src/styles/style-penguin.css", style);
  console.log("ported style-nova.css as style-penguin.css");
}

const demoDir = path.join(srcRoot, "apps/v4/examples/base");
if (fs.existsSync(demoDir)) {
  const demos = fs
    .readdirSync(demoDir)
    .filter((f) => f.endsWith(".tsx") && !f.includes("-rtl") && want(f.replace(/-[\w-]+\.tsx$/, "")));
  for (const f of demos) write(`../kit-site/src/examples/${f}`, portDemo(f));
  console.log(`ported ${demos.length} demos`);
}
