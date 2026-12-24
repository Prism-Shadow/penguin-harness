/**
 * What is drawn by hand in this repository, read once for the scan (scripts/scan-kit-use.mjs) and
 * for the limits of the UI rules (scripts/check-ui-rules.mjs).
 *
 * It starts from every file git knows. A file is left out only by a line below that says why, and
 * whoever calls this prints those lines: a new folder is read without anybody adding it here.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { tsImport } from "tsx/esm/api";

const here = resolve(import.meta.dirname, "../..");
const load = (file) => tsImport(join(here, "library/ui-rules/src", file), import.meta.url);
const { HAND_KINDS, kitUse } = await load("kit-use.ts");
const { sampleOf, samples } = await load("samples.ts");
const { leftOut } = await load("read/source.ts");
export { HAND_KINDS };

const NOT_READ = [
  [
    /^packages\/(ui|ui-gallery|landing|docs)\//,
    "the old side, stays until the migration (the owner, 2026-12-25); what new screens still draw with penguin-ui is counted there",
  ],
  [
    /(^|\/)(test|tests|__tests__|fixtures|testing|e2e)\/|\.(test|spec|bench)\.\w+$/,
    "tests and what they are tried on: no user sees it",
  ],
  [/^(changelog|rfcs|docs|patches)\//, "history and plans: nobody copies a screen from them"],
  [
    /^\.agents\/skills\/(?!penguin-|artspec-)/,
    "third-party skills for reviews, kept as they came; our own guides win over them",
  ],
  [/(^|\/)scripts\//, "programs that run in a terminal"],
];
const OWN = {
  library: "somebody else's library, kept as it came",
  picture: "a page a script takes a picture of",
  encoding: "not UTF-8 text",
};

/** Kinds of files a screen may be in. */
const READ = new Set("ts tsx mts cts js jsx mjs cjs css html htm md mdx".split(" "));
/** Kinds no screen is in. One that is in neither list is named and fails the check. */
const NO_SCREEN = {
  "pictures, sound and fonts": "svg png webp jpg ico mp4 wav woff2",
  "data and settings":
    "json jsonl yml yaml toml txt csv lock plist conf example patch gitignore gitattributes dockerignore prettierignore gitkeep",
  "programs without a page": "sh ps1 cmd py rs tpl",
  "the Windows installer, drawn by Windows": "nsh nsi",
  "files without an ending (licences, launchers, versions)": "",
};
const WHY = new Map(
  Object.entries(NO_SCREEN).flatMap(([why, kinds]) => kinds.split(" ").map((k) => [k, why])),
);

/** Something may be drawn here; the others need no parser. */
const DRAWS = /<\/?[A-Za-z!]|class|style|\{[^}]*:[^}]*\}|\[[^\]]+\]/i;

/** A library as its own sources show it: what it exports, and the names of its parts. */
function libraryOf(from, own) {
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
  return { from, components, slots, before: "@prismshadow/penguin-ui" };
}

/** Why a file is left out, or null; undefined for a kind of file nobody has decided about. */
function whyNot(path) {
  const kind = (extname(path) || /^\.\w+$/.exec(basename(path))?.[0] || "").slice(1).toLowerCase();
  const why = NOT_READ.find(([place]) => place.test(path))?.[1] ?? WHY.get(kind);
  return why ?? (READ.has(kind) ? null : undefined);
}

/**
 * The screens of the checkout at `root`, in groups that are held to the same: the files as they
 * are, and `drawn`, the ones that draw something with the screens written inside them as files of
 * their own. `left` names every file that is not read, by reason.
 */
