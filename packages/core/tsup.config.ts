import { defineConfig } from "tsup";
// Inlines this checkout's git identity into the artifact — see the helper's module doc:
// core's dist is what the server imports at run time, and a shipped bundle has no path back to the checkout it came from.
import { buildGitDefine } from "../../scripts/build-git-stamp.mjs";
import { ESM_CJS_BANNER } from "../../scripts/esm-cjs-banner.mjs";

export default defineConfig([
  {
    entry: [
      "src/index.ts",
      "src/interfaces/index.ts",
      // The plugin contract: types only, so a plugin package compiles against the SDK
      // without depending on whatever embeds it.
      "src/plugin/index.ts",
      // Display metadata shared by the server library and the browser marketplace.
      "src/plugin/category-manifest.ts",
      // The published plugin index's readers: pure functions with no Node dependency, so the
      // website's build reads the index by the server's rules without loading the SDK.
      "src/plugin/index-document.ts",
      // A row's effective connection and credential rule: no Node dependency and no catalog
      // data, so the Web App bundles the same answers the server and the CLI compute.
      "src/state/model-connection.ts",
      // The model price formula over a usage record: pure arithmetic, so the Web App's live
      // estimate prices a turn the way the server's usage queries do.
      "src/state/usage-cost.ts",
      // A row's `[models.pricing]` table read into those prices: pure, for the same reason.
      "src/state/pricing-table.ts",
      // Project config TOML parsing/migration without MMSP or agent-state runtime.
      "src/state/project-config.ts",
      // Directory layout helpers and Agent vault without MMSP or LLM runtime.
      "src/state/paths.ts",
      "src/state/agent-vault.ts",
      // Trace filename, writer, and replay helpers without LLM/MCP runtime.
      "src/trace/index.ts",
      // The CLI command contract: the data and code halves of one `penguin` command,
      // shared by the CLI's own table and the server's plugin slot.
      "src/cli/index.ts",
      // Window/threshold arithmetic plus its two defaults: pure numbers, no Node dependency, so
      // the web app can bundle the compaction-threshold derivation its context ring fills against.
      "src/llm/context-limits.ts",
      // Hot-update kernel: zero-dependency subpath so web can bundle it directly.
      "src/kernel/index.ts",
      // Symmetric command registry and contracts: zero-dependency subpath shared by web, server, and harnesses.
      "src/commands/index.ts",
      // Minimal Node-only runtime defaults shared by CLI and server pre-bind paths.
      "src/runtime-env.ts",
      // Narrow Node-only plugin host / library discovery surface (shares singleton state with root).
      "src/plugin/host.ts",
      // Agent state, config, vault, and directory layout helpers without Agent/Session/MCP runtime.
      "src/state/index.ts",
      // Model capability registry helpers over MMSP without full LLM client/MCP runtime.
      "src/llm/model-registry.ts",
      // Zero-SDK atomic file/stream replacement writer.
      "src/internal/atomic-write.ts",
      // Zero-import SDK version identity and User-Agent helper.
      "src/internal/version.ts",
    ],
    format: ["esm"],
    target: "node24",
    // The records and markers live in @prismshadow/amsp, and core's root entry re-exports
    // them (`export *`). esbuild turns a nested `export *` of an external module into a runtime
    // copy that leaves the names out of the module's static exports, so an `import { isSessionMeta }
    // from "@prismshadow/penguin-core"` would not link. Bundling the package keeps every name a
    // static export of core; it has no dependency of its own and holds no state, so the copy in
    // core's dist and the one a host imports beside it are the same pure functions.
    noExternal: ["@prismshadow/amsp", "@prismshadow/skills"],
    // Declarations stay on in every build: the packages built after core in a runtime build
    // (hmr, the CLI, the library) bundle against them from its dist, and a fresh checkout has
    // no earlier declarations to fall back on. Members tagged `@internal` are core's own
    // plumbing, not SDK surface, and stay out of them.
    dts: { compilerOptions: { stripInternal: true } },
    // `package.json` `"build"` cleans `dist/` once before running tsup so the two concurrent
    // configs below never race on cleanup and watch rebuilds never wipe `dist/penguin-kit/cli.js`.
    clean: false,
    sourcemap: true,
    define: buildGitDefine(),
    // @prismshadow/skills (the vendored SKILL.md parser and its writer) is a devDependency bundled
    // into dist, so the published core carries that code and never imports the package at run
    // time; its own runtime dependency, yaml, is one of core's dependencies and stays external.
  },
  {
    // Standalone Node-only `penguin-kit` CLI (alias: `pek`) bundled from library/toolchain + commander.
    // Built in its own config so `ESM_CJS_BANNER` (`node:module` `createRequire` for CJS commander)
    // is never injected into core's browser-safe library subpaths.
    entry: { "penguin-kit/cli": "src/penguin-kit/cli.ts" },
    format: ["esm"],
    target: "node24",
    noExternal: ["@prismshadow/penguin-library-toolchain", "commander", "comment-parser"],
    // `typescript` stays dynamically resolved at runtime by gen-ifaces/gen-docs via loadTypeScript().
    external: ["typescript"],
    banner: { js: ESM_CJS_BANNER },
    dts: false,
    clean: false,
    sourcemap: true,
    define: buildGitDefine(),
  },
]);
