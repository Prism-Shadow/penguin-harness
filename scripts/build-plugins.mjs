/**
 * The builtin plugins, shipped as the npm packages they are: every `plugins/*` package with
 * a code entry is built by its own `build` script, packed by
 * `pnpm pack` — exactly what `npm publish` would send — and installed by npm into a staging
 * directory laid out as an npm prefix (`<out>/package.json` + `<out>/node_modules/<name>/…`,
 * dependencies included). That prefix is the one shape both consumers resolve from: the hot
 * push ships it under `plugins/` in its assets, the desktop build stages it beside `skills/`.
 *
 * Nothing about a package is rewritten. Its `package.json`, its `exports`, its `dist/` and its
 * `README.md` reach the target as the package's own build produced them; a dependency it
 * declares is installed beside it the way npm installs it anywhere. The SDK's runtime is not
 * among those dependencies — a plugin compiles against `@prismshadow/penguin-core`'s types
 * (a devDependency) and shares the host's copy at run time.
 *
 * A builtin plugin bundles what it runs. Every file in the prefix is a blob a push carries
 * separately, so an npm dependency tree (a grammar collection, a web framework's CJS, ESM and
 * type copies) turns one plugin into hundreds of small transfers. Its own build compiles its
 * pure-JS dependencies into `dist/`; what remains a runtime dependency is a native module whose
 * per-platform binaries cannot live inside a bundle, named in NATIVE_DEPENDENCIES — and a
 * package declaring anything else fails this build before anything is packed.
 *
 * What npm installs for those dependencies is what pnpm-lock.yaml resolves, nothing newer: the
 * prefix's manifest pins their whole locked closure as `overrides`, and a tree that differs from
 * the lockfile by version or by tarball integrity fails the build (scripts/lib/locked-prefix.mjs).
 * The licenses of those third-party packages ship beside them as `THIRD-PARTY-NOTICES.md` at the
 * prefix's root (scripts/lib/third-party-notices.mjs); a package without license text fails it.
 *
 * The prefix also holds the external built-in plugins (scripts/lib/external-plugins.mjs):
 * `@penguinharness/*` packages published from other repositories, which packages/server pins to
 * one exact version. Each with a code entry is staged from its locked tarball — the bytes whose
 * sha512 pnpm-lock.yaml records, checked before anything is built — and listed in the prefix's
 * manifest beside the `plugins/*` packages, so every consumer of the prefix carries it as built
 * in. It is unpacked rather than handed to npm: it bundles what it runs, as a `plugins/*`
 * package does, and the peer ranges it declares on the harness would have npm install the
 * harness into the prefix.
 *
 * Cached by content, in two steps under `node_modules/.cache/penguin-plugins/`. Each plugin's
 * pack is kept with what it was made from (scripts/lib/plugin-packs.mjs), so only the plugins that
 * something changed for are built, all of them in one pnpm call, and packed side by side. The
 * prefix is named by the hash of what goes into it: the packs' content, the library packages'
 * built plugins (scripts/lib/app-plugins.mjs), the lockfile entries it is pinned to and each
 * external plugin's locked integrity. An unchanged set is not built, packed,
 * fetched or installed again — a push of an unrelated change costs nothing here. Installing needs
 * the registry (for the dependencies and the external plugins) the first time only;
 * `PENGUIN_PLUGIN_TARBALLS` supplies the external plugins' tarballs to a build without one.
 *
 * Usage (a library for deploy.mjs / desktop build-assets.mjs, and a CLI):
 *   node scripts/build-plugins.mjs --out <dir>      stage the prefix into <dir>
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  externalPins,
  lockedTarball,
  tarballName,
  unpackPackage,
} from "./lib/external-plugins.mjs";
import {
  integrityMismatches,
  lockCacheInput,
  lockedClosure,
  platformSpecs,
  readPnpmLock,
} from "./lib/locked-prefix.mjs";
import { run } from "./lib/run-command.mjs";
import { readVendoredPackages, thirdPartyNotices } from "./lib/third-party-notices.mjs";
import { offlineCandidates, stageOfflineArchives } from "./lib/offline-archives.mjs";
import { pluginPacks } from "./lib/plugin-packs.mjs";
import {
  APP_PLUGINS_DIR,
  buildLibraryPlugin,
  libraryPluginPackages,
  stageAppPlugins,
} from "./lib/app-plugins.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COMPLETE = ".complete";
/** Folded into the cache key: bump when what this script WRITES changes, not only what it reads. */
const PACK_FORMAT = 21;
/** The prefix's own manifest: npm needs one above `node_modules`, and it is ours, never a package's. */
const PREFIX_MANIFEST = { name: "penguin-builtin-plugins", private: true, version: "0.0.0" };
/**
 * The runtime dependencies a builtin plugin may declare: native modules only, each with a
 * reason. Everything else is compiled into the plugin's `dist/` by its own build.
 */
