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
 * What the app still takes from the old component library (packages/ui) is counted by name;
 * library/ui-rules/old-library-limits.json holds how often each may be, and no option raises one.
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

const root = resolve(import.meta.dirname, "..");
const baselineFile = join(root, "library/ui-rules/baseline.json");
const load = (path) => tsImport(join(root, "library/ui-rules/src", path), import.meta.url);
const { applyFixes, formatFindings, formatPlace, NOT_READ, pageSurface, readable, scan } =
  await load("index.ts");
const { baselineOf, compare, lowered } = await load("baseline.ts");
const { countOld, lowerOld, moreOld, newHome } = await load("old-library.ts");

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

const oldLimitsFile = join(root, "library/ui-rules/old-library-limits.json");
const oldLimits = JSON.parse(readFileSync(oldLimitsFile, "utf8"));
/**
 * The old library itself, what stands on it on purpose until the migration, programs, and the pages
 * of workbenches: the server gives them that library and refuses the kit.
 */
const NOT_THE_APP =
  /^packages\/(ui|ui-gallery|landing|docs|kit-site)\/|(^|\/)(e2e|scripts|workbenches)\/|\.config\.\w+$/;
const old = countOld(
  execFileSync(
    "git",
    [
      "grep",
      "-lz",
      "--untracked",
      "@prismshadow/penguin-ui",
      "--",
      "*.ts",
      "*.tsx",
      "*.mts",
      "*.js",
      "*.mjs",
      "*.jsx",
      "*.css",
    ],
    {
      cwd: root,
      encoding: "utf8",
    },
  )
    .split("\0")
    .filter((path) => path !== "" && !TEST.test(path) && !NOT_THE_APP.test(path))
    .map((path) => read(path).text),
);
const sum = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);
const moreOfOld = moreOld(old, oldLimits);
console.log(`Taken from the old component library: ${sum(old)}, at most ${sum(oldLimits)}`);
if (moreOfOld.length > 0) {
  console.log(
    "\nMore taken from @prismshadow/penguin-ui than before. The app is leaving it: use the component library (@prismshadow/penguin-kit), or put what is missing there first:",
  );
  for (const { name, n, limit } of moreOfOld) {
    const home = newHome(name);
    console.log(`  ${name}: ${n} instead of ${limit}${home === undefined ? "" : `. Now: ${home}`}`);
  }
}
if (flags.has("--update-baseline"))
  writeFileSync(oldLimitsFile, `${JSON.stringify(lowerOld(old, oldLimits), null, 2)}\n`);

process.exitCode =
  failed + unlisted.length + stale.length + unused.length + moreOfOld.length > 0 ? 1 : 0;
