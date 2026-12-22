/**
 * The packs of the builtin plugins, one per plugin, each kept with what it was made from: the
 * tarball `pnpm pack` made of a plugin's own build, so that a change to one plugin builds one
 * plugin.
 *
 * WHAT NAMES A PACK. Every file of the plugin's own directory but what its build writes, the
 * repository's scripts, and what is true of the build (release tag, declarations or none), by
 * content and never by date.
 *
 * WHAT IS CHECKED WHEN ONE IS TAKEN. A plugin's build also reads other packages, and which files
 * of theirs is known only once it ran. The pack records them, and each has to be as it was:
 *   - what its table and its docs were generated from (table-runs.mjs records it exactly);
 *   - what its bundle holds of other packages, by the bundle's source maps and metafile, with the
 *     directories a source was found in, where a new file could be found first;
 *   - the third-party packages that the plugin and the packages it read from resolve to in the
 *     lockfile pnpm installed from.
 * The tarball is compared with its own integrity too. A pack that is not wholly known to come from
 * the sources as they are serves the build that made it and is not kept: when something changed
 * meanwhile, or when it bundled a package's built files and those are older than its sources (a
 * source map holds the text a file was built from).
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
/** What a plugin's build writes in its directory (.gitignore lists the same), and its tests. */
const OUTPUTS = new Set(["ifaces.json", "cli-ifaces.json", "docs", "dist", "vendor", "coverage"]);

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
 * What the bundles in `dir`'s `dist/` were made of: `inputs`, the files esbuild read, where the
 * bundle has a metafile, and `sources`, path → the text it was built from, by the source maps,
 * which see through a package's built files to the sources of those.
 */
async function bundled(dir) {
  const dist = path.join(dir, "dist");
  const inputs = new Set();
  const sources = new Map();
  let metafile = false;
  for (const rel of await filesUnder(dist)) {
    const file = path.join(dist, rel);
    if (/^metafile-.*\.json$/.test(rel)) {
      metafile = true;
      for (const name of Object.keys((await readJson(file)).inputs)) {
        inputs.add(path.resolve(dir, name));
      }
    } else if (rel.endsWith(".map")) {
      const map = await readJson(file);
      const from = path.resolve(path.dirname(file), map.sourceRoot ?? "");
      for (const [i, name] of map.sources.entries()) {
        if (name !== null) sources.set(path.resolve(from, name), map.sourcesContent?.[i]);
      }
    }
  }
  return { inputs, sources, metafile };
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
  const { inputs, sources, metafile } = await bundled(dir);
  for (const [file, text] of sources) {
    const [, name, inside] = COPY.exec(posix(file)) ?? [];
    const home = importers.has(name) ? path.join(real, importers.get(name), inside) : file;
    const rel = posix(path.relative(real, fs.existsSync(home) ? fs.realpathSync(home) : home));
    if (thirdParty(rel) || `${rel}/`.startsWith(own)) continue;
    const now = fs.existsSync(home) ? fs.readFileSync(home) : null;
    // A build's own stamp is in no source; only a metafile names the built file that holds it.
    if (now?.toString("utf8") !== text || (!metafile && text?.includes("__PENGUIN_BUILD_"))) {
      return { unknown: `the build of ${rel} it bundles` };
    }
    add("files", rel, fileAnswer(home));
    for (const found of [path.dirname(home), path.dirname(path.dirname(home))]) {
      add("lists", posix(path.relative(real, found)) || ".", directoryAnswer(found));
    }
  }
  for (const file of inputs) {
    // What is no file, a module left empty say, has nothing to compare.
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
    const rel = posix(path.relative(real, fs.realpathSync(file)));
    if (!thirdParty(rel)) add("files", rel, fileAnswer(file));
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

/** The hash of what the tarball `packed` unpacks to, in whatever order its manifest lists packages. */
async function contentOf(packed) {
  // `tar` is the server's dependency, the root declares none.
  const server = path.join(import.meta.dirname, "..", "..", "packages", "server", "package.json");
  const tar = createRequire(server)("tar");
  const entries = [];
  for await (const entry of tar.entries(packed)) {
    let bytes = await entry.bytes();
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
  return sha256(JSON.stringify(entries.sort(([a], [b]) => (a < b ? -1 : 1))));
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
    return Promise.all(
      plugins.map(async ({ dir }) => {
        const own = await hashOf(dir, (rel) => OUTPUTS.has(rel));
        // `pnpm pack` writes the version of each workspace package the plugin names.
        const manifest = await readJson(path.join(dir, "package.json"));
        const named = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })
          .concat(Object.keys(manifest.peerDependencies ?? {}))
          .filter((name) => versions.has(name))
          .map((name) => `${name}@${versions.get(name)}`);
        const key = sha256(JSON.stringify([own, scripts, typed, facts, named.sort()]));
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
    const file = await pack(plugin, dir);
    for (const name of ["package.json", "ifaces.json"]) {
      const from = path.join(plugin.dir, name);
      if (fs.existsSync(from)) await fsp.copyFile(from, path.join(dir, name));
    }
    const importer = posix(path.relative(root, plugin.dir));
    const packed = await fsp.readFile(file);
    const reads = await readsOf(root, plugin.dir, workspace);
    const record = {
      name: plugin.name,
      version: plugin.version,
      importer,
      file: path.basename(file),
      integrity: integrityOf(packed),
      content: await contentOf(packed),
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
