/**
 * Build and staging helpers for ordinary `./plugin` entries exported by first-party workspace
 * library packages selected solely via `packages/server/package.json`.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ESM_CJS_BANNER } from "../esm-cjs-banner.mjs";

export const APP_PLUGINS_DIR = "app-plugins";
export const APP_PLUGINS_MANIFEST = path.join("packages", "server", "package.json");
export const REQUIRED_APP_PLUGINS_DEFINE = "__PENGUIN_REQUIRED_APP_PLUGINS__";

const LIBRARY_PREFIX = "@prismshadow/penguin-library-";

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

/** Compiles a library package's `./plugin` artifact: `penguin-kit` (`ifaces.json`) + esbuild ESM bundle. */
export function buildLibraryPlugin(pluginDir, root, env = process.env) {
  const dir = path.resolve(pluginDir);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const entry = pluginExportEntry(pkg.exports?.["./plugin"]);
  if (entry === null) throw new Error(`${pkg.name} does not expose a ./plugin export`);

  const kit = spawnSync(
    process.execPath,
    [
      path.join(root, "scripts", "penguin-kit.mjs"),
      "build",
      "--project",
      "tsconfig.json",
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
    outdir: path.dirname(path.join(dir, entry)),
    entryNames: path.basename(entry, ".js"),
    splitting: true,
    chunkNames: "plugin-chunks/[name]-[hash]",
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
  fs.writeFileSync(path.join(dir, "dist", "metafile-plugin.json"), JSON.stringify(result.metafile));
}

/** Stages built library plugins into flat `destDir/<name>/` with minimal metadata and `destDir/package.json`. */
export async function stageAppPlugins(destDir, plugins) {
  await fsp.rm(destDir, { recursive: true, force: true });
  await fsp.mkdir(destDir, { recursive: true });
  const dependencies = {};
  for (const plugin of plugins) {
    const entry = plugin.entry ?? plugin.files.find((f) => f !== "ifaces.json") ?? "dist/plugin.js";
    const target = path.join(destDir, ...plugin.name.split("/"));
    await fsp.mkdir(path.join(target, "dist"), { recursive: true });
    for (const [srcRel, dstRel] of [
      [entry, path.join("dist", "index.js")],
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
      await fsp.copyFile(from, path.join(target, dstRel));
    }
    // Preserve the relative imports of lazy chunks when the entry becomes dist/index.js.
    const chunks = path.join(plugin.dir, path.dirname(entry), "plugin-chunks");
    if (fs.existsSync(chunks)) {
      await fsp.cp(chunks, path.join(target, "dist", "plugin-chunks"), {
        recursive: true,
        filter: (file) => !file.endsWith(".map"),
      });
    }
    const manifest = {
      name: plugin.name,
      version: plugin.version,
      type: "module",
      main: "./dist/index.js",
      exports: { ".": { import: "./dist/index.js" }, "./package.json": "./package.json" },
    };
    await fsp.writeFile(
      path.join(target, "package.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    dependencies[plugin.name] = plugin.version;
  }
  await fsp.writeFile(
    path.join(destDir, "package.json"),
    `${JSON.stringify({ private: true, dependencies }, null, 2)}\n`,
  );
  return dependencies;
}

const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target) {
    console.error("Usage: node scripts/lib/app-plugins.mjs <library-dir>");
    process.exit(2);
  }
  buildLibraryPlugin(path.resolve(target), SCRIPT_ROOT);
}
