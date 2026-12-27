# Open Bento Slides without starting Penguin Harness

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `packages/server`, `plugins/use-bento-slides`
- **PR:** [#2559](https://github.com/Prism-Shadow/penguin-harness/pull/2559)

[中文版](2026-12-27-standalone-bento-slides.zh.md)

Added `pnpm slides <directory>` to open the precompiled Bento Slides workbench through `Workbench.open()` in a built checkout. Restarting with the same directory reopened the saved decks.
