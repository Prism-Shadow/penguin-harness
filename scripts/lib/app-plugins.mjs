/**
 * Build, dev-staging, and stock `npm pack` helpers for ordinary `./plugin` entries exported by
 * first-party workspace library packages selected solely via `packages/server/package.json`.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire, isBuiltin } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ESM_CJS_BANNER } from "../esm-cjs-banner.mjs";

export const APP_PLUGINS_DIR = "app-plugins";
export const APP_PLUGINS_MANIFEST = path.join("packages", "server", "package.json");
export const APP_PLUGINS_HOST_REL = "lib/node_modules/@prismshadow/penguin-server/dist/app-plugins";
export const REQUIRED_APP_PLUGINS_DEFINE = "__PENGUIN_REQUIRED_APP_PLUGINS__";

const LIBRARY_PREFIX = "@prismshadow/penguin-library-";
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function pluginExportEntry(exp) {
  const raw =
    typeof exp === "string"
      ? exp
      : exp && typeof exp === "object" && !Array.isArray(exp)
        ? (exp.import ?? exp.default ?? null)
        : null;
  if (typeof raw !== "string") return null;
  const rel = raw.replace(/^\.\//, "").replace(/\\/g, "/");
  if (
    !rel ||
    rel.startsWith("/") ||
    rel.split("/").some((s) => s === ".." || s === "node_modules")
  ) {
    throw new Error(`Invalid ./plugin export path '${raw}'`);
  }
  return rel;
}

/** Direct first-party library workspace deps of `packages/server/package.json` exposing `./plugin`. */
export function libraryPluginPackages(root) {
  const manifestPath = path.join(root, APP_PLUGINS_MANIFEST);
  if (!fs.existsSync(manifestPath)) return [];
  const serverPkg = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const deps = { ...serverPkg.dependencies, ...serverPkg.devDependencies };
  const out = [];
  for (const [name, spec] of Object.entries(deps)) {
    if (
      !name.startsWith(LIBRARY_PREFIX) ||
      typeof spec !== "string" ||
      !spec.startsWith("workspace:")
    ) {
      continue;
    }
    const slug = name.slice(LIBRARY_PREFIX.length);
    if (!slug || /[/\\]/.test(slug) || slug === "." || slug === "..") continue;
    const dir = path.join(root, "library", slug);
    const pkgFile = path.join(dir, "package.json");
    if (!fs.existsSync(pkgFile)) {
      throw new Error(`Direct library dependency '${name}' not found at ${dir}`);
    }
    const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
    if (pkg.name !== name) throw new Error(`Expected ${name} at ${pkgFile}, found ${pkg.name}`);
    const entry = pluginExportEntry(pkg.exports?.["./plugin"]);
    if (entry === null) continue;
    out.push({ name: pkg.name, version: pkg.version, dir, entry, files: [entry, "ifaces.json"] });
  }
  return out;
}

/** Required app-root plugin package names derived from `packages/server/package.json`. */
export function declaredAppPluginNames(root) {
  return libraryPluginPackages(root).map((pkg) => pkg.name);
}

/** Typed esbuild array-literal `define` for pushed platform bundles. */
export function buildAppPluginsDefine(root) {
  return { [REQUIRED_APP_PLUGINS_DEFINE]: JSON.stringify(declaredAppPluginNames(root)) };
}

/** Minimal deployed `package.json` for a single dev-staged library plugin. */
export function libraryPluginManifest(plugin) {
  return {
    name: plugin.name,
    version: plugin.version,
    type: "module",
    main: "./dist/index.js",
    exports: { ".": { import: "./dist/index.js" }, "./package.json": "./package.json" },
  };
}

/** Container `app-plugins/package.json` declaring exact library names and versions (no bodies). */
export function appPluginsContainerManifest(plugins) {
  const dependencies = Object.fromEntries(
    [...plugins].sort((a, b) => cmp(a.name, b.name)).map((p) => [p.name, p.version]),
  );
  return { private: true, dependencies };
}

function resolvePluginArtifacts(plugin) {
  const entry = plugin.entry ?? plugin.files.find((f) => f !== "ifaces.json") ?? "dist/plugin.js";
  const resolved = [];
  for (const [srcRel, dstRel] of [
    [entry, "dist/index.js"],
    ["ifaces.json", "ifaces.json"],
  ]) {
    if (srcRel.split(/[\\/]/).includes("node_modules")) {
      throw new Error(`${plugin.name} artifact '${srcRel}' must not reference node_modules`);
    }
    const from = path.join(plugin.dir, srcRel);
    if (!fs.existsSync(from)) {
      throw new Error(
        `${plugin.name} is missing built artifact '${srcRel}' (${from}): run its build first`,
      );
    }
    resolved.push([from, dstRel]);
  }
  return resolved;
}

