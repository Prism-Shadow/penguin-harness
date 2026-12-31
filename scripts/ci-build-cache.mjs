// The build cache of scripts/ci-build.mjs: what each package's build wrote, filed under a hash of
// everything that build reads. CI builds the workspace once per run and hands the entries to every
// job that needs them, and a run starts from the entries the last push to main left.
//
// Off unless PENGUIN_BUILD_CACHE names a directory: a local build, a release and the packaging
// jobs build as they always did.
//
// An entry is used only when its key is the one computed here from the checkout, so a job that
// finds none for a package builds the package. The key of a package covers
//   - every file of its own directory and of the packages it depends on, through every dependency
//     field and transitively, plus those a build reads with no package.json edge (READS);
//   - what every build runs with: the files at the root of the repository (the lockfile and the
//     shared configs among them), scripts/, Node's version, the system, and the environment
//     variables builds read (ENVIRONMENT);
//   - the git identity a build stamps into its output, unless the stamp is off.
// Too much in a key costs a build that was not needed; too little would test an old build. So a
// push to main builds every package it tests, whatever is filed, and replaces what pull requests
// start from; a nightly and a release take nothing from an earlier run (ci.yml).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { checkoutFacts } from "./build-git-stamp.mjs";

/** Part of every key: raise it when what an entry holds, or how it is restored, changes. */
const FORMAT = 3;

/** Root files no build reads. */
const NOT_READ_AT_ROOT = /^(?:CHANGELOG(?:\.zh)?|README(?:\.zh)?|AGENTS|CLAUDE)\.md$/;
/** The directories beside the packages that every build may read. */
const SHARED = /^scripts\/(?!test\/)/;
/** Files of single packages that the shared configs and scripts load into every build. */
const SHARED_FILES = [
  // tsup.library.ts reads the platform's imports from it.
  "packages/server/src/hmr/",
  // scripts/build-git-stamp.mjs.
  "packages/core/src/internal/git-facts.ts",
];

/**
 * What a package's build reads of other packages with no package.json edge to them, by the
 * package's directory. `*` ends a prefix; an entry's own dependencies count too.
 */
const READS = [
  // A library's types resolve through the sources of others it does not name: the root
  // tsconfig maps every library to its source. The toolchain builds alone, and core carries it.
  [/^library\/(?!toolchain$)/, ["library/*"]],
  // Compiled against the server's sources: their tsconfig extends the server's.
  [
    /^plugins\/(?:backup|browser-automation|storage|task-manager)$/,
    ["packages/server", "library/*"],
  ],
  // The docs the server carries describe the interfaces of every package, and the command graph's
  // scan runs over the whole workspace.
  [/^packages\/(?:server|cli)$/, ["packages/*", "library/*", "plugins/*"]],
  // The app bundles, and the desktop's, which carries every plugin.
  [
    /^packages\/(?:web|ui-gallery|kit-site|docs|landing|desktop|browser-extension)$/,
    ["packages/*", "library/*", "plugins/*"],
  ],
];

/** What a package's build reads outside every package, by path prefix. */
const READS_BESIDE = [
  // Their interface scan runs over the root tsconfig's projects.
  [/^packages\/(?:server|cli)$/, ["examples/"]],
  // The landing site shows the RFCs, the changelog and more: every file counts.
  [/^packages\/landing$/, [""]],
  // The kit's site carries the gallery's app, built from its sources.
  [/^packages\/(?:ui-gallery|kit-site)$/, ["assets/", "CHANGELOG"]],
];

/** Pages: what one reads outside every package is of no concern to a build that reads the page. */
const SITE = /^packages\/(?:landing|ui-gallery|kit-site)$/;

/** Environment variables a build may read. */
const ENVIRONMENT = /^(?:PENGUIN_|VITE_|BASE_PATH$|NODE_ENV$|NODE_OPTIONS$)/;
/** The cache's own variables, which no build reads. */
const OWN_VARIABLES = new Set(["PENGUIN_BUILD_CACHE", "PENGUIN_MUST_RUN"]);

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/** Every file of the checkout git does not ignore, with a hash of its present content. */
export function checkoutFiles(cwd) {
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const files = new Map();
  for (const line of git("ls-files", "-s", "-z").split("\0")) {
    const tab = line.indexOf("\t");
    if (tab > 0) files.set(line.slice(tab + 1), line.slice(0, tab));
  }
  // The index names what was checked out; a file changed since (a stamped version) or added
  // counts with what it holds now. Git lists a file here once its times or links change, and the
  // install links the packages' sources, so the content is hashed as git does and decides.
  const changed = [
    ...git("diff-files", "--name-only", "-z").split("\0"),
    ...git("ls-files", "-o", "--exclude-standard", "-z").split("\0"),
  ].filter(Boolean);
  for (const file of changed) {
    const path = join(cwd, file);
    if (!existsSync(path)) {
      files.set(file, "deleted");
      continue;
    }
    const content = readFileSync(path);
    const blob = createHash("sha1")
      .update(`blob ${content.length}\0`)
      .update(content)
      .digest("hex");
    if (files.get(file)?.split(" ")[1] !== blob) files.set(file, blob);
  }
  return files;
}

/**
 * The packages each package's build may read, itself included: everything reachable, so the
 * packages of a dependency cycle cover one another. `graph` maps a package to the packages it
 * depends on, `dirs` to its directory.
 */
