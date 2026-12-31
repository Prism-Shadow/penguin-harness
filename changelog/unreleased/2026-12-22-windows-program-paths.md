# Windows desktop updates handle long program paths

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2364](https://github.com/Prism-Shadow/penguin-harness/pull/2364)

[中文版](2026-12-22-windows-program-paths.zh.md)

Fixed a Windows update failure that could leave the previous version installed and ask you to close PenguinHarness after it had already exited. Setup can replace an unmodified 0.2.21, 0.2.22 or 0.2.23 installation in place even when a bundled file exceeds the traditional Windows path limit. The new uninstaller also handles long paths and keeps files outside the program inventory.
