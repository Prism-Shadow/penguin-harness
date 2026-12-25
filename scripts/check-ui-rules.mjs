#!/usr/bin/env node
/**
 * The one check of what this repository draws: the UI rules, and what is made by hand beside the
 * component library (both in library/ui-rules). It reads sources only, so it needs no build.
 *
 *   node scripts/check-ui-rules.mjs                     everything, as CI runs it
 *   node scripts/check-ui-rules.mjs <file> [<file> …]   only these, right after an edit: every
 *                                                       place by hand in them, and it fails on
 *                                                       what they did not have where the branch
 *                                                       began
 *
 * What is read: every file git knows, apart from what is named at the end with the reason
 * (scripts/lib/kit-use.mjs holds that list).
 *
 * Held by library/ui-rules/baseline.json, place by place:
 * - The product (packages/web, the web halves of the libraries and of the bundled plugins) and the
 *   pages of the bundled plugins' workbenches: every rule of their surface.
 * - The component kit and the shared UI package: the rules that hold on any page, those of the
 *   `standalone` surface. The others would forbid what these two define: the theme's colours and
 *   sizes, the raw controls inside each component, the kit's own `pk-` classes.
 * The baseline knows a place by its line, so a new fault under an old comment, or in place of an
 * old one, is found. Fails on a problem it does not hold, on an excused place it does not list and
 * on an entry nothing has any more. Advice is printed and never fails.
 *
 * Held by library/ui-rules/hand-limits.json, by folder and kind: what is made by hand everywhere,
 * and the rules in all other files (the kit's site, guides, the extension, pages in strings). More
 * than the number fails, and no option raises one. A place excused with a reason (`ui-allow
 * hand-<kind>: <reason>`) is printed and counted too, as `excused-<kind>`: whoever keeps the limits
 * reads the reason and raises that number by hand.
 *
 * What the app still takes from the old component library (packages/ui) is counted by name instead;
 * library/ui-rules/old-library-limits.json holds how often each may be, and no option raises one.
 *
 * A number raised by hand in one of these two files, or an entry added to the baseline, --allow
 * included, fails as well, unless a commit message says why in a line `Limits: <reason>`
 * (scripts/lib/ui-limits.mjs). Each is printed with its reason.
 *
 * Options:
 *   --fix               applies the changes that need no judgement (px font sizes to rem)
 *   --all               one line per finding, advice included
 *   --allow             lists the exceptions the sources now claim, for a reviewer to agree to
 *   --update-baseline   takes out of the baseline and the limits what is no longer found; nothing comes in
 *   --tight             fails on a limit higher than what is there, which --update-baseline lowers. For the
 *                       closing check of a package: a branch in between may have room
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { tsImport } from "tsx/esm/api";
import { areaOf, counted, countHands, HAND_KINDS, readScreens, readSome } from "./lib/kit-use.mjs";
import { loose, raised, whereItBegan } from "./lib/ui-limits.mjs";

const root = resolve(import.meta.dirname, "..");
const baselineFile = join(root, "library/ui-rules/baseline.json");
const load = (path) => tsImport(join(root, "library/ui-rules/src", path), import.meta.url);
const { applyFixes, formatFindings, formatPlace, NOT_READ, pageSurface, readable, scan } =
  await load("index.ts");
const { baselineOf, compare, lowered } = await load("baseline.ts");
const { countOld, lowerOld, moreOld, newHome } = await load("old-library.ts");

const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith("--")));
const asked = process.argv.slice(2).filter((a) => !a.startsWith("--"));
for (const flag of flags)
  if (!["--fix", "--all", "--allow", "--tight", "--update-baseline"].includes(flag)) {
    console.error(`Unknown option: ${flag}`);
    process.exit(2);
  }

const TEST = /(^|\/)(test|tests|__tests__|fixtures)\/|\.(test|spec)\.\w+$/;
const SHARED = /^packages\/(kit|ui)\/src\/(?!testing\/)/;
const PRODUCT = /^(packages\/web\/src|(library|plugins)\/[^/]+\/src\/web)\//;
const PAGE = /^(plugins\/[^/]+\/workbenches\/[^/]+)\/ui\//;

/** The surface whose rules a file outside the three groups below is held to. */
const surfaceOf = (path) =>
  /^packages\/kit-site\/|\.mdx?(#|$)/.test(path) ? "product" : "standalone";
/** Code without any of these draws nothing a rule could be about. */
const MARKUP = /<\/[a-z]|\/>|\bclassName\b|\bcssText\b|\.style\b|@keyframes/i;
const elsewhere = (path) => !SHARED.test(path) && !PRODUCT.test(path) && !PAGE.test(path);
const says = (kind) =>
  kind.startsWith(EXCUSED)
    ? `excused: ${HAND_KINDS[kind.slice(EXCUSED.length)]}`
    : (HAND_KINDS[kind] ?? "a problem named by a UI rule");
/** An excuse is counted like what it excuses, under a name of its own: a new one has to be agreed to. */
const asPlace = (hand) =>
  hand.reason === undefined ? hand : { ...hand, kind: `${EXCUSED}${hand.kind}` };
const EXCUSED = "excused-";
const COMMAND = "node scripts/check-ui-rules.mjs";
const WRITE =
  "Use the library's part; if a part or a prop is missing, put it into the library first, in a commit of its own. What has to stay says why on the line above it: ui-allow hand-<kind>: <reason>";

if (asked.length > 0) {
  checkSome(asked.map((path) => relative(root, resolve(path)).split(sep).join("/")));
  process.exit();
}

/** What an editor or an Agent asks right after writing: these files alone, in a second. */
function checkSome(paths) {
  const gone = paths.filter((path) => path.startsWith("..") || !existsSync(join(root, path)));
  if (gone.length > 0) {
    console.error(`No such file here: ${gone.join(", ")}`);
    process.exitCode = 2;
    return;
  }
  const { groups, left } = readSome(root, paths);
  for (const { why, paths } of left) console.log(`Not read: ${paths.join(", ")}: ${why}`);
  const files = groups.flatMap((g) => g.drawn);
  const held = JSON.parse(readFileSync(baselineFile, "utf8"));
  let failed = 0;
  for (const [surface, own] of Map.groupBy(files, ({ path }) =>
    PRODUCT.test(path)
      ? "product"
      : PAGE.test(path)
        ? path.endsWith(".tsx")
          ? "app-tsx"
          : pageSurface(files)
        : SHARED.test(path)
          ? "standalone"
          : surfaceOf(path),
  )) {
    const result = scan(own, { surface });
    const over = new Set(
      compare({ ...held, allowed: {} }, baselineOf([result])).over.map(
        (p) => `${p.path} ${p.line}`,
      ),
    );
    const findings = result.findings.filter(
      (f) => f.level === "advice" || over.has(`${f.path} ${f.lineText}`),
    );
    failed += findings.filter((f) => f.level !== "advice").length;
    for (const line of formatFindings(
      { ...result, surface, findings },
      { fix: `${COMMAND} --fix`, all: `${COMMAND} --all` },
    ))
      console.log(line);
  }
  const open = (groups) =>
    countHands(groups)
      .flatMap((g) => g.hands)
      .map(asPlace);
  const hands = open(groups);
  const began = whereItBegan(root);
  const then =
    began === undefined
      ? "in the last commit (where this branch began is not in this checkout)"
      : began.ahead === 0
        ? "in the last commit"
        : `where this branch left ${began.line} (${began.commit.slice(0, 10)})`;
  const base = began?.commit ?? "HEAD";
  const before = counted(open(readSome(root, paths, base).groups), (path) => path);
  const now = counted(hands, (path) => path);
  for (const [path, kinds] of Object.entries(now)) {
    console.log(`${path}, made by hand:`);
    for (const h of hands.filter((h) => h.path === path))
      console.log(
        `  ${h.line}  ${says(h.kind)} (${h.kind}): ${h.found}${h.beside ? `  → ${h.beside}` : ""}${h.reason ? `  (${h.reason})` : ""}`,
      );
    for (const [kind, n] of Object.entries(kinds)) {
      const was = before[path]?.[kind] ?? 0;
      if (n <= was) continue;
      failed++;
      console.log(`  More than ${then}: ${kind}, ${n} instead of ${was}`);
    }
  }
  for (const { path, line, kind } of countHands(groups).flatMap((g) => g.unused)) {
    failed++;
    console.log(`${path}:${line}  ui-allow ${kind} excuses nothing; take it out`);
  }
  if (hands.length > 0) console.log(WRITE);
  console.log(
    failed > 0 ? "Not good yet." : `Nothing more by hand than ${then}, in ${files.length} files.`,
  );
  process.exitCode = failed > 0 ? 1 : 0;
}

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
  for (const line of formatFindings(
    { ...result, surface, findings: [...problems, ...advice] },
    { fix: `${COMMAND} --fix`, all: `${COMMAND} --all` },
  ))
    console.log(`  ${line}`);
});