/** Compiles a library package's `./plugin` artifact: `penguin-kit` (`ifaces.json`) + esbuild ESM bundle. */
export function buildLibraryPlugin(pluginDir, root, env = process.env) {
  const dir = path.resolve(pluginDir);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const entry = pluginExportEntry(pkg.exports?.["./plugin"]);
  if (entry === null) throw new Error(`${pkg.name} does not expose a ./plugin export`);

  const projectConfig = fs.existsSync(path.join(dir, "tsconfig.plugin.json"))
    ? "tsconfig.plugin.json"
    : "tsconfig.json";
  const kit = spawnSync(
    process.execPath,
    [
      path.join(root, "scripts", "penguin-kit.mjs"),
      "build",
      "--project",
      projectConfig,
      "--sources",
      "src",
      "--exclude",
      "src/web/**",
      "--out",
      "ifaces.json",
    ],
    { cwd: dir, stdio: "inherit", env },
  );
  if (kit.status !== 0) {
    throw new Error(`penguin-kit build failed for ${pkg.name} (exit ${kit.status ?? 1})`);
  }

  const esbuild = createRequire(path.join(root, "package.json"))("esbuild");
  const result = esbuild.buildSync({
    entryPoints: [path.join(dir, "src", "plugin.ts")],
    outfile: path.join(dir, entry),
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    tsconfig: path.join(dir, "tsconfig.json"),
    sourcemap: "external",
    metafile: true,
    banner: { js: ESM_CJS_BANNER },
    absWorkingDir: dir,
  });
  const badExternal = Object.values(result.metafile.outputs)
    .flatMap((output) => output.imports ?? [])
    .find((imp) => imp.external && imp.kind !== "require-call" && !isBuiltin(imp.path));
  if (badExternal) {
    throw new Error(
      `${pkg.name} ./plugin bundle has non-builtin external import '${badExternal.path}' (${badExternal.kind})`,
    );
  }
  fs.writeFileSync(path.join(dir, "dist", "metafile-plugin.json"), JSON.stringify(result.metafile));
}

/**
 * Stages library plugins into flat `destDir/package.json` plus (when `bodies` is true)
 * `destDir/<name>/`. Pass `{ bodies: false }` for a manifest release host so it carries only
 * the matching container declaration while the 21 library blobs ship independently.
 */
export async function stageAppPlugins(destDir, plugins, { bodies = true } = {}) {
  await fsp.rm(destDir, { recursive: true, force: true });
  await fsp.mkdir(destDir, { recursive: true });
  if (bodies) {
    for (const plugin of plugins) {
      const target = path.join(destDir, ...plugin.name.split("/"));
      await fsp.mkdir(path.join(target, "dist"), { recursive: true });
      for (const [from, dstRel] of resolvePluginArtifacts(plugin)) {
        await fsp.copyFile(from, path.join(target, ...dstRel.split("/")));
      }
      await fsp.writeFile(
        path.join(target, "package.json"),
        `${JSON.stringify(libraryPluginManifest(plugin), null, 2)}\n`,
      );
    }
  }
  const container = appPluginsContainerManifest(plugins);
  await fsp.writeFile(
    path.join(destDir, "package.json"),
    `${JSON.stringify(container, null, 2)}\n`,
  );
  return container.dependencies;
}

async function writeImmutableBlob(filePath, data) {
  try {
    const existing = await fsp.readFile(filePath);
    if (!existing.equals(data)) {
      throw new Error(`Refusing to overwrite conflicting blob: ${filePath}`);
    }
    return;
  } catch (err) {
    if (err?.code !== "ENOENT") throw err;
  }
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, data, { mode: 0o644 });
  try {
    await fsp.link(tmp, filePath);
  } catch (err) {
    if (err?.code !== "EEXIST" || !(await fsp.readFile(filePath)).equals(data)) throw err;
  } finally {
    await fsp.rm(tmp, { force: true }).catch(() => {});
  }
}

/**
 * Runs stock `npm pack --json` directly on a built library package directory and stores the
 * unmodified tarball bytes under `outDir/blob/v1/sha512:<base64url>` with its original integrity.
 */
