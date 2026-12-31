# Workbenches keep bundled images and music on installation

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `core`, `library/workbench`
- **PR:** [#2274](https://github.com/Prism-Shadow/penguin-harness/pull/2274)

[中文版](2026-12-16-workbench-media.zh.md)

Installing a plugin on an Agent now copies binary files from each workbench’s `ui/` directory, including artwork and audio. The server serves MP3 files as `audio/mpeg`. Updates replace changed assets and remove retired ones. The plugin’s source viewer still shows text only.

If an app installed with an earlier build has missing images or sound, reinstall it on the same Agent after upgrading PenguinHarness. Reinstallation keeps saved state. It replaces local edits to files supplied by the plugin.