const NATIVE_DEPENDENCIES = new Map([
  ["koffi", "FFI with per-platform prebuilt binaries (sandbox-dsh's Windows ACL runner)"],
  [
    "@deepseek-ai/dsh-sandbox-local",
    "picks its per-platform rung by bare specifier at run time — bundling it makes the Windows one unresolvable (sandbox-dsh)",
  ],
  ["@deepseek-ai/cordis", "the context the DSH chain is mounted on, shared with it (sandbox-dsh)"],
  [
    "@deepseek-ai/node-addon-landlock-run",
    "resolves its per-platform launcher binary package at run time (sandbox-dsh)",
  ],
]);

/**
 * The hosts a pushed prefix may land on. npm installs a native module's binary for the machine
 * doing the install, and this build runs wherever CI or a developer happens to be — so a prefix
 * built on Linux carried no Windows binary, and sandbox-dsh's Windows runner failed there with
 * "Cannot find the native Koffi module". The per-platform packages of every NATIVE_DEPENDENCIES
 * entry are installed for each of these as well; they are small next to the plugins themselves,
 * and one prefix then serves every target a push can reach.
 */
const TARGET_PLATFORMS = [
  { os: "linux", cpu: "x64" },
  { os: "linux", cpu: "arm64" },
  { os: "win32", cpu: "x64" },
  { os: "darwin", cpu: "arm64" },
];

/** The third-party license notices written at the prefix's root, beside its manifest. */
const NOTICES_FILE = "THIRD-PARTY-NOTICES.md";

/** What npm leaves in the prefix that is not a package: its hidden lockfile. Never shipped. */
const NOT_SHIPPED = new Set(["node_modules/.package-lock.json"]);

/** Files under `dir`, as sorted relative posix paths (symlinks — `.bin` shims — excluded). */
async function walk(dir, prefix = "") {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const rel = prefix === "" ? e.name : `${prefix}/${e.name}`;
    if (e.isDirectory()) out.push(...(await walk(path.join(dir, e.name), rel)));
    else if (e.isFile()) out.push(rel);
  }
  return out.sort();
}

/**
 * Every plugin package under `plugins/` with a code entry (`main` or `exports`) ships in the prefix.
 */
export async function pluginPackages(root) {
  const out = [];
  const src = path.join(root, "plugins");
  const entries = fs.existsSync(src) ? await fsp.readdir(src) : [];
  for (const dirName of entries.sort()) {
    const dir = path.join(src, dirName);
    const manifestFile = path.join(dir, "package.json");
    if (!fs.existsSync(manifestFile)) continue;
    const pkg = JSON.parse(await fsp.readFile(manifestFile, "utf8"));
    // A package with a code entry is built and packed; one without (skills, hooks) carries no code.
    // Private packages (e.g. native addons without cross-platform release prebuilds) are omitted.
    if (pkg.private === true) continue;
    if (pkg.main === undefined && pkg.exports === undefined) continue;
    const unbundled = Object.keys(pkg.dependencies ?? {}).filter(
      (d) => !NATIVE_DEPENDENCIES.has(d),
    );
    if (unbundled.length > 0) {
      throw new Error(
        `${pkg.name} declares runtime dependencies ${unbundled.join(", ")}: a builtin plugin bundles ` +
          "what it runs (tsup noExternal, the package a devDependency) — every file it would " +
          "install is a separate blob on every push. Only native modules stay dependencies " +
          "(NATIVE_DEPENDENCIES in scripts/build-plugins.mjs).",
      );
    }
    out.push({ name: pkg.name, version: pkg.version, dir });
  }
  return out;
}