export async function packNpmLibraryPlugin(plugin, outDir, env = process.env) {
  resolvePluginArtifacts(plugin);
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-npm-pack-"));
  try {
    const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
    const res = spawnSync(npmBin, ["pack", "--json", "--pack-destination", tmpDir], {
      cwd: plugin.dir,
      encoding: "utf8",
      env,
    });
    if (res.status !== 0) {
      throw new Error(
        `npm pack failed for ${plugin.name} (exit ${res.status ?? 1}): ${(res.stderr || res.stdout || "").trim()}`,
      );
    }
    const parsed = JSON.parse(res.stdout);
    const meta = Array.isArray(parsed) ? parsed[0] : null;
    if (!meta || typeof meta.filename !== "string" || typeof meta.integrity !== "string") {
      throw new Error(`npm pack returned unexpected JSON for ${plugin.name}`);
    }
    if (meta.name !== plugin.name || meta.version !== plugin.version) {
      throw new Error(
        `npm pack identity mismatch for ${plugin.name}@${plugin.version}: got ${meta.name}@${meta.version}`,
      );
    }
    const tgzBytes = await fsp.readFile(path.join(tmpDir, meta.filename));
    const digest = createHash("sha512").update(tgzBytes).digest();
    const integrity = `sha512-${digest.toString("base64")}`;
    if (integrity !== meta.integrity) {
      throw new Error(
        `npm pack integrity mismatch for ${plugin.name}@${plugin.version}: ${integrity} !== ${meta.integrity}`,
      );
    }
    const blobKey = digest.toString("base64url");
    const blobPath = path.join(path.resolve(outDir), "blob", "v1", `sha512:${blobKey}`);
    await writeImmutableBlob(blobPath, tgzBytes);
    return {
      role: "library",
      name: plugin.name,
      version: plugin.version,
      integrity,
      blobKey,
      blobPath,
      filename: meta.filename,
      size: tgzBytes.byteLength,
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Runs stock `npm pack` across all declared workspace library plugins (sorted by name) and stores
 * the unmodified tarballs under `outDir/blob/v1/sha512:*`.
 */
export async function packNpmLibraryPlugins({
  root = SCRIPT_ROOT,
  outDir,
  plugins,
  build = false,
  env = process.env,
}) {
  if (typeof outDir !== "string" || !outDir) throw new Error("outDir must be a non-empty path");
  const list = [...(plugins ?? libraryPluginPackages(root))].sort((a, b) => cmp(a.name, b.name));
  if (list.length === 0) throw new Error("No declared workspace library plugins found");
  const results = [];
  for (const plugin of list) {
    if (build) buildLibraryPlugin(plugin.dir, root, env);
    results.push(await packNpmLibraryPlugin(plugin, outDir, env));
  }
  return results;
}

const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === "--pack") {
    let outDir = "";
    let indexPath = "";
    let build = false;
    const only = [];
    const usage =
      "Usage: node scripts/lib/app-plugins.mjs --pack <outDir> [--build] [--index <file>] [--only <pkg>]...";
    for (let i = 1; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === "--build") build = true;
      else if (arg === "--index" && args[i + 1]) indexPath = args[++i];
      else if (arg === "--only" && args[i + 1]) only.push(args[++i]);
      else if (!outDir && !arg.startsWith("-")) outDir = arg;
      else {
        console.error(usage);
        process.exit(2);
      }
    }
    if (!outDir) {
      console.error(usage);
      process.exit(2);
    }
    let selectedPlugins;
    if (only.length > 0) {
      const declared = libraryPluginPackages(SCRIPT_ROOT);
      const byName = new Map(declared.map((p) => [p.name, p]));
      const wanted = new Set();
      selectedPlugins = [];
      for (const name of only) {
        const match = byName.get(name);
        if (!match) {
          console.error(`Unknown declared library plugin for --only: ${name}`);
          process.exit(2);
        }
        if (!wanted.has(match.name)) {
          wanted.add(match.name);
          selectedPlugins.push(match);
        }
      }
    }
    const packed = await packNpmLibraryPlugins({
      root: SCRIPT_ROOT,
      outDir,
      plugins: selectedPlugins,
      build,
    });
    if (indexPath) {
      const indexRows = packed.map(({ name, version, integrity }) => ({
        name,
        version,
        integrity,
      }));
      await fsp.mkdir(path.dirname(path.resolve(indexPath)), { recursive: true });
      await fsp.writeFile(indexPath, `${JSON.stringify(indexRows, null, 2)}\n`);
    }
    console.log(
      JSON.stringify(
        packed.map(({ role, name, version, integrity, blobKey, filename, size }) => ({
          role,
          name,
          version,
          integrity,
          blobKey,
          filename,
          size,
        })),
      ),
    );
  } else {
    const target = args[0];
    if (!target) {
      console.error("Usage: node scripts/lib/app-plugins.mjs <library-dir>");
      process.exit(2);
    }
    buildLibraryPlugin(path.resolve(target), SCRIPT_ROOT);
  }
}
