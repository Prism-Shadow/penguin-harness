#!/usr/bin/env node
/**
 * The UI rules (library/ui-rules) over what this repository draws in the app. It reads sources
 * only, so it needs no build.
 *
 * - The product (packages/web, the web halves of the libraries and of the bundled plugins) and the
 *   pages of the bundled plugins' workbenches: every rule of their surface.
 * - The component kit (packages/kit) and the shared UI package (packages/ui): the rules that hold
 *   on any page, those of the `standalone` surface. The others ask a page to use what these two
 *   define, so there they would forbid the definition: the theme's colours, fonts, sizes, times
 *   and layers, the raw controls inside each component, the kit's own `pk-` classes.
 * - Left out: the public sites (packages/landing, packages/docs, packages/kit-site,
 *   packages/ui-gallery) and the browser extension, which are not drawn in the app and have looks
 *   of their own; and packages/web/public/workbench-ui.css, the sheet the rules for plain pages
 *   start from, which its own tests hold.
 *
 * Fails on a problem the baseline (library/ui-rules/baseline.json) does not hold, on an excused
 * place it does not list, and on an entry nothing has any more. The baseline knows a place by its
 * line, so a new fault under an old comment, or in place of an old one, is found. Advice is printed
 * and never fails.
 *
 * What the screens draw by hand beside the component library is counted too, by file and kind
 * (scripts/scan-kit-use.mjs shows the places). library/ui-rules/hand-limits.json says how many a
 * file may still have; more fails the check, and no option raises a number.
 *
 * Usage: node scripts/check-ui-rules.mjs [options]
 *   --fix               applies the changes that need no judgement (px font sizes to rem)
 *   --all               one line per finding, advice included
 *   --allow             lists the exceptions the sources now claim, for a reviewer to agree to
 *   --update-baseline   takes out of the baseline and the limits what is no longer found; nothing comes in
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tsImport } from "tsx/esm/api";
import { HAND_KINDS, openHands, readKitUse } from "./lib/kit-use.mjs";

const root = resolve(import.meta.dirname, "..");
const baselineFile = join(root, "library/ui-rules/baseline.json");
const load = (path) => tsImport(join(root, "library/ui-rules/src", path), import.meta.url);
const { applyFixes, formatFindings, formatPlace, NOT_READ, pageSurface, readable, scan } =
  await load("index.ts");
const { baselineOf, compare, lowered } = await load("baseline.ts");

const flags = new Set(process.argv.slice(2));
for (const flag of flags)
  if (!["--fix", "--all", "--allow", "--update-baseline"].includes(flag)) {
    console.error(`Unknown option: ${flag}`);
    process.exit(2);
  }

const TEST = /(^|\/)(test|tests|__tests__|fixtures)\/|\.(test|spec)\.\w+$/;
const SHARED = /^packages\/(kit|ui)\/src\/(?!testing\/)/;
const PRODUCT = /^(packages\/web\/src|(library|plugins)\/[^/]+\/src\/web)\//;
const PAGE = /^(plugins\/[^/]+\/workbenches\/[^/]+)\/ui\//;

const listed = execFileSync(
  "git",
  [
    "ls-files",
    // While a merge is open, git lists a file once for each side.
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
  .filter((path) => readable(path) && !TEST.test(path) && existsSync(join(root, path)));
const read = (path) => ({ path, text: readFileSync(join(root, path), "utf8") });

const apps = Map.groupBy(
  listed.filter((path) => PAGE.test(path)),
  (path) => PAGE.exec(path)[1],
);
const groups = [
  {
    name: "product",
    surface: "product",
    files: listed.filter((path) => PRODUCT.test(path)).map(read),
  },
  {
    name: "kit and shared UI",
    surface: "standalone",
    files: listed.filter((path) => SHARED.test(path)).map(read),
  },
  ...[...apps].map(([name, paths]) => {
    const files = paths.map(read);
    return { name, surface: pageSurface(files), files };
  }),
];

const check = () => groups.map(({ files, surface }) => scan(files, { surface }));
let results = check();
if (flags.has("--fix")) {
  groups.forEach((group, i) => {
    const fixed = new Map(applyFixes(group.files, results[i].findings).map((f) => [f.path, f]));
    for (const { path, text, fixed: count } of fixed.values()) {
      writeFileSync(join(root, path), text);
      console.log(`Fixed ${count} in ${path}`);
    }
    group.files = group.files.map((file) => fixed.get(file.path) ?? file);
  });
  results = check();
}

const now = baselineOf(results);
let baseline = JSON.parse(readFileSync(baselineFile, "utf8"));
const save = (next) => {
  baseline = next;
  // As the formatter has it: a list of one short line stands on the line of its key.
  const text = JSON.stringify(next, null, 2).replace(
    /^(.*)\[\n\s+(".*")\n\s+\](,?)$/gm,
    (all, before, only, comma) =>
      `${before}[${only}]${comma}`.length <= 100 ? `${before}[${only}]${comma}` : all,
  );
  writeFileSync(baselineFile, `${text}\n`);
};
if (flags.has("--update-baseline")) save(lowered(baseline, now));
if (flags.has("--allow")) save({ ...baseline, allowed: now.allowed });

const { over, unlisted, stale } = compare(baseline, now);
const id = (p) => `${p.path} ${p.rule} ${p.line}`;
const added = new Set(over.map(id));
let failed = 0;
groups.forEach(({ name, surface, files }, i) => {
  const result = results[i];
  const problems = result.findings.filter((f) => added.has(id({ ...f, line: f.lineText })));
  const advice = result.findings.filter((f) => f.level === "advice");
  failed += problems.length;
  console.log(
    `${name}: ${files.length} files, ${problems.length} problem${problems.length === 1 ? "" : "s"}, ${advice.length} piece${advice.length === 1 ? "" : "s"} of advice`,
  );
  if (flags.has("--all")) {
    for (const f of [...problems, ...advice]) console.log(`  ${formatPlace(f)}`);
    return;
  }
  const command = "node scripts/check-ui-rules.mjs";
  for (const line of formatFindings(
    { ...result, surface, findings: [...problems, ...advice] },
    { fix: `${command} --fix`, all: `${command} --all` },
  ))
    console.log(`  ${line}`);
});

const skipped = results.flatMap((r) => r.skipped);
if (skipped.length > 0) console.log(`Not read: ${skipped.length}`);
for (const { path, why } of skipped) console.log(`  ${path}: ${NOT_READ[why]}`);

const cut = (line) => (line.length > 90 ? `${line.slice(0, 90)}…` : line);
const allowed = results.flatMap((r) => r.excused);
console.log(`Exceptions: ${allowed.length}`);
if (flags.has("--all"))
  for (const e of allowed)
    console.log(`  ${e.path}:${e.line} ${e.rule} ×${e.lines.length}: ${e.reason}`);
if (unlisted.length > 0) {
  console.log(
    `\nExcused places the baseline does not list; fix the place, or list it with --allow for a reviewer to agree to:`,
  );
  for (const p of unlisted) console.log(`  ${p.path} ${p.rule}: ${cut(p.line)} (${p.reason})`);
}
if (stale.length > 0) {
  console.log(`\nIn the baseline and nowhere else any more; take it out with --update-baseline:`);
  for (const p of stale) console.log(`  ${p.path} ${p.rule}: ${cut(p.line)}`);
}
const unused = results.flatMap((r) => r.unused);
if (unused.length > 0) {
  console.log(
    `\nExceptions that set nothing aside; take the comment out, or correct the rule's name:`,
  );
  for (const e of unused) console.log(`  ${e.path}:${e.line} ${e.rule || "names no rule"}`);
}

const limitsFile = join(root, "library/ui-rules/hand-limits.json");
const limits = JSON.parse(readFileSync(limitsFile, "utf8"));
const hands = openHands(readKitUse(root));
const count = (files) =>
  Object.values(files)
    .flatMap((kinds) => Object.values(kinds))
    .reduce((sum, n) => sum + n, 0);
const more = Object.entries(hands).flatMap(([path, kinds]) =>
  Object.entries(kinds)
    .map(([kind, n]) => ({ path, kind, n, limit: limits[path]?.[kind] ?? 0 }))
    .filter(({ n, limit }) => n > limit),
);
console.log(
  `Drawn by hand beside the component library: ${count(hands)} places, at most ${count(limits)}`,
);
if (more.length > 0) {
  console.log(
    "\nMore drawn by hand than before. Use the library's part, or put the missing part or prop into the library first. What has to stay says why on the line above it: ui-allow hand-<kind>: <reason>. To see the places: node scripts/scan-kit-use.mjs --kind=<kind> --file=<path>",
  );
  for (const { path, kind, n, limit } of more)
    console.log(`  ${path}: ${kind} (${HAND_KINDS[kind]}), ${n} instead of ${limit}`);
}
if (flags.has("--update-baseline")) {
  const lower = {};
  for (const [path, kinds] of Object.entries(limits))
    for (const [kind, limit] of Object.entries(kinds)) {
      const n = Math.min(limit, hands[path]?.[kind] ?? 0);
      if (n > 0) (lower[path] ??= {})[kind] = n;
    }
  writeFileSync(limitsFile, `${JSON.stringify(lower, null, 2)}\n`);
}
process.exitCode =
  failed + unlisted.length + stale.length + unused.length + more.length > 0 ? 1 : 0;