/**
 * Packs a built plugin as npm would publish it (`files` honored, `workspace:` ranges rewritten)
 * into `into` and resolves to the tarball. What its own `prepack`, if it has one, adds to `dist/`,
 * the payloads of other platforms, belongs to the pack alone: the app takes this machine's from
 * `dist/`.
 */
async function packPlugin({ name, dir }, into, env) {
  const dist = path.join(dir, "dist");
  const { scripts } = JSON.parse(await fsp.readFile(path.join(dir, "package.json"), "utf8"));
  const built = scripts?.prepack ? new Set(await walk(dist)) : null;
  await run("pnpm", ["pack", "--pack-destination", into], dir, env);
  for (const rel of built === null ? [] : await walk(dist)) {
    if (!built.has(rel)) await fsp.rm(path.join(dist, rel));
  }
  const tarball = (await fsp.readdir(into)).find((f) => f.endsWith(".tgz"));
  if (tarball === undefined) throw new Error(`pnpm pack left no tarball for ${name}`);
  return path.join(into, tarball);
}

/**
 * The plugins that library packages export, built, each with a hash of what it ships. They are
 * bundled every time: that takes no time beside their table, which scripts/penguin-kit.mjs keeps.
 */
async function builtAppPlugins(root, { env, log }) {
  const out = [];
  for (const plugin of libraryPluginPackages(root)) {
    buildLibraryPlugin(plugin.dir, root, env);
    log(`app plugin ${plugin.name}@${plugin.version}: built`);
    const h = createHash("sha256");
    for (const rel of plugin.files) {
      const bytes = await fsp.readFile(path.join(plugin.dir, rel));
      h.update(`${rel}\0${bytes.length}\0`).update(bytes);
    }
    out.push({ ...plugin, content: h.digest("hex") });
  }
  return out;
}

/**
 * The PRFC-0027 backing tarballs in `dir` (PENGUIN_PLUGIN_TARBALLS), each with a hash of its
 * bytes: the prefix may hold any of them. The external plugins' own tarballs are left out under
 * every filename `lockedTarball` accepts (`tarballName(e)` and a GitHub release asset's basename).
 * pnpm-lock.yaml's integrity already stands for those, and a build without the variable must find
 * the prefix one with it made.
 */
async function backingTarballs(dir, externals) {
  if (dir === "" || !fs.existsSync(dir)) return [];
  const external = new Set();
  for (const e of externals) {
    external.add(tarballName(e));
    if (e.asset) external.add(path.basename(new URL(e.asset).pathname));
  }
  const out = [];
  for (const file of (await fsp.readdir(dir)).sort()) {
    const full = path.join(dir, file);
    if (!file.endsWith(".tgz") || external.has(file) || !fs.statSync(full).isFile()) continue;
    const content = createHash("sha256")
      .update(await fsp.readFile(full))
      .digest("hex");
    out.push({ file, content });
  }
  return out;
}

/**
 * Builds, packs and installs every builtin plugin into one staged prefix (from cache when
 * nothing changed) and returns `{ dir, files, plugins }`: the prefix directory, the relative
 * paths to ship, and `[{ name, version }]` of what it holds.
 *
 * `root` is the checkout whose `plugins/`, packages/server pins and pnpm-lock.yaml it reads, and
 * `env` the environment its tools run in and `PENGUIN_PLUGIN_TARBALLS` is read from: this
 * repository and this process's, unless a caller stages another.
 */
