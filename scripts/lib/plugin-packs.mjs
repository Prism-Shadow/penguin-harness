/**
 * The packs of the builtin plugins, one per plugin, each kept with what it was made from: the
 * tarball `pnpm pack` made of a plugin's own build, so that a change to one plugin builds one
 * plugin.
 *
 * WHAT NAMES A PACK. Every file of the plugin's own directory but what its build writes, the
 * repository's scripts, its root manifest, settings and licence, which `pnpm pack` reads, and what
 * is true of the build (Node, release tag, declarations or none), by content and never by date.
 *
 * WHAT IS CHECKED WHEN ONE IS TAKEN. A plugin's build also reads other packages, and which files
 * of theirs is known only once it ran. The pack records them, and each has to be as it was:
 *   - what its table and its docs were generated from (table-runs.mjs records it exactly);
 *   - every file its bundle read of other packages, built ones by the bundle's metafile and their
 *     sources by its source maps, with the directories a source was found in, where a new file
 *     could be found first, and the manifests and compiler settings that say how each is read;
 *   - the third-party packages that the plugin and the packages it read from resolve to in the
 *     lockfile pnpm installed from.
 * The tarball is compared with its own integrity too. A pack that is not wholly known to come from
 * the sources as they are serves the build that made it and is not kept: when something changed
 * meanwhile, when a file of its `dist/` is in no metafile, or when it bundled a package's built
 * files and those are older than its sources (a source map holds the text a file was built from).
 *
 * WHAT FAILS THE BUILD. A tarball that may lack a file of the plugin's build, because another build
 * in the same checkout took it away and wrote it again: it is good for nobody, not even once.
 *
 * TWO PACKS OF THE SAME CONTENT are the same pack to whoever installs them (`content`), though pnpm
 * lists a package's workspace dependencies in another order every time.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { readPnpmLock } from "./locked-prefix.mjs";
import { integrityOf } from "./offline-archives.mjs";
import { currentRuns, pluginTablesCurrent } from "./table-runs.mjs";
import { changedAnswer, directoryAnswer, fileAnswer, INSTALLED } from "./traced-reads.mjs";

const RECORD = "pack.json";
/** How many packs of one plugin stay, and for how long one may be in another build's hands. */
const KEPT_PACKS = 3;
const IN_USE_MS = 60 * 60_000;
/** What a plugin's build writes in its directory (.gitignore lists the same). */
const BUILT = new Set(["ifaces.json", "cli-ifaces.json", "docs", "dist", "vendor"]);
/** That, and what its tests and Cargo write. */
const OUTPUTS = new Set([...BUILT, "coverage", "native/target"]);

/** Files of the root that `pnpm pack` reads, or copies into a package that has no such file. */
const ROOT_FILES = /^(licen[cs]e(\..*)?|package\.json|pnpm-workspace\.yaml|\.npmrc)$/i;

/** A file of a package under some `node_modules`: the package's name, and its path in there. */
const COPY = /(?:^|.*\/)node_modules\/((?:@[^/]+\/)?[^/]+)\/(.+)$/;

const posix = (p) => p.split(path.sep).join("/");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readJson = async (file) => JSON.parse(await fsp.readFile(file, "utf8"));

/** Files under `dir`, as sorted relative posix paths; `skip(rel)` leaves out a file or a directory. */
export async function filesUnder(dir, skip = () => false, prefix = "") {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const rel = prefix + e.name;
    if (e.name === "node_modules" || skip(rel)) continue;
    if (e.isDirectory()) out.push(...(await filesUnder(path.join(dir, e.name), skip, `${rel}/`)));
    else if (e.isFile()) out.push(rel);
  }
  return out.sort();
}

async function hashOf(dir, skip) {
  const h = createHash("sha256");
  for (const rel of await filesUnder(dir, skip)) {
    h.update(`${rel}\0${sha256(await fsp.readFile(path.join(dir, rel)))}\0`);
  }
  return h.digest("hex");
}

/** The workspace: its lockfile, and the lockfile key and version of each of its packages by name. */
function workspaceOf(root) {
  // What gets bundled is what is installed; a lockfile edited since says nothing about that.
  const lock = readPnpmLock(
    root,
    fs.existsSync(path.join(root, INSTALLED)) ? INSTALLED : undefined,
  );
  const importers = new Map();
  const versions = new Map();
  for (const importer of Object.keys(lock.importers ?? {})) {
    const manifest = path.join(root, importer, "package.json");
    if (importer === "." || !fs.existsSync(manifest)) continue;
    const { name, version } = JSON.parse(fs.readFileSync(manifest, "utf8"));
    importers.set(name, importer);
    versions.set(name, version);
  }
  return { lock, importers, versions };
}

