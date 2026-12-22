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
 * Fails on a problem the baseline (library/ui-rules/baseline.json) does not hold, on an exception
 * it does not list or that covers more places than listed, and on an entry that has become too
 * high. Advice is printed and never fails.
 *
 * Usage: node scripts/check-ui-rules.mjs [options]
 *   --fix               applies the changes that need no judgement (px font sizes to rem)
 *   --all               one line per finding, advice included
 *   --allow             lists the exceptions the sources now claim, for a reviewer to agree to
 *   --update-baseline   brings the baseline down to what is found; it never goes up
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tsImport } from "tsx/esm/api";

const root = resolve(import.meta.dirname, "..");
const baselineFile = join(root, "library/ui-rules/baseline.json");
const load = (path) => tsImport(join(root, "library/ui-rules/src", path), import.meta.url);
const { applyFixes, formatFindings, formatPlace, pageSurface, readable, scan } =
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
  writeFileSync(
    baselineFile,
    `${JSON.stringify(next, null, 2).replace(/\[[\s\d,]+\]/g, (list) => list.replace(/\s+/g, " ").replace(/\[ | \]/g, (edge) => edge.trim()))}\n`,
  );
};
if (flags.has("--update-baseline")) save(lowered(baseline, now));
if (flags.has("--allow")) save({ ...baseline, allowed: now.allowed });

const { over, unlisted, stale } = compare(baseline, now);
let failed = 0;
groups.forEach(({ name, surface, files }, i) => {
  const result = results[i];
  const problems = result.findings.filter((f) => over.has(`${f.path} ${f.rule}`));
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

const allowed = results.flatMap((r) => r.excused);
console.log(`Exceptions: ${allowed.length}`);
if (flags.has("--all"))
  for (const e of allowed) console.log(`  ${e.path}:${e.line} ${e.rule} ×${e.count}: ${e.reason}`);
if (unlisted.length > 0) {
  console.log(
    `\nExceptions the baseline does not list, or that now cover more places than it lists; fix the place, or list them with --allow for a reviewer to agree to:`,
  );
  for (const entry of unlisted) {
    const [path, rule] = entry.split(" ");
    for (const e of allowed.filter((x) => x.path === path && x.rule === rule))
      console.log(`  ${e.path}:${e.line} ${e.rule} ×${e.count}: ${e.reason}`);
  }
}
if (stale.length > 0) {
  console.log(`\nThe baseline is higher than what is found; bring it down with --update-baseline:`);
  for (const entry of stale) console.log(`  ${entry}`);
}
const unused = results.flatMap((r) => r.unused);
if (unused.length > 0) {
  console.log(
    `\nExceptions that set nothing aside; take the comment out, or correct the rule's name:`,
  );
  for (const e of unused) console.log(`  ${e.path}:${e.line} ${e.rule}`);
}
process.exitCode = failed + unlisted.length + stale.length + unused.length > 0 ? 1 : 0;