export async function buildBuiltinPlugins({ log = () => {}, root = ROOT, env = process.env } = {}) {
  const plugins = await pluginPackages(root);
  // A native module publishes one package per `<os>-<cpu>` (koffi: `@koromix/koffi-win32-x64`)
  // and depends on all of them optionally; the lockfile names them, so the closure holds the
  // ones for TARGET_PLATFORMS and this build never hardcodes a platform triple.
  const lock = readPnpmLock(root);
  const importers = plugins.map((p) => path.relative(root, p.dir).split(path.sep).join("/"));
  const closure = lockedClosure(lock, importers, NATIVE_DEPENDENCIES, TARGET_PLATFORMS);
  const builtinNames = new Set(plugins.map((p) => p.name));
  const externals = externalPins(root, lock);
  for (const { name } of externals) {
    if (builtinNames.has(name)) {
      throw new Error(`${name} is both a plugins/ package and an external pin of packages/server`);
    }
  }
  // The registry also serves independently versioned packages from the installed offline archives.
  const offline = await offlineCandidates({
    pluginsSrc: path.join(root, "plugins"),
    indexFile: path.join(root, "library", "plugin", "src", "builtin-index.json"),
    shipped: builtinNames,
  });
  const cache = path.join(root, "node_modules", ".cache", "penguin-plugins");
  const releaseTag = process.env.PENGUIN_RELEASE_TAG || "";
  // A plugin of an independent version may be in both lists: one pack serves both.
  const packable = [
    ...plugins,
    ...offline.filter(({ dir }) => !plugins.some((plugin) => plugin.dir === dir)),
  ];
  const parallel = os.availableParallelism();
  const packs = pluginPacks({
    root,
    store: path.join(cache, "packs"),
    facts: [releaseTag, process.version, env.NODE_ENV ?? ""],
    // Packages built as JavaScript alone hold no declarations: a full build never ships those.
    typed: env.PENGUIN_BUILD_JS_ONLY !== "1",
    parallel,
    // The packages' own builds, nothing this script decides. One pnpm call for all of them: it
    // orders them by their dependencies and runs several at once.
    build: (missing) =>
      run(
        "pnpm",
        [
          `--workspace-concurrency=${Math.min(parallel, 8)}`,
          ...missing.flatMap(({ name }) => ["--filter", name]),
          "run",
          "build",
        ],
        root,
        env,
      ),
    pack: (plugin, into) => packPlugin(plugin, into, env),
  });
  const pluginTarballsDir = env.PENGUIN_PLUGIN_TARBALLS || "";
  const backing = await backingTarballs(pluginTarballsDir, externals);
  const kept = await packs.kept(packable);
  /** The prefix that `made`, the pack of each of `packable`, and the built `app` plugins go into. */
  const prefixOf = (made, app) => {
    const h = createHash("sha256").update(`pack ${PACK_FORMAT}\0${releaseTag}\0`);
    h.update(lockCacheInput(lock, closure)).update("\0");
    h.update(JSON.stringify([plugins.map((p) => p.name), offline.map((p) => p.name)]));
    for (const { name, version, content } of made) h.update(`${name}@${version} ${content}\0`);
    for (const { name, version, content } of app) h.update(`app ${name}@${version} ${content}\0`);
    // The locked integrity is the external package's whole content.
    for (const { name, version, integrity } of externals) {
      h.update(`external ${name}@${version} ${integrity}\0`);
    }
    for (const { file, content } of backing) h.update(`tarball ${file} ${content}\0`);
    return path.join(cache, h.digest("hex").slice(0, 16));
  };
  const complete = (dir) => fs.existsSync(path.join(dir, COMPLETE));
  let app = null;
  let out = null;
  if (!kept.includes(null)) {
    app = await builtAppPlugins(root, { env, log });
    out = prefixOf(kept, app);
  }
  if (out !== null && complete(out)) {
    log(`builtin plugins: cached (${path.basename(out)})`);
    await packs.tidy(kept);
  } else {
    await fsp.mkdir(cache, { recursive: true });
    const packed = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-plugins-pack-"));
    try {
      // The external packages first, so a tarball no source supplies, one that is not the
      // locked one, or a package that cannot ship fails the build before anything is built.
      const fetched = path.join(packed, "external");
      await fsp.mkdir(fetched);
      const staged = [];
      for (const [i, pin] of externals.entries()) {
        const { file, source } = await lockedTarball(pin, { into: fetched, env });
        const dir = path.join(fetched, String(i));
        const manifest = await unpackPackage(file, dir);
        if (manifest.name !== pin.name || manifest.version !== pin.version) {
          throw new Error(
            `Expected ${pin.name}@${pin.version}, the asset contains ${manifest.name}@${manifest.version}`,
          );
        }
        // A package without one carries content alone: the library reads it from the hosts'
        // node_modules (scripts/library-payload.mjs), and the prefix holds server modules.
        if (manifest.main === undefined && manifest.exports === undefined) {
          log(`plugin ${pin.name}@${pin.version}: ${source}, no code entry: library only`);
          continue;
        }
        const declared = Object.keys({
          ...manifest.dependencies,
          ...manifest.optionalDependencies,
        });
        if (declared.length > 0) {
          throw new Error(
            `${pin.name}@${pin.version} declares runtime dependencies ${declared.join(", ")}: an ` +
              "external built-in plugin bundles what it runs, since nothing would hold what npm " +
              "installed beside it to pnpm-lock.yaml",
          );
        }
        staged.push({ pin, dir });
        log(`plugin ${pin.name}@${pin.version}: ${source}, sha512 verified`);
      }
      const made = await packs.all(packable, kept);
      for (const [i, { name, version }] of plugins.entries()) {
        const { unknown } = made[i].reads;
        const how = unknown ? `packed, not kept: ${unknown}` : "packed";
        log(`plugin ${name}@${version}: ${kept[i] ? "unchanged" : how}`);
      }
      const packOf = new Map(packable.map(({ dir }, i) => [dir, made[i]]));
      const tarballs = plugins.map(({ dir }) => packOf.get(dir).file);
      app ??= await builtAppPlugins(root, { env, log });
      out = prefixOf(made, app);
      if (complete(out)) {
        // Built again and the same: the prefix holds these very packs already.
        log(`builtin plugins: unchanged (${path.basename(out)})`);
        await packs.tidy(made);
        return await shippedPrefix(out);
      }
      await fsp.rm(out, { recursive: true, force: true });
      await fsp.mkdir(out, { recursive: true });
      // The manifest names what is shipped — how the loader tells the plugins from what npm
      // installs beside them — and --no-save below keeps npm from rewriting it.
      // `overrides` pins every package of the native closure, transitive ones included, to the
      // version pnpm-lock.yaml resolves; without it npm resolves each `^` range afresh.
      // The external plugins join it once npm is done: listed while npm runs, it would resolve
      // them from the registry rather than leave the unpacked copies alone.
      const dependencies = Object.fromEntries(plugins.map((p) => [p.name, p.version]));
      const overrides = Object.fromEntries(closure);
      const writeManifest = () =>
        fsp.writeFile(
          path.join(out, "package.json"),
          `${JSON.stringify({ ...PREFIX_MANIFEST, dependencies, overrides }, null, 2)}\n`,
        );
      await writeManifest();
      if (tarballs.length > 0) {
        // npm installs the packages and their dependencies into the prefix; --no-save keeps
        // the prefix's manifest ours (no `file:` paths into a temp directory), --omit=dev
        // leaves the SDK's types and the build tools behind.
        await run(
          "npm",
          [
            "install",
            "--no-save",
            "--no-package-lock",
            "--omit=dev",
            "--no-audit",
            "--no-fund",
            "--ignore-scripts",
            "--",
            ...tarballs,
          ],
          out,
          env,
        );
        // One call for every target: npm reconciles the tree on each install, so a second
        // install would prune the first target's package as extraneous. --force is what makes
        // npm accept a package whose `os`/`cpu` is not this machine's — the point of the call.
        const platformPackages = platformSpecs(lock, closure);
        if (platformPackages.length > 0) {
          await run(
            "npm",
            [
              "install",
              "--no-save",
              "--no-package-lock",
              "--omit=dev",
              "--no-audit",
              "--no-fund",
              "--ignore-scripts",
              "--force",
              "--",
              ...platformPackages,
            ],
            out,
            env,
          );
        }
        if (platformPackages.length > 0) {
          log(`${platformPackages.length} per-platform native binaries: installed`);
        }
        const npmLock = JSON.parse(
          await fsp.readFile(path.join(out, "node_modules", ".package-lock.json"), "utf8"),
        );
        const drift = integrityMismatches(lock, closure, npmLock, builtinNames);
        if (drift.length > 0) {
          throw new Error(
            `npm's tree in the builtin prefix differs from pnpm-lock.yaml:\n  ${drift.join("\n  ")}`,
          );
        }
        const thirdParty = readVendoredPackages(path.join(out, "node_modules")).filter(
          (p) => !builtinNames.has(p.name),
        );
        if (thirdParty.length > 0) {
          const notices = thirdPartyNotices(thirdParty, {
            carrier: PREFIX_MANIFEST.name,
            location: "node_modules/",
          });
          await fsp.writeFile(path.join(out, NOTICES_FILE), notices);
        }
        log(`${closure.size} locked third-party packages: verified`);
      }
      // After npm, which would prune a package its manifest does not name.
      for (const { pin, dir } of staged) {
        await fsp.cp(dir, path.join(out, "node_modules", ...pin.name.split("/")), {
          recursive: true,
        });
        dependencies[pin.name] = pin.version;
      }
      if (app.length > 0) await stageAppPlugins(path.join(out, APP_PLUGINS_DIR), app);
      if (staged.length > 0) await writeManifest();
      // Stage every available exact-pinned (`=v`) PRFC-0027 backing tarball from
      // PENGUIN_PLUGIN_TARBALLS into `node_modules/` (without adding internal backing packages to
      // `package.json#dependencies`).
      if (pluginTarballsDir && fs.existsSync(pluginTarballsDir)) {
        const core = await import(
          pathToFileURL(path.join(ROOT, "packages", "core", "dist", "index.js")).href
        );
        const byDep = new Map();
        for (const pkgName of Object.keys(dependencies).sort()) {
          const pkgDir = path.join(out, "node_modules", ...pkgName.split("/"));
          const table = core.readPluginTable(pkgDir);
          if (!table?.deps?.length) continue;
          for (const dep of table.deps) {
            const constraint = core.parseDepVersionConstraint(dep.version);
            if (constraint === null) {
              throw new Error(
                `${pkgName}: dep ${dep.package} has invalid version constraint ${JSON.stringify(dep.version)}`,
              );
            }
            if (constraint.op !== "=") continue;
            const prev = byDep.get(dep.package);
            if (prev !== undefined && prev !== constraint.version) {
              throw new Error(
                `conflicting version pins for ${dep.package}: =${prev} vs =${constraint.version}`,
              );
            }
            byDep.set(dep.package, constraint.version);
          }
        }
        const stagedBacking = [];
        for (const [depPkg, version] of [...byDep.entries()].sort(([a], [b]) =>
          a.localeCompare(b),
        )) {
          const expectedFile = tarballName({ name: depPkg, version });
          const tgz = path.resolve(pluginTarballsDir, expectedFile);
          if (!fs.existsSync(tgz)) continue;
          const dest = path.join(out, "node_modules", ...depPkg.split("/"));
          await fsp.rm(dest, { recursive: true, force: true });
          const manifest = await unpackPackage(tgz, dest);
          if (manifest.name !== depPkg || manifest.version !== version) {
            await fsp.rm(dest, { recursive: true, force: true });
            throw new Error(
              `Expected ${depPkg}@${version}, ${expectedFile} contains ${manifest.name}@${manifest.version}`,
            );
          }
          if (manifest.main === "./index.node" && !fs.existsSync(path.join(dest, "index.node"))) {
            await fsp.rm(dest, { recursive: true, force: true });
            throw new Error(`${expectedFile} declares main "./index.node" without index.node`);
          }
          stagedBacking.push(`${depPkg}@${version}`);
        }
        if (stagedBacking.length > 0) {
          log(
            `${stagedBacking.length} target backing package(s): staged (${stagedBacking.join(", ")})`,
          );
        }
      }
      await stageOfflineArchives({
        out,
        // From the pack's own directory, which holds the table of the same build.
        candidates: offline.map((plugin) => ({ ...plugin, dir: packOf.get(plugin.dir).dir })),
        build: () => {},
        pack: async (dir, into) => {
          const { file } = made.find((pack) => pack.dir === dir);
          const target = path.join(into, path.basename(file));
          await fsp.copyFile(file, target);
          return target;
        },
        log,
      });
      // npm installs a package's files with the mode it pleases, and a vendored program
      // arrives without its exec bit — which no consumer of the prefix can guess back.
      for (const rel of await walk(out)) {
        if (/(^|\/)vendor\/[^/]+\/bin\/[^/]+$/.test(rel)) {
          await fsp.chmod(path.join(out, rel), 0o755);
        }
      }
      await fsp.writeFile(path.join(out, COMPLETE), path.basename(out));
      log(`${Object.keys(dependencies).length} builtin plugins: installed (${path.basename(out)})`);
      await packs.tidy(made);
    } catch (err) {
      if (out !== null && !complete(out)) await fsp.rm(out, { recursive: true, force: true });
      throw err;
    } finally {
      await fsp.rm(packed, { recursive: true, force: true });
    }
  }
  return shippedPrefix(out);
}

