# Skip domain-library declarations in JS-only builds and guard concurrent dev presteps

- **Date:** 2026-12-17
- **Type:** fix
- **Scope:** `tooling`, `server`, `cli`
- **PR:** [#2295](https://github.com/Prism-Shadow/penguin-harness/pull/2295)
- **Issue:** [#2294](https://github.com/Prism-Shadow/penguin-harness/issues/2294)

[中文版](2026-12-17-dev-prebuild-js-only.zh.md)

`PENGUIN_BUILD_JS_ONLY=1` skipped TypeScript declaration generation across the 21 domain libraries under `library/*`, `packages/hmr`, and `packages/skills`, and `scripts/dev-prebuild.mjs` recorded post-install lockfile hashes, aborted waiting invocations after a failed prestep, and verified the `@prismshadow/penguin-ui` workspace symlink before building.

## Details

- Updated `tsup.config.ts` in `library/{agent,agent-api,auth,cli,db,docs,http,machine,messaging,model,observability,organization,platform,plugin,project,sandbox,session,setting,terminal,trace,workbench,workspace}`, `packages/hmr`, and `packages/skills` to set `dts: !jsOnly` and `clean: jsOnly ? ["!**/*.d.ts"] : true` when `PENGUIN_BUILD_JS_ONLY=1`, matching `packages/server/tsup.config.ts`.
- Updated `ensureInstalled()` in `scripts/dev-prebuild.mjs` to compute `lockfileHash()` after `pnpm install` finishes and to call `verifyUiWorkspaceLink()` so an injected copy of `@prismshadow/penguin-ui` fails immediately with a peer-alignment diagnostic.
- Recorded `"ok"` and `"fail"` states in `BUILD_STAMP` in `scripts/dev-prebuild.mjs` so a concurrent invocation waiting on the lock exits immediately when the leader prestep fails instead of starting a second build.
- Passed a single command string when spawning `pnpm` with `shell: true` on Windows in `scripts/dev-prebuild.mjs` and `scripts/ci-build.mjs`, avoiding Node 24's `DEP0190` warning.
