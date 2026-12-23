# Restart after a hot update renamed `ProjectsModule`

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2406](https://github.com/Prism-Shadow/penguin-harness/pull/2406)

[Chinese version](2026-12-23-restart-after-projects-module-rename.zh.md)

Fixed a failure that appeared only on restart. The server accepted a hot update that renamed `ProjectsModule` and kept serving requests, but looked for `Access` under the old module name the next time it started.
