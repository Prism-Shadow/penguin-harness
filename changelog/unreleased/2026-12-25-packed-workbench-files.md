# AI Slides opens in the installed desktop app again

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[中文版](2026-12-25-packed-workbench-files.zh.md)

Packing the desktop app left the type declarations out of the apps it brings along, so AI Slides showed an error instead of its page. Every file of these apps is now packed as it is. The check that opens them from the finished app does so outside the source tree, where a missing file shows.
