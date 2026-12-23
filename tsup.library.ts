import fs from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "tsup";
import { buildGitDefine } from "./scripts/build-git-stamp.mjs";
import { ESM_CJS_BANNER } from "./scripts/esm-cjs-banner.mjs";

const REPO_ROOT = path.dirname(fileURLToPath(import.meta.url));
const CORE_SRC_INDEX = path.join(REPO_ROOT, "packages", "core", "src", "index.ts");
const { buildSync } = createRequire(import.meta.url)("esbuild") as typeof import("esbuild");
/** Private source-only workspace packages with no built JS in node_modules. */
const PRIVATE_SOURCE_PKG = /^@prismshadow\/penguin-(?:ui|library-toolchain|theme-pack)(?:\/|$)/;

/**
 * Shared single-graph tsup config for Penguin library packages exposing Modules via their standard
 * ESM root default export: one splitting graph keeps root, subpaths, and Module children
 * reference-identical, keeps `dist/index.js` self-contained without bundling unrelated subpath
 * dependencies, and emits declarations only for public `package.json#exports` entries.
 */
export function libraryPluginTsupConfig() {
  const pkgDir = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")) as {
    exports?: Record<string, unknown>;
  };
  const entries = Object.values(pkg.exports ?? {}).flatMap((target) => {
    const js =
      typeof target === "string"
        ? target
        : target && typeof target === "object" && !Array.isArray(target)
          ? (target as { import?: unknown }).import
          : undefined;
    if (typeof js !== "string" || !js.startsWith("./dist/") || !js.endsWith(".js")) return [];
    const src = `src/${js.slice("./dist/".length, -".js".length)}.ts`;
    return fs.existsSync(path.join(pkgDir, src)) ? [src] : [];
  });
  if (!entries.includes("src/index.ts")) {
    throw new Error(`${path.join(pkgDir, "package.json")} must export "." -> "./dist/index.js"`);
  }

  // Ask esbuild which bare imports must be bundled for a self-contained root `dist/index.js`.
  const scan = buildSync({
    absWorkingDir: pkgDir,
    entryPoints: ["src/index.ts"],
    bundle: true,
    write: false,
    metafile: true,
    format: "esm",
    platform: "node",
    target: "node24",
    packages: "external",
    tsconfigRaw: "{}",
    logLevel: "silent",
  });
  const needed = new Set(
    Object.values(scan.metafile.outputs).flatMap((out) =>
      out.imports.filter((i) => i.kind === "import-statement").map((i) => i.path),
    ),
  );
  const srcPrefix = path.join(pkgDir, "src") + path.sep;
  const hasPlugin = fs.existsSync(path.join(pkgDir, "src", "plugin.ts"));

  return defineConfig({
    entry: hasPlugin ? [...entries, "src/plugin.ts"] : entries,
    format: ["esm"],
    platform: "node",
    target: "node24",
    splitting: true,
    noExternal: [/.*/],
    dts: { entry: entries },
    clean: true,
    sourcemap: true,
    onSuccess: async () => {
      // Keep sourcemaps on disk for local debugging while excluding them from stock npm/pnpm packs.
      await fs.promises.writeFile(path.join(pkgDir, "dist", ".npmignore"), "*.map\n");
    },
    banner: { js: ESM_CJS_BANNER },
    define: buildGitDefine(),
    esbuildPlugins: [
      {
        name: "root-imports",
        setup(build) {
          build.onResolve({ filter: /^[^./]/ }, ({ path: spec, importer, kind }) => {
            if (isBuiltin(spec)) return undefined;
            if (importer.startsWith(srcPrefix) && !needed.has(spec) && !PRIVATE_SOURCE_PKG.test(spec)) {
              return { path: spec, external: true };
            }
            if (spec === "@prismshadow/penguin-core") {
              return kind === "dynamic-import"
                ? { path: spec, external: true }
                : { path: CORE_SRC_INDEX };
            }
            return undefined;
          });
        },
      },
    ],
  });
}
