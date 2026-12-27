# Build and open a standalone Workbench

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `library/toolchain`, `packages/cli`, `packages/server`
- **PR:** [#2559](https://github.com/Prism-Shadow/penguin-harness/pull/2559)

[中文版](2026-12-27-standalone-workbench.zh.md)

Added handler compilation to `pek build` and stale output detection to `--check`. Onboarding and Bento Slides switched to the same build path.

Added `penguin workbench open <directory>` to run a trusted, precompiled Workbench locally without starting the full service or creating a Project or Agent.