const skipped = results.flatMap((r) => r.skipped);
if (skipped.length > 0) console.log(`Not read: ${skipped.length}`);
for (const { path, why } of skipped) console.log(`  ${path}: ${NOT_READ[why]}`);

const cut = (line) => (line.length > 140 ? `${line.slice(0, 140)}…` : line);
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
  /^packages\/(ui|ui-gallery|landing|docs|kit-site)\/|(^|\/)(e2e|scripts|workbenches)\/|\.config\.\w+$|\.mdx?$/;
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
const total = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);
const moreOfOld = moreOld(old, oldLimits);
console.log(`Taken from the old component library: ${total(old)}, at most ${total(oldLimits)}`);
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

const limitsFile = join(root, "library/ui-rules/hand-limits.json");
const limits = JSON.parse(readFileSync(limitsFile, "utf8"));
const screens = readScreens(root);
/** Rules that ask what else a page has look around in one folder, as a page has no more. */
const others = Map.groupBy(
  screens.groups
    .flatMap((g) => g.drawn)
    .filter(({ path, text }) => elsewhere(path) && (path.endsWith(".css") || MARKUP.test(text))),
  ({ path }) => areaOf(path),
);
const counts = countHands(screens.groups);
const places = [
  ...counts
    .flatMap((g) => g.hands)
    // By name, above: a file of the app that is split or moved takes no more than before.
    .filter((h) => h.kind !== "before" || NOT_THE_APP.test(h.path))
    .map(asPlace),
  ...[...others.values()].flatMap((files) =>
    scan(files, { surface: surfaceOf(files[0].path) })
      .findings.filter((f) => f.level !== "advice")
      .map((f) => ({
        path: f.path.replace(/#\d+\.\w+$/, ""),
        line: f.line,
        kind: f.rule,
        found: f.found,
      })),
  ),
];
const sum = (areas) =>
  Object.values(areas)
    .flatMap((kinds) => Object.values(kinds))
    .reduce((all, n) => all + n, 0);
const areas = counted(places);
const more = Object.entries(areas).flatMap(([area, kinds]) =>
  Object.entries(kinds)
    .map(([kind, n]) => ({ area, kind, n, limit: limits[area]?.[kind] ?? 0 }))
    .filter(({ n, limit }) => n > limit),
);
const excuses = places.filter((p) => p.reason !== undefined);
const idle = counts.flatMap((g) => g.unused);
console.log(
  `\nMade by hand, and rules broken outside the product: ${sum(areas) - excuses.length} places and ${excuses.length} excused with a reason, at most ${sum(limits)} together`,
);
for (const p of excuses)
  console.log(`  excused ${p.path}:${p.line} ${p.kind.slice(EXCUSED.length)}: ${p.reason}`);
if (idle.length > 0) {
  console.log("Excuses for something by hand that excuse nothing; take the comment out:");
  for (const { path, line, kind } of idle) console.log(`  ${path}:${line} ${kind}`);
}
if (more.length > 0) {
  console.log(`More than before. ${WRITE}`);
  for (const { area, kind, n, limit } of more) {
    console.log(`  ${area}: ${says(kind)} (${kind}), ${n} instead of ${limit}`);
    const own = places.filter((p) => areaOf(p.path) === area && p.kind === kind);
    for (const p of own.slice(0, flags.has("--all") ? undefined : 12))
      console.log(`    ${p.path}:${p.line}  ${p.found.slice(0, 100)}`);
    if (own.length > 12 && !flags.has("--all"))
      console.log(`    and ${own.length - 12} more; which are yours: ${COMMAND} <your files>`);
  }
}
if (flags.has("--update-baseline")) {
  const lower = {};
  for (const [area, kinds] of Object.entries(limits))
    for (const [kind, limit] of Object.entries(kinds)) {
      const n = Math.min(limit, areas[area]?.[kind] ?? 0);
      if (n > 0) (lower[area] ??= {})[kind] = n;
    }
  writeFileSync(limitsFile, `${JSON.stringify(lower, null, 2)}\n`);
}
const room = [];
if (flags.has("--tight")) {
  // As they are now: with --update-baseline they were lowered just above.
  for (const [file, counts] of [
    [limitsFile, areas],
    [oldLimitsFile, old],
  ])
    room.push(...loose(JSON.parse(readFileSync(file, "utf8")), counts));
  if (room.length > 0) {
    const places = room.reduce((all, { limit, n }) => all + limit - n, 0);
    console.log(
      `Limits higher than what is there, with room for ${places} new places nobody would see. Lower them with ${COMMAND} --update-baseline and commit library/ui-rules:`,
    );
    for (const { name, limit, n } of room) console.log(`  ${name}: at most ${limit}, found ${n}`);
  }
}
let unseen = 0;
for (const file of [limitsFile, oldLimitsFile, baselineFile]) {
  const name = relative(root, file).split(sep).join("/");
  const rises = raised(root, name);
  if (rises === undefined) {
    console.log(
      `Raised numbers in ${name}: unknown, this checkout has no history to compare with.`,
    );
    // A check that cannot see is no check: on CI the checkout has to bring the history.
    if (process.env.CI) unseen++;
    continue;
  }
  const open = rises.filter(({ reason }) => reason === undefined);
  unseen += open.length;
  for (const [reason, own] of Map.groupBy(rises, (r) => r.reason ?? ""))
    if (reason !== "") {
      console.log(`Raised with a reason: ${reason}`);
      for (const { name: of, from, to, commit } of own)
        console.log(`  ${cut(of)}: ${from} to ${to}, ${commit.slice(0, 10)}`);
    }
  if (open.length > 0) {
    console.log(
      `Raised in ${name}, and nobody agreed. Do without it; or have whoever keeps the limits read the reason, and write it into the commit message as a line "Limits: <reason>":`,
    );
    for (const { name: of, from, to, commit } of open)
      console.log(
        `  ${cut(of)}: ${to} instead of ${from}, ${commit?.slice(0, 10) ?? "not committed"}`,
      );
  }
}
console.log(`Not read, of ${screens.listed} files:`);
for (const { why, paths } of screens.left) console.log(`  ${paths.length}: ${why}`);
if (screens.unknown.length > 0)
  console.log(
    `A kind of file nobody has decided about; put it into scripts/lib/kit-use.mjs: ${screens.unknown.join(", ")}`,
  );
process.exitCode =
  failed +
    unlisted.length +
    stale.length +
    unused.length +
    more.length +
    moreOfOld.length +
    idle.length +
    room.length +
    unseen +
    screens.unknown.length >
  0
    ? 1
    : 0;
