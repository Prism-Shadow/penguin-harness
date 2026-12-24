#!/usr/bin/env node
/**
 * What the app's screens draw by hand instead of with the component library, by kind and by file.
 * A place that has to stay says why on the line above it, as with the UI rules:
 * `ui-allow hand-size: the measured height of the row`.
 *
 * It reads every file git knows, apart from what it names at its end with the reason. It reads
 * sources only, with the reader of the UI rules (library/ui-rules), and never fails: the limits
 * are held by scripts/check-ui-rules.mjs.
 *
 * Usage: node scripts/scan-kit-use.mjs [options]
 *   --kind=<a,b>      only these kinds, every place of them
 *   --file=<part>     only files whose path holds this
 *   --all             every place of every kind
 *   --root=<folder>   another checkout than this script's own
 *   --json            the whole result as JSON
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { countHands, HAND_KINDS, MAKES_A_PART, readScreens } from "./lib/kit-use.mjs";

const here = resolve(import.meta.dirname, "..");
const flag = (name) => process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
const value = (name) => flag(name)?.split("=")[1];
const root = resolve(value("root") ?? here);
const all = flag("all") !== undefined;
const only = value("kind")?.split(",");
const part = value("file") ?? "";

const started = performance.now();
const { listed, groups, left, unknown } = readScreens(root);
const results = countHands(groups);
if (flag("json")) {
  // A pipe would lose what is still on its way when the process ends.
  await new Promise((done) => process.stdout.write(`${JSON.stringify(results, null, 1)}\n`, done));
  process.exit(0);
}
for (const { name, inside, files: read, hands } of results) {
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
  console.log(
    `  ${open.length} places by hand, ${shown.length - open.length} more excused with a reason`,
  );
  if (inside)
    console.log(
      `  Not counted here, because it is what makes a part: ${[...MAKES_A_PART].map((k) => HAND_KINDS[k]).join("; ")}`,
    );
  for (const [kind, says] of Object.entries(HAND_KINDS)) {
    const own = shown.filter((h) => h.kind === kind);
    if (own.length === 0) continue;
    const left = own.filter((h) => h.reason === undefined);
    const kept = own.length - left.length;
    console.log(
      `  ${String(left.length).padStart(5)}  ${kind}: ${says}, in ${new Set(left.map((h) => h.path)).size} files${kept > 0 ? `; ${kept} excused` : ""}`,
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
console.log(`\nNot read, of ${listed} files:`);
for (const { why, paths } of left) console.log(`  ${String(paths.length).padStart(5)}  ${why}`);
if (unknown.length > 0)
  console.log(
    `  A kind of file nobody has decided about, see scripts/lib/kit-use.mjs: ${unknown.join(", ")}`,
  );
console.log(`\n${(performance.now() - started).toFixed(0)} ms`);
