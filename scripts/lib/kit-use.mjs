/**
 * What is drawn by hand in this repository, for the limits of the UI rules
 * (scripts/check-ui-rules.mjs).
 *
 * It starts from every file git knows. A file is left out only by a line below that says why, and
 * whoever calls this prints those lines: a new folder is read without anybody adding it here.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { tsImport } from "tsx/esm/api";

const here = resolve(import.meta.dirname, "../..");
const load = (file) => tsImport(join(here, "library/ui-rules/src", file), import.meta.url);
const { HAND_KINDS, kitUse } = await load("kit-use.ts");
const { sampleOf, samples } = await load("samples.ts");
const { isLibrary } = await load("read/source.ts");
export { HAND_KINDS };

const NOT_READ = [
  [
    /^packages\/(ui|ui-gallery|landing|docs)\//,
    "the sites and their library, which stay as they are; what new screens still draw with penguin-ui is counted there",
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
  [/^library\/ui-rules\//, "the check itself, with an example of each fault"],
  [
    /^(packages\/desktop\/src\/start-window-page|packages\/server\/src\/hmr\/starting-page|library\/model\/src\/sign-in-page)\.generated\.ts$/,
    "written by packages/outer-pages/scripts/generate.mjs from the kit's own parts, whose source is read; generate.mjs --check fails when they are touched by hand",
  ],
  [/(^|\/)scripts\//, "programs that run in a terminal"],
  [/(^|\/)(vite|vitest|tsup|playwright)\.config\.\w+$/, "how a package is built"],
  [
    /^plugins\/browser-automation\/src\/server\/page-scripts\//,
    "scripts that read somebody else's page in the Agent's browser and draw nothing",
  ],
  [
    /^plugins\/use-bento-slides\/workbenches\/slides\/ui\/editor-look\.ts$/,
    "how Bento's own slide editor looks beside our page: somebody else's program, which no part of the kit is in",
  ],
  [
    /^packages\/desktop\/src\/title-bar\.ts$/,
    "the bar over a page that is not the Web App, such as an older server's: the shell writes it into that page, which has no kit",
  ],
];
const LIBRARY = "somebody else's library, kept as it came";

/** Kinds of files a screen may be in. */
const READ = new Set("ts tsx mts cts js jsx mjs cjs css html htm md mdx".split(" "));
/** Kinds no screen is in. One that is in neither list is named and fails the check. */
const NO_SCREEN = {
  "pictures, sound and fonts": "svg png webp jpg ico mp4 wav woff2",
  "data and settings":
    "json jsonl yml yaml toml txt csv lock plist conf example patch gitignore gitattributes dockerignore prettierignore gitkeep",
  "programs without a page": "sh ps1 cmd cs py rs tpl",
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
      if (isLibrary(file)) why = LIBRARY;
      else files.push(file);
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

/** Only these files, for whoever has just changed them; with `at`, as that commit has them. */
export function readSome(root, paths, at) {
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const left = [];
  const files = [];
  for (const path of paths) {
    let text;
    try {
      text =
        at === undefined ? readFileSync(join(root, path), "utf8") : git("show", `${at}:${path}`);
    } catch {
      // Not in that commit: the file is new.
      continue;
    }
    const why = whyNot(path) ?? (isLibrary({ path, text }) ? LIBRARY : null);
    if (why) left.push({ why, paths: [path] });
    else files.push({ path, text });
  }
  const kit = git("ls-files", "--cached", "--others", "--exclude-standard", "packages/kit/src");
  return { groups: grouped(files, kitOf(root, kit.split("\n"))), left };
}

const kitOf = (root, listed) =>
  libraryOf(
    "@prismshadow/penguin-kit",
    listed
      .filter((p) => /^packages\/kit\/src\/.*\.tsx?$/.test(p) && existsSync(join(root, p)))
      .map((p) => ({ text: readFileSync(join(root, p), "utf8") })),
  );

/** The page inside is what the kit's HtmlPreview shows: somebody's document, with its own margins. */
const SHOWS_A_PAGE = /^packages\/kit-site\/src\/examples\/html-preview-[\w-]+\.tsx$/;

function grouped(files, kit) {
  const GROUPS = [
    ["The kit's own insides", /^packages\/kit\/src\//, { ...kit, inside: true }],
    ["The kit's site: blocks, examples, pages", /^packages\/kit-site\//, kit],
    ["Workbench pages", /^plugins\/[^/]+\/workbenches\//, kit],
    ["Guides and documents people and Agents copy from", /\.mdx?$/, kit],
    ["The browser extension", /^packages\/browser-extension\//, kit],
    ["The app and everything else", /^/, kit],
  ];
  const by = Map.groupBy(files, ({ path }) => GROUPS.find(([, place]) => place.test(path)));
  return GROUPS.map((group) => {
    const [name, , library] = group;
    const own = by.get(group) ?? [];
    const drawn = own
      .filter(({ text }) => DRAWS.test(text))
      .flatMap((file) => [
        ...(/\.mdx?$/.test(file.path) ? [] : [file]),
        ...(SHOWS_A_PAGE.test(file.path) ? [] : samples(file)),
      ]);
    return { name, library, inside: library.inside === true, files: own, drawn };
  });
}

/** The kit's site names a demo after its file: `ItemImage` in item-image.tsx is no part of its own. */
const isNoDemo = ({ kind, path, found }) =>
  kind !== "twin" ||
  !/^packages\/kit-site\/src\/(blocks|cards|charts|examples)\//.test(path) ||
  basename(path, extname(path)).replaceAll("-", "") !== found.toLowerCase();

/**
 * Apps that an Agent wrote with the kit, shown whole: the Skill's finished examples and those on the home
 * page of the kit's site. An app brings the colours of its trade and draws its own pictures (the Skill's
 * design.md asks for both), so these are no findings there. For everything else they count as any screen.
 */
const AGENT_APPS = [
  "plugins/agent-development/skills/penguin-plugin/examples",
  "packages/kit-site/src/home/apps",
];
const OWN_LOOK = new Set(["color", "svg", "fixed-color"]);
export const agentAppsOf = (path) => AGENT_APPS.find((folder) => path.startsWith(`${folder}/`));
export const isOwnLook = (path, kind) => OWN_LOOK.has(kind) && agentAppsOf(path) !== undefined;

/** The surface whose rules a file outside the screens, the Workbench pages and the kit is held to. */
export const surfaceOf = (path) =>
  /^packages\/kit-site\/|\.mdx?(#|$)/.test(path) ? "product" : "standalone";

/** The groups of `readScreens` or `readSome` with what each draws by hand. */
export const countHands = (groups) =>
  groups.map(({ name, library, inside, files, drawn }) => {
    const { files: read, hands, unused } = kitUse(drawn, library);
    const sum = new Map(files.map(({ path }) => [path, { path, parts: 0, byHand: 0, plain: 0 }]));
    for (const file of read)
      for (const what of ["parts", "byHand", "plain"])
        sum.get(sampleOf(file.path))[what] += file[what];
    return {
      name,
      inside,
      files: [...sum.values()],
      unused: unused.map((u) => ({ ...u, path: sampleOf(u.path) })),
      hands: hands
        .filter(isNoDemo)
        .filter(({ path, kind }) => !isOwnLook(path, kind))
        .map((hand) => ({
          ...hand,
          path: sampleOf(hand.path),
          ...(hand.beside && { beside: hand.beside.replace(/#\d+\.\w+(?=:)/g, "") }),
        })),
    };
  });

/**
 * The folder a limit belongs to: a library, a plugin, a package, else the first two steps. What the
 * kit's site shows to be copied, and the apps Agents wrote, stand apart from what is around them.
 */
export const areaOf = (path) =>
  agentAppsOf(path) ??
  /^packages\/kit-site\/src\/(?:blocks|cards|charts|examples|content)(?=\/)/.exec(path)?.[0] ??
  path.split("/").slice(0, 2).join("/");

/**
 * How many of each kind a folder has: `{ "library/session": { box: 14 } }`. `places` are what is
 * made by hand without a reason, and the problems a rule finds outside the screens its baseline
 * holds.
 */
export function counted(places, by = areaOf) {
  const sums = {};
  for (const { path, kind } of places) {
    const own = (sums[by(path)] ??= {});
    own[kind] = (own[kind] ?? 0) + 1;
  }
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  return sorted(Object.fromEntries(Object.entries(sums).map(([k, kinds]) => [k, sorted(kinds)])));
}