/** The hash of every third-party package `importers` resolve to in `lock`, transitively. */
function lockedHash(lock, importers) {
  const found = new Map();
  const queue = [];
  for (const importer of importers) {
    const { dependencies, devDependencies, optionalDependencies } =
      lock.importers?.[importer] ?? {};
    const all = { ...dependencies, ...devDependencies, ...optionalDependencies };
    for (const [name, { version }] of Object.entries(all)) queue.push([name, version]);
  }
  for (const [name, version] of queue) {
    // A workspace package counts by its files that were read, and as an importer of its own.
    if (/^(link|file):/.test(version)) continue;
    // An aliased package is recorded under its own name, inside the version.
    const id = lock.snapshots?.[version] ? version : `${name}@${version}`;
    if (found.has(id)) continue;
    const { dependencies, optionalDependencies } = lock.snapshots?.[id] ?? {};
    found.set(id, lock.packages?.[id.replace(/\(.*$/, "")]?.resolution?.integrity ?? "");
    queue.push(...Object.entries({ ...dependencies, ...optionalDependencies }));
  }
  return sha256(JSON.stringify([...found].sort()));
}

/** The hash of the declarations the workspace packages `importer` links hold, transitively. */
async function declarationsHash(root, lock, importer) {
  const seen = new Set([importer]);
  const h = createHash("sha256");
  for (const at of seen) {
    const { dependencies, devDependencies } = lock.importers?.[at] ?? {};
    for (const { version } of Object.values({ ...dependencies, ...devDependencies })) {
      const [, how, to] = /^(link|file):([^(]*)/.exec(version) ?? [];
      if (how) seen.add(path.posix.normalize(how === "link" ? `${at}/${to}` : to));
    }
    if (at === importer) continue;
    const code = (rel) => /\.\w+$/.test(rel) && !/\.d\.[cm]?ts$/.test(rel);
    h.update(`${at} ${await hashOf(path.join(root, at, "dist"), code)}\0`);
  }
  return h.digest("hex");
}

/**
 * What the bundles in `dir`'s `dist/` were made of: `inputs`, the files esbuild read, by its
 * metafiles, and `sources`, path → the text it was built from, by the source maps, which see
 * through a package's built files to the sources of those. `untold` is a built file that no
 * metafile names.
 */
async function bundled(dir) {
  const dist = path.join(dir, "dist");
  const inputs = new Set();
  const sources = new Map();
  const code = [];
  const outputs = new Set();
  for (const rel of await filesUnder(dist)) {
    const file = path.join(dist, rel);
    if (/^metafile-.*\.json$/.test(rel)) {
      const told = await readJson(file);
      for (const name of Object.keys(told.inputs)) inputs.add(path.resolve(dir, name));
      for (const name of Object.keys(told.outputs)) outputs.add(path.resolve(dir, name));
    } else if (rel.endsWith(".map")) {
      const map = await readJson(file);
      const from = path.resolve(path.dirname(file), map.sourceRoot ?? "");
      for (const [i, name] of map.sources.entries()) {
        if (name !== null) sources.set(path.resolve(from, name), map.sourcesContent?.[i]);
      }
    } else if (/\.[cm]?js$/.test(rel)) {
      code.push(file);
    }
  }
  return { inputs, sources, untold: code.find((file) => !outputs.has(file)) };
}

/** The settings a `tsconfig.json` extends, transitively, itself first. */
function settingsOf(file, found = new Set()) {
  if (found.has(file)) return found;
  found.add(file);
  if (!fs.existsSync(file)) return found;
  const [, value = ""] =
    /"extends"\s*:\s*("[^"]*"|\[[^\]]*\])/.exec(fs.readFileSync(file, "utf8")) ?? [];
  for (const [, name] of value.matchAll(/"(\.[^"]*)"/g)) {
    const next = path.resolve(path.dirname(file), name);
    settingsOf(next.endsWith(".json") ? next : `${next}.json`, found);
  }
  return found;
}

/**
 * What the build that just ran in `dir` read outside it: `{ answers, importers }`, or `{ unknown }`,
 * saying why, when that is not all known or not all of it is as it was read.
 */
async function readsOf(root, dir, { importers }) {
  const own = `${posix(path.relative(root, dir))}/`;
  const answers = { files: {}, kinds: {}, lists: {}, sources: {}, links: {} };
  let unknown = null;
  const add = (question, rel, answer) => {
    if (`${rel}/`.startsWith(own) || rel === INSTALLED) return;
    if (rel in answers[question] && answers[question][rel] !== answer) unknown = `${rel} changed`;
    answers[question][rel] = answer;
  };
  if (!pluginTablesCurrent(dir, root)) return { unknown: "what its tables were made from" };
  for (const run of currentRuns(dir, root)) {
    for (const question of Object.keys(answers)) {
      for (const [rel, answer] of Object.entries(run[question])) add(question, rel, answer);
    }
  }
  const real = fs.realpathSync(root);
  // pnpm's store holds third-party packages, which the lockfile says all about, and a copy
  // (`@file+`) of each workspace package others depend on, whose sources are the package's own.
  const thirdParty = (rel) => /(^|\/)node_modules\/\.pnpm\/(?![^/]*@file\+)/.test(rel);
  const { inputs, sources, untold } = await bundled(dir);
  if (untold) return { unknown: `what ${posix(path.relative(dir, untold))} was bundled from` };
  for (const [file, text] of sources) {
    const [, name, inside] = COPY.exec(posix(file)) ?? [];
    const home = importers.has(name) ? path.join(real, importers.get(name), inside) : file;
    const rel = posix(path.relative(real, fs.existsSync(home) ? fs.realpathSync(home) : home));
    if (thirdParty(rel) || `${rel}/`.startsWith(own)) continue;
    const now = fs.existsSync(home) ? fs.readFileSync(home) : null;
    if (now?.toString("utf8") !== text) return { unknown: `the build of ${rel} it bundles` };
    add("files", rel, fileAnswer(home));
    for (const found of [path.dirname(home), path.dirname(path.dirname(home))]) {
      add("lists", posix(path.relative(real, found)) || ".", directoryAnswer(found));
    }
  }
  // The nearest manifest and compiler settings above a file say how esbuild reads it.
  const asked = new Set();
  const ruled = (from) => {
    for (const name of ["package.json", "tsconfig.json"]) {
      for (
        let at = from;
        at.startsWith(real) && !asked.has(`${at}/${name}`);
        at = path.dirname(at)
      ) {
        asked.add(`${at}/${name}`);
        const files =
          name === "tsconfig.json" ? settingsOf(path.join(at, name)) : [path.join(at, name)];
        for (const file of files) add("files", posix(path.relative(real, file)), fileAnswer(file));
        if (fs.existsSync(path.join(at, name))) break;
      }
    }
  };
  for (const name of await fsp.readdir(dir)) {
    if (!/^tsconfig.*\.json$/.test(name)) continue;
    for (const file of settingsOf(path.join(fs.realpathSync(dir), name))) {
      add("files", posix(path.relative(real, file)), fileAnswer(file));
    }
  }
  for (const file of inputs) {
    // What is no file, a module left empty say, has nothing to compare.
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
    const rel = posix(path.relative(real, fs.realpathSync(file)));
    if (thirdParty(rel)) continue;
    add("files", rel, fileAnswer(file));
    ruled(path.dirname(fs.realpathSync(file)));
  }
  if (unknown !== null) return { unknown };
  const from = new Set([own.slice(0, -1), "."]);
  const keys = [...importers.values()];
  for (const rel of Object.keys(answers.files)) {
    const importer =
      importers.get(COPY.exec(rel)?.[1]) ?? keys.find((k) => rel.startsWith(`${k}/`));
    if (importer !== undefined) from.add(importer);
  }
  return { answers, importers: [...from].sort() };
}

/** A record of what a bundle was made from. It is never packed. */
const METAFILE = /^dist\/metafile-.*\.json$/;

/**
 * The files a plugin's build wrote, each with what changes when it is written or replaced. A
 * metafile has its hash: no tarball could say that one written again is still the same.
 */
async function builtFiles(dir) {
  const out = new Map();
  for (const rel of await filesUnder(dir, (at) => !BUILT.has(at.split("/")[0]))) {
    if (METAFILE.test(rel)) {
      const bytes = await fsp.readFile(path.join(dir, rel)).catch(() => null);
      out.set(rel, bytes && sha256(bytes));
      continue;
    }
    const stat = await fsp.stat(path.join(dir, rel), { bigint: true }).catch(() => null);
    out.set(rel, stat && [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(" "));
  }
  return out;
}

/** A file that the plugin in `dir` has by its manifest or a metafile, and that is not in `built`. */
async function missingFile(dir, built) {
  const { main, exports: entries } = await readJson(path.join(dir, "package.json"));
  const wanted = [main, entries?.["."]?.import].filter((file) => typeof file === "string");
  for (const rel of built.keys()) {
    if (!METAFILE.test(rel)) continue;
    wanted.push(...Object.keys((await readJson(path.join(dir, rel))).outputs));
  }
  return wanted.map((file) => path.posix.normalize(file)).find((file) => !built.has(file));
}

/**
 * A file of the plugin in `dir` that was not there, the same, all the while its tarball was made:
 * `before` is `builtFiles` from before that. One that `prepack` wrote again is in the tarball.
 */
async function tornFile(dir, before, packed) {
  const after = await builtFiles(dir);
  for (const rel of after.keys()) if (!before.has(rel)) return rel;
  for (const [rel, stamp] of before) {
    if (stamp !== null && after.get(rel) === stamp) continue;
    const now = await fsp.readFile(path.join(dir, rel)).catch(() => null);
    if (now === null || packed.get(`package/${rel}`) !== sha256(now)) return rel;
  }
  return undefined;
}

/**
 * What the tarball `packed` unpacks to: `files`, path → hash, and `content`, the hash of it all, in
 * whatever order its manifest lists packages.
 */
async function unpacked(packed) {
  // `tar` is the server's dependency, the root declares none.
  const server = path.join(import.meta.dirname, "..", "..", "packages", "server", "package.json");
  const tar = createRequire(server)("tar");
  const entries = [];
  const files = new Map();
  for await (const entry of tar.entries(packed)) {
    let bytes = await entry.bytes();
    files.set(entry.path, sha256(bytes));
    if (entry.path === "package/package.json") {
      const manifest = JSON.parse(Buffer.from(bytes).toString("utf8"));
      for (const kind of Object.keys(manifest).filter((k) => /dependencies$/i.test(k))) {
        const names = Object.keys(manifest[kind]).sort();
        manifest[kind] = Object.fromEntries(names.map((name) => [name, manifest[kind][name]]));
      }
      bytes = Buffer.from(JSON.stringify(manifest));
    }
    entries.push([entry.path, entry.type, entry.mode, entry.linkpath ?? "", sha256(bytes)]);
  }
  return { files, content: sha256(JSON.stringify(entries.sort(([a], [b]) => (a < b ? -1 : 1)))) };
}

/**
 * The packs of the plugins of `root`, kept in `store`. `facts` are strings that change what a build
 * writes; `typed` says whether packages are built with declarations, `build(plugins)` builds the
 * given plugins together and `pack(plugin, into)` resolves to the tarball it wrote into `into`. A
 * plugin is `{ name, version, dir }`, a pack `{ name, version, file, content, reads, dir }`, where
 * `dir` also holds the plugin's `package.json` and the `ifaces.json` of its build, and
 * `reads.unknown` says why a pack was not kept.
 */
export function pluginPacks({ root, store, facts, typed, build, pack, parallel }) {
  /** The directory of each plugin's pack, by everything known before a build. */
  async function places(plugins, { versions }) {
    const scripts = await hashOf(path.join(root, "scripts"), (rel) => rel === "test");
    const top = (await fsp.readdir(root))
      .filter((name) => ROOT_FILES.test(name))
      .sort()
      .map((name) => [name, fileAnswer(path.join(root, name))]);
    return Promise.all(
      plugins.map(async ({ dir }) => {
        const own = await hashOf(dir, (rel) => OUTPUTS.has(rel));
        // `pnpm pack` writes the version of each workspace package the plugin names.
        const manifest = await readJson(path.join(dir, "package.json"));
        const named = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })
          .concat(Object.keys(manifest.peerDependencies ?? {}))
          .filter((name) => versions.has(name))
          .map((name) => `${name}@${versions.get(name)}`);
        const key = sha256(JSON.stringify([own, scripts, top, typed, facts, named.sort()]));
        return path.join(store, `${path.basename(dir)}-${key.slice(0, 16)}`);
      }),
    );
  }

  /** The pack in `dir`, or null when there is none or anything it was made from is different. */
  async function stored(dir, { lock }) {
    let record;
    try {
      record = await readJson(path.join(dir, RECORD));
      const file = path.join(dir, record.file);
      if (integrityOf(await fsp.readFile(file)) !== record.integrity) return null;
    } catch {
      return null;
    }
    const { reads, locked, declarations } = record;
    if (lockedHash(lock, reads.importers) !== locked) return null;
    if (typed && (await declarationsHash(root, lock, record.importer)) !== declarations)
      return null;
    if (changedAnswer(root, reads.answers) !== null) return null;
    return { ...record, dir, file: path.join(dir, record.file) };
  }

  async function make(plugin, workspace) {
    const dir = await fsp.mkdtemp(path.join(store, ".new-"));
    const whole = (rel, what) => {
      if (rel === undefined) return;
      throw new Error(
        `${plugin.name}: ${rel} ${what}. Does another build run in this checkout? ` +
          "Let it end, then build again.",
      );
    };
    const built = await builtFiles(plugin.dir);
    whole(await missingFile(plugin.dir, built), "is missing after the build");
    const file = await pack(plugin, dir);
    for (const name of ["package.json", "ifaces.json"]) {
      const from = path.join(plugin.dir, name);
      if (fs.existsSync(from)) await fsp.copyFile(from, path.join(dir, name));
    }
    const importer = posix(path.relative(root, plugin.dir));
    const packed = await fsp.readFile(file);
    const { files, content } = await unpacked(packed);
    whole(await tornFile(plugin.dir, built, files), "changed while it was packed");
    const reads = await readsOf(root, plugin.dir, workspace);
    const record = {
      name: plugin.name,
      version: plugin.version,
      importer,
      file: path.basename(file),
      integrity: integrityOf(packed),
      content,
      reads,
      locked: reads.unknown ? null : lockedHash(workspace.lock, reads.importers),
      declarations: typed ? await declarationsHash(root, workspace.lock, importer) : null,
    };
    await fsp.writeFile(path.join(dir, RECORD), JSON.stringify(record));
    return { ...record, dir, file };
  }

  return {
    /** The kept pack of each of `plugins`, null where there is none to take. */
    async kept(plugins) {
      const workspace = workspaceOf(root);
      const dirs = await places(plugins, workspace);
      return Promise.all(dirs.map((dir) => stored(dir, workspace)));
    },
    /** The pack of each of `plugins`, those `kept` lacks built together and packed a few at a time. */
    async all(plugins, kept) {
      const packs = [...kept];
      const missing = plugins.flatMap((plugin, i) => (packs[i] ? [] : [{ plugin, i }]));
      if (missing.length === 0) return packs;
      const before = await places(plugins, workspaceOf(root));
      await build(missing.map(({ plugin }) => plugin));
      await fsp.mkdir(store, { recursive: true });
      const workspace = workspaceOf(root);
      const queue = [...missing];
      const worker = async () => {
        for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
          packs[next.i] = await make(next.plugin, workspace);
        }
      };
      await Promise.all(Array.from({ length: Math.min(missing.length, parallel) }, worker));
      const after = await places(plugins, workspaceOf(root));
      for (const { i } of missing) {
        if (after[i] !== before[i]) packs[i].reads = { unknown: "its own files changed" };
        if (packs[i].reads.unknown) continue;
        const file = path.join(after[i], path.basename(packs[i].file));
        await fsp.rm(after[i], { recursive: true, force: true });
        await fsp.rename(packs[i].dir, after[i]);
        packs[i] = { ...packs[i], dir: after[i], file };
      }
      return packs;
    },
    /** Notes that `packs` are in use, and removes what no build has used for a while. */
    async tidy(packs) {
      if (!fs.existsSync(store)) return;
      const used = new Set(packs.map((p) => path.basename(p.dir)));
      const now = new Date();
      for (const name of used) await fsp.utimes(path.join(store, name), now, now);
      const others = new Map();
      for (const name of await fsp.readdir(store)) {
        const { mtimeMs } = await fsp.stat(path.join(store, name));
        if (used.has(name) || now.getTime() - mtimeMs < IN_USE_MS) continue;
        const plugin = name.startsWith(".new-") ? name : name.replace(/-[0-9a-f]+$/, "");
        others.set(plugin, [...(others.get(plugin) ?? []), { name, mtimeMs }]);
      }
      for (const [plugin, old] of others) {
        old.sort((a, b) => b.mtimeMs - a.mtimeMs);
        for (const { name } of old.slice(plugin.startsWith(".new-") ? 0 : KEPT_PACKS - 1)) {
          await fsp.rm(path.join(store, name), { recursive: true, force: true });
        }
      }
    },
  };
}