export function readScreens(root = here) {
  const listed = execFileSync(
    "git",
    ["ls-files", "--deduplicate", "--cached", "--others", "--exclude-standard"],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  )
    .split("\n")
    .filter((p) => p !== "" && statSync(join(root, p), { throwIfNoEntry: false })?.isFile());
  const left = new Map();
  const unknown = [];
  const files = [];
  for (const path of listed) {
    let why = whyNot(path);
    if (why === undefined) unknown.push(path);
    if (why === null) {
      const file = { path, text: readFileSync(join(root, path), "utf8") };
      why = OWN[leftOut(file)];
      if (why === undefined) files.push(file);
    }
    if (why) left.set(why, [...(left.get(why) ?? []), path]);
  }
  return {
    listed: listed.length,
    groups: grouped(files, kitOf(root, listed)),
    left: [...left].map(([why, paths]) => ({ why, paths })),
    unknown,
  };
}

/** Only these files, for whoever has just changed them: what else there is stays unread. */
export function readSome(root, paths) {
  const left = [];
  const files = paths.flatMap((path) => {
    const why = whyNot(path) ?? null;
    const file = { path, text: readFileSync(join(root, path), "utf8") };
    const out = why ?? OWN[leftOut(file)];
    if (out !== undefined && out !== null) left.push({ why: out, paths: [path] });
    return out === undefined || out === null ? [file] : [];
  });
  const kit = execFileSync("git", ["ls-files", "packages/kit/src"], {
    cwd: root,
    encoding: "utf8",
  });
  return { groups: grouped(files, kitOf(root, kit.split("\n"))), left };
}

const kitOf = (root, listed) =>
  libraryOf(
    "@prismshadow/penguin-kit",
    listed
      .filter((p) => /^packages\/kit\/src\/.*\.tsx?$/.test(p) && !/\.test\./.test(p))
      .map((p) => ({ text: readFileSync(join(root, p), "utf8") })),
  );

function grouped(files, kit) {
  const GROUPS = [
    ["The kit's own insides", /^packages\/kit\/src\//, "product", { ...kit, inside: true }],
    ["The kit's site: blocks, examples, pages", /^packages\/kit-site\//, "product", kit],
    ["Workbench pages", /^plugins\/[^/]+\/workbenches\//, "app-tsx", kit],
    ["Guides and documents people and Agents copy from", /\.mdx?$/, "product", kit],
    ["The browser extension", /^packages\/browser-extension\//, "app-tsx", kit],
    ["The app and everything else", /^/, "product", kit],
  ];
  const by = Map.groupBy(files, ({ path }) => GROUPS.find(([, place]) => place.test(path)));
  return GROUPS.map((group) => {
    const [name, , surface, library] = group;
    const own = by.get(group) ?? [];
    const drawn = own
      .filter(({ text }) => DRAWS.test(text))
      .flatMap((file) => (/\.mdx?$/.test(file.path) ? samples(file) : [file, ...samples(file)]));
    return { name, surface, library, files: own, drawn };
  });
}

/** The groups of `readScreens` or `readSome` with what each draws by hand. */
export const countHands = (groups) =>
  groups.map(({ name, surface, library, files, drawn }) => {
    const { files: read, hands } = kitUse(drawn, library, surface);
    const sum = new Map(files.map(({ path }) => [path, { path, parts: 0, byHand: 0, plain: 0 }]));
    for (const file of read)
      for (const what of ["parts", "byHand", "plain"])
        sum.get(sampleOf(file.path))[what] += file[what];
    return {
      name,
      files: [...sum.values()],
      hands: hands.map((hand) => ({
        ...hand,
        path: sampleOf(hand.path),
        ...(hand.beside && { beside: hand.beside.replace(/#\d+\.\w+(?=:)/g, "") }),
      })),
    };
  });

/** The places of each file without a reason, by kind: `{ "library/…/a.tsx": { box: 2 } }`. */
export function openHands(groups) {
  const open = {};
  for (const hand of groups.flatMap((g) => g.hands)) {
    if (hand.reason !== undefined) continue;
    const kinds = (open[hand.path] ??= {});
    kinds[hand.kind] = (kinds[hand.kind] ?? 0) + 1;
  }
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  return sorted(Object.fromEntries(Object.entries(open).map(([p, kinds]) => [p, sorted(kinds)])));
}
