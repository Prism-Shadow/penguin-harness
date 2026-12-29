import { buildSync } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "tsup";
import { buildGitDefine } from "./scripts/build-git-stamp.mjs";
import { declarations } from "./scripts/declarations.mjs";
import { ESM_CJS_BANNER } from "./scripts/esm-cjs-banner.mjs";

/** Private source-only workspace packages with no built JS in node_modules. */
const PRIVATE_SOURCE_PKG = /^@prismshadow\/penguin-(?:ui|library-toolchain|theme-pack)(?:\/|$)/;

/** The staged entry under `dist/`, written by a build of its own beside the package's. */
const APP_ENTRY = "app-plugin";
const APP_FILES = [`${APP_ENTRY}.js`, `${APP_ENTRY}.js.map`];

/** Keep normal exports on one graph. Only the staged entry consumes the platform's dependencies. */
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

  // Read the platform's imports without loading its dependencies into each library's build.
  const { metafile } = buildSync({
    absWorkingDir: path.resolve(pkgDir, "../../packages/server"),
    entryPoints: ["src/hmr/host-shared.ts"],
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    write: false,
    metafile: true,
    tsconfigRaw: "{}",
  });
  const shared = new Set(
    Object.values(metafile.outputs).flatMap((out) => out.imports.map((i) => i.path)),
  );

  return defineConfig([
    {
      // By name: tsup looks a plain list up again and builds it in whatever order the disk answers,
      // so an unchanged library would not come out the same twice.
      entry: Object.fromEntries(
        entries.map((src) => [src.slice("src/".length, -".ts".length), src]),
      ),
      format: ["esm"],
      platform: "node",
      target: "node24",
      splitting: true,
      noExternal: [PRIVATE_SOURCE_PKG],
      // Each of the two builds removes its own files alone, so they never race on cleanup.
      ...declarations({ dts: { entry: entries }, keep: APP_FILES }),
      sourcemap: true,
      banner: { js: ESM_CJS_BANNER },
      define: buildGitDefine(),
      onSuccess: async () => {
        // Keep sourcemaps on disk for local debugging while excluding them from stock npm/pnpm packs.
        await fs.promises.writeFile(path.join(pkgDir, "dist", ".npmignore"), "*.map\n");
      },
    },
    {
      entry: { [APP_ENTRY]: "src/index.ts" },
      format: ["esm"],
      platform: "node",
      target: "node24",
      splitting: false,
      noExternal: [/.*/],
      dts: false,
      clean: false,
      sourcemap: true,
      esbuildOptions(opts) {
        opts.minifyWhitespace = true;
        opts.minifySyntax = true;
        opts.minifyIdentifiers = false;
      },
      // Capture the platform once, so even a lazy import after a swap uses its own host.
      banner: {
        js:
          ESM_CJS_BANNER +
          ' const __app = globalThis[new URL(import.meta.url).searchParams.get("host")];',
      },
      esbuildPlugins: [
        {
          name: "app-dependencies",
          setup(build) {
            // A build that fails leaves none, rather than an earlier one to be staged.
            for (const file of APP_FILES) {
              fs.rmSync(path.join(pkgDir, "dist", file), { force: true });
            }
            build.onResolve({ filter: /^[^./]/ }, ({ path, kind }) => {
              if ((kind === "import-statement" || kind === "dynamic-import") && shared.has(path)) {
                return { path, namespace: "app" };
              }
            });
            build.onLoad({ filter: /.*/, namespace: "app" }, ({ path }) => ({
              contents: `module.exports = __app[${JSON.stringify(path)}];`,
            }));
          },
        },
      ],
      define: buildGitDefine(),
    },
  ]);
}
