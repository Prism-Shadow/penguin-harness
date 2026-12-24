#!/usr/bin/env node
/**
 * What the app's screens draw by hand instead of with the component library, by kind and by file.
 * A place that has to stay says why on the line above it, as with the UI rules:
 * `ui-allow hand-size: the measured height of the row`.
 *
 * It reads sources only, with the reader of the UI rules (library/ui-rules), and never fails.
 *
 * Usage: node scripts/scan-kit-use.mjs [options]
 *   --kind=<a,b>      only these kinds, every place of them
 *   --file=<part>     only files whose path holds this
 *   --all             every place of every kind
 *   --root=<folder>   another checkout than this script's own
 *   --json            the whole result as JSON
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tsImport } from "tsx/esm/api";

const here = resolve(import.meta.dirname, "..");
const { HAND_KINDS, kitUse } = await tsImport(
  join(here, "library/ui-rules/src/kit-use.ts"),
  import.meta.url,
);
const flag = (name) => process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
const value = (name) => flag(name)?.split("=")[1];
const root = resolve(value("root") ?? here);
const all = flag("all") !== undefined;
const only = value("kind")?.split(",");
const part = value("file") ?? "";

const TEST = /(^|\/)(test|tests|__tests__|fixtures|testing)\/|\.(test|spec)\.\w+$/;
const listed = execFileSync(
  "git",
  [
    "ls-files",
    "--deduplicate",
    "--cached",
    "--others",
    "--exclude-standard",
    "packages/web/src",
    "packages/kit/src",
    "packages/ui/src",
    "library",
    "plugins",
  ],
  { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
)
  .split("\n")
  .filter(
    (path) =>
      /\.(tsx?|css|m?js|html)$/.test(path) && !TEST.test(path) && existsSync(join(root, path)),
  );
const read = (path) => ({ path, text: readFileSync(join(root, path), "utf8") });

/** A library as its own sources show it: what it exports, and the names of its parts. */
function libraryOf(from, folder) {
  const own = listed.filter((path) => path.startsWith(folder)).map(read);
  const components = new Set();
  const slots = new Set();
  for (const { text } of own) {
    for (const m of text.matchAll(/^export\s*\{([^}]*)\}/gms))
      for (const one of m[1].split(",")) {
        const name = one
          .trim()
          .split(/\s+as\s+/)
          .at(-1);
        if (/^[A-Z][a-z]\w*$/.test(name)) components.add(name);
      }
    for (const m of text.matchAll(/^export\s+(?:function|const)\s+([A-Z][a-z]\w*)/gm))
      components.add(m[1]);
    for (const m of text.matchAll(/data-slot["']?[=:]\s*["']([\w-]+)["']/g)) slots.add(m[1]);
  }
  return { from, components, slots };
}

const PRODUCT = /^(packages\/web\/src|(library|plugins)\/[^/]+\/src\/web)\//;
const PAGE = /^plugins\/[^/]+\/workbenches\/[^/]+\/ui\//;
const groups = [
  {
    name: "Web App, on penguin-kit",
    surface: "product",
    files: listed.filter((p) => PRODUCT.test(p)),
    library: libraryOf("@prismshadow/penguin-kit", "packages/kit/src/"),
  },
  {
    name: "Workbench pages, on penguin-ui",
    surface: "app-tsx",
    files: listed.filter((p) => PAGE.test(p)),
    library: libraryOf("@prismshadow/penguin-ui", "packages/ui/src/"),
  },
];
const started = performance.now();
const results = groups.map(({ name, surface, files, library }) => ({
  name,
  ...kitUse(files.map(read), library, surface),
}));
if (flag("json")) {
  // A pipe would lose what is still on its way when the process ends.
  await new Promise((done) => process.stdout.write(`${JSON.stringify(results, null, 1)}\n`, done));
  process.exit(0);
}
for (const { name, files: read, hands } of results) {
  const files = read.filter((f) => f.path.includes(part));
  if (files.length === 0) continue;
  const [parts, byHand, plain] = ["parts", "byHand", "plain"].map((k) =>
    files.reduce((sum, f) => sum + f[k], 0),
  );
  const share = ((parts / Math.max(1, parts + byHand)) * 100).toFixed(1);
  console.log(
    `\n${name}: ${files.length} files. Of ${parts + byHand} drawn elements ${share} per cent are parts of the library (${parts}); ${byHand} are drawn by hand; ${plain} more only place things.`,
  );
  const shown = hands.filter(
    (h) => h.path.includes(part) && (only === undefined || only.includes(h.kind)),
  );
  const open = shown.filter((h) => h.reason === undefined);
  console.log(`  ${open.length} places by hand, ${shown.length - open.length} more justified`);
  for (const [kind, says] of Object.entries(HAND_KINDS)) {
    const own = shown.filter((h) => h.kind === kind);
    if (own.length === 0) continue;
    const left = own.filter((h) => h.reason === undefined);
    const kept = own.length - left.length;
    console.log(
      `  ${String(left.length).padStart(5)}  ${kind}: ${says}, in ${new Set(left.map((h) => h.path)).size} files${kept > 0 ? `; ${kept} justified` : ""}`,
    );
    if (all || only !== undefined)
      for (const h of own)
        console.log(
          `           ${h.path}:${h.line}  ${h.found}${h.beside ? `  → ${h.beside}` : ""}${h.reason ? `  (stays: ${h.reason})` : ""}`,
        );
  }
  const worst = [...Map.groupBy(open, (h) => h.path)].sort((a, b) => b[1].length - a[1].length);
  if (worst.length > 0) console.log("  Worst files:");
  for (const [path, own] of worst.slice(0, all ? undefined : 25)) {
    const kinds = Object.entries(Object.groupBy(own, (h) => h.kind)).map(
      ([k, l]) => `${k} ${l.length}`,
    );
    console.log(`  ${String(own.length).padStart(5)}  ${path} (${kinds.join(", ")})`);
  }
}
const allowed = JSON.parse(
  readFileSync(join(root, "library/ui-rules/baseline.json"), "utf8"),
).allowed;
const reasons = Object.entries(allowed)
  .filter(([place]) => place.includes(part))
  .flatMap(([place, by]) =>
    Object.entries(by).map(([reason, lines]) => ({ place, reason, n: lines.length })),
  );
console.log(`\nExceptions the UI rules allow: ${reasons.reduce((sum, r) => sum + r.n, 0)}`);
for (const { place, reason, n } of reasons.sort((a, b) => b.n - a.n))
  console.log(`  ${String(n).padStart(5)}  ${place}: ${reason}`);
console.log(`\n${(performance.now() - started).toFixed(0)} ms`);