/** What the complete prefix in `dir` ships, cached or not: `{ dir, files, plugins }`. */
async function shippedPrefix(dir) {
  const files = (await walk(dir)).filter((f) => f !== COMPLETE && !NOT_SHIPPED.has(f));
  // What the prefix holds is what its manifest names, cached or not: an external package
  // without a code entry is pinned but not in it.
  const { dependencies } = JSON.parse(await fsp.readFile(path.join(dir, "package.json"), "utf8"));
  const shipped = Object.entries(dependencies ?? {}).map(([name, version]) => ({ name, version }));
  return { dir, files, plugins: shipped };
}

/** The prefix as a file map, relative to the prefix, each value an absolute source path. */
export function prefixLayout(built) {
  return new Map(built.files.map((rel) => [rel, { path: path.join(built.dir, rel) }]));
}

/** Writes the prefix into `dest`, replacing what was there. */
export async function stagePrefix(built, dest) {
  await fsp.rm(dest, { recursive: true, force: true });
  for (const [rel, source] of prefixLayout(built)) {
    const target = path.join(dest, ...rel.split("/"));
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.copyFile(source.path, target);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outIdx = process.argv.indexOf("--out");
  const out = outIdx === -1 ? null : process.argv[outIdx + 1];
  const built = await buildBuiltinPlugins({ log: (m) => console.log(`[build-plugins] ${m}`) });
  if (out) {
    await stagePrefix(built, path.resolve(out));
    console.log(
      `[build-plugins] staged ${built.plugins.length} plugins (${built.files.length} files) into ${path.resolve(out)}`,
    );
  }
}
