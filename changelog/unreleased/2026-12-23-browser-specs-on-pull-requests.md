# Pull requests run the ordinary conversation paths in a browser

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `ci`, `web`
- **PR:** [#2438](https://github.com/Prism-Shadow/penguin-harness/pull/2438)

[中文版](2026-12-23-browser-specs-on-pull-requests.zh.md)

The `browser-smoke` job runs 15 more browser specs: sending and drafts, stopping, compaction, request errors, forks, the files panel, processes, the sidebar's Workspace groups, and moving between pages. The model is the scripted one. `pnpm --filter @prismshadow/penguin-web test:e2e:pr` runs the same set locally.
