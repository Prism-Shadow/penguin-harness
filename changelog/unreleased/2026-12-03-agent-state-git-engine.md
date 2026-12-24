# In-process gitoxide Agent State engine and General settings engine selector

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `plugins/agent-state-gix`, `plugins/agent-state-gitcl`, `server`, `web`
- **PR:** [#1941](https://github.com/Prism-Shadow/penguin-harness/pull/1941)

[中文版](2026-12-03-agent-state-git-engine.zh.md)

Added `@penguinharness/agent-state-gix` as the default preinstalled Agent State Git engine backed by in-process `gitoxide` across all eight native desktop and server targets, kept `@penguinharness/agent-state-gitcl` as an optional built-in Git CLI engine, and added an **Agent State Engine** selector in Settings › Server › Advanced.

## Details

- Added `@penguinharness/agent-state-gix` (`0.1.0`) implementing the unified `GitEngine` / `GitRepo` contract in Rust (`gitoxide` + N-API `NativeRepo`) with prebuilt backing packages for Linux (`x86_64`/`aarch64` gnu glibc 2.28 and musl), macOS (`arm64`/`x64`), and Windows (`x64`/`arm64` MSVC).
- Kept `@penguinharness/agent-state-gitcl` (`0.1.0`) in the built-in plugin index as an optional (`preinstall: false`) pure-plumbing Git CLI engine writing byte-compatible bare `agent_state.git` repositories.
- Added the **Agent State Engine** dropdown in Settings › Server › Advanced (admin only) showing each ready engine's version inline and automatically enabling a selected built-in engine plugin on switch without restarting the server.
- Added monthly rolling pre-release (`plugins/YYYY-MM`) packaging and Keep a Changelog validation (`scripts/plugin-changelog.mjs`) for independent plugin tags (`<pkg>/v<x.y.z>`).