export function buildReads({ graph, dirs }) {
  const byDir = new Map([...dirs].map(([name, dir]) => [dir, name]));
  const direct = new Map();
  for (const [name, dir] of dirs) {
    const found = new Set(graph.get(name) ?? []);
    for (const [pattern, targets] of READS) {
      if (!pattern.test(dir)) continue;
      for (const target of targets) {
        for (const [other, otherName] of byDir) {
          const read = target.endsWith("*")
            ? other.startsWith(target.slice(0, -1))
            : other === target;
          if (read) found.add(otherName);
        }
      }
    }
    direct.set(name, found);
  }
  const reads = new Map();
  for (const name of dirs.keys()) {
    const seen = new Set();
    const queue = [name];
    while (queue.length > 0) {
      const next = queue.pop();
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(...(direct.get(next) ?? []));
    }
    reads.set(name, seen);
  }
  return reads;
}

/**
 * The key of every package. `graph` maps a package to the packages it depends on, `dirs` to its
 * directory, `files` a path to its content's hash, `salt` is what every build shares.
 */
export function buildKeys({ graph, dirs, files, salt }) {
  const byDir = new Map([...dirs].map(([name, dir]) => [dir, name]));
  const common = [];
  const own = new Map([...dirs.keys()].map((name) => [name, []]));
  const lines = [];
  for (const [file, hash] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const line = `${hash} ${file}`;
    const isRoot = !file.includes("/");
    if (
      (isRoot && !NOT_READ_AT_ROOT.test(file)) ||
      SHARED.test(file) ||
      SHARED_FILES.some((shared) => file.startsWith(shared))
    ) {
      common.push(line);
    }
    // npm packaging copies the root's LICENSE into the packages it packs; no build reads it.
    const owner = byDir.get(file.split("/").slice(0, 2).join("/"));
    lines.push([file, line]);
    if (owner !== undefined && !/^packages\/[^/]+\/LICENSE$/.test(file)) own.get(owner).push(line);
  }
  const commonHash = sha256(JSON.stringify([FORMAT, salt, common]));
  const ownHash = new Map([...own].map(([name, lines]) => [name, sha256(lines.join("\n"))]));

  const keys = new Map();
  for (const [name, read] of buildReads({ graph, dirs })) {
    const contents = [...read].sort().map((n) => [n, ownHash.get(n)]);
    const readers = [...read].map((n) => dirs.get(n)).filter((dir) => !SITE.test(dir));
    const prefixes = READS_BESIDE.filter(([pattern]) =>
      [dirs.get(name), ...readers].some((dir) => pattern.test(dir)),
    ).flatMap(([, found]) => found);
    const outside = lines
      .filter(([file]) => prefixes.some((prefix) => file.startsWith(prefix)))
      .map(([, line]) => line);
    keys.set(name, sha256(JSON.stringify([commonHash, name, contents, outside])));
  }
  return keys;
}

/** What every build of this process runs with, besides files. */
export function buildSalt(env = process.env) {
  return {
    node: process.version,
    // Not the processor: the builds are JavaScript. ARM and x64 runners wrote the same 8,256 files,
    // and without declarations differed no more than two x64 builds do, in how core is cut into
    // chunks (2026-12-30). A build that compiles for its host belongs in its own workflow.
    platform: process.platform,
    env: Object.keys(env)
      .filter((name) => ENVIRONMENT.test(name) && !OWN_VARIABLES.has(name))
      .sort()
      .map((name) => [name, env[name]]),
    stamp: env.PENGUIN_BUILD_GIT_STAMP === "0" ? null : checkoutFacts(),
  };
}

const entryFile = (cache, dir, key) => join(cache, `${dir.replaceAll("/", "+")}-${key}.tar`);
/** What git ignores and no build wrote: installed packages, and what tests and servers left. */
const NOT_BUILT = /(?:^|\/)(?:node_modules|coverage|test-results|\.data)\//;
/**
 * The part of a path outside a build's `dist/`. A `node_modules` inside it is the build's own: the
 * declarations a Workbench page is checked against, or the modules the desktop app packs.
 */
const beforeDist = (file) => file.replace(/(^|\/)dist\/.*$/s, "$1");
const ignored = (cwd, dir) =>
  execFileSync("git", ["ls-files", "-o", "-i", "--exclude-standard", "-z", "--", dir], {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  })
    .split("\0")
    .filter(
      // Local environment files must never enter an archive or be removed during restore.
      (file) => file && !NOT_BUILT.test(beforeDist(file)) && !/(?:^|\/)\.env(?:[./]|$)/i.test(file),
    );

/** Puts back what a build of `dir` wrote; false when the cache has no entry under `key`. */
export function restoreBuild({ cwd, cache, dir, key }) {
  const entry = entryFile(cache, dir, key);
  if (!existsSync(entry)) return false;
  // Nothing an earlier build left may stay beside what the entry holds.
  for (const file of ignored(cwd, dir)) rmSync(join(cwd, file), { force: true });
  execFileSync("tar", ["-xf", entry, "-C", cwd], { stdio: ["ignore", "ignore", "inherit"] });
  return true;
}

/** Files what the build of `dir` wrote: the files under it that git ignores. */
export function storeBuild({ cwd, cache, dir, key }) {
  mkdirSync(cache, { recursive: true });
  const list = join(cache, `${dir.replaceAll("/", "+")}.files`);
  const entry = entryFile(cache, dir, key);
  writeFileSync(list, ignored(cwd, dir).join("\0"));
  execFileSync("tar", ["-cf", `${entry}.part`, "-C", cwd, "--null", "-T", list], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  rmSync(list);
  renameSync(`${entry}.part`, entry);
}

/** Drops every entry whose key is not among `keys`. */
export function pruneBuilds({ cache, keys }) {
  if (!existsSync(cache)) return;
  for (const file of readdirSync(cache)) {
    if (!keys.has(/-([0-9a-f]{64})\.tar$/.exec(file)?.[1])) rmSync(join(cache, file));
  }
}
