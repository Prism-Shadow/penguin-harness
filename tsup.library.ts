import fs from "node:fs";
import { isBuiltin } from "node:module";
import path from "node:path";
import { defineConfig } from "tsup";
import { buildGitDefine } from "./scripts/build-git-stamp.mjs";
import { ESM_CJS_BANNER } from "./scripts/esm-cjs-banner.mjs";
import { isHostSharedSpecifier } from "./library/plugin/src/host-shared.js";

/** Private source-only workspace packages with no built JS in node_modules. */
const PRIVATE_SOURCE_PKG = /^@prismshadow\/penguin-(?:ui|library-toolchain|theme-pack)(?:\/|$)/;

/**
 * Shared tsup config for Penguin library packages exposing Modules via their standard ESM root
 * default export:
 * - Config 1 compiles ALL `package.json#exports` entries (`src/index.ts` + subpaths) on ONE shared
 *   splitting graph with workspace/npm deps kept external (except private source-only packages),
 *   so ordinary Node imports work without any runtime bridge and root/subpath constructors stay
 *   reference-identical (`instanceof` intact).
 * - Config 2 compiles the standalone slim runtime plugin artifact (`dist/app-plugin.js`) from
 *   `src/index.ts` as one non-splitting file with only ESM imports in `HOST_SHARED_SPECIFIERS`
 *   externalized (leaving CJS `require` edges bundled) and whitespace/syntax minified while
 *   keeping class/function names intact for `moduleDefOf` and readable stack traces.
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

  // Clean dist once up front so the package and slim app-plugin configs never race on cleanup.
  fs.rmSync(path.join(pkgDir, "dist"), { recursive: true, force: true });

  return defineConfig([
    {
      entry: entries,
      format: ["esm"],
      platform: "node",
      target: "node24",
      splitting: true,
      noExternal: [PRIVATE_SOURCE_PKG],
      dts: { entry: entries },
      clean: false,
      sourcemap: true,
      banner: { js: ESM_CJS_BANNER },
      define: buildGitDefine(),
      onSuccess: async () => {
        // Keep sourcemaps on disk for local debugging while excluding them from stock npm/pnpm packs.
        await fs.promises.writeFile(path.join(pkgDir, "dist", ".npmignore"), "*.map\n");
      },
    },
    {
      entry: { "app-plugin": "src/index.ts" },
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
      banner: { js: ESM_CJS_BANNER },
      define: buildGitDefine(),
      esbuildPlugins: [
        {
          name: "library-app-plugin-externals",
          setup(build) {
            build.onResolve({ filter: /^[^./]/ }, ({ path: spec, kind }) => {
              if (isBuiltin(spec)) return undefined;
              // Externalize host-shared specifiers on ESM import edges only; keep CJS require()
              // edges bundled so CommonJS callers never receive an ESM namespace object.
              if (
                (kind === "import-statement" || kind === "dynamic-import") &&
                isHostSharedSpecifier(spec)
              ) {
                return { path: spec, external: true };
              }
              return undefined;
            });
          },
        },
      ],
    },
  ]);
}
