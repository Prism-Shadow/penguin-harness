# Skip duplicate server launches on an occupied data root

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `server`
- **PR:** [#2366](https://github.com/Prism-Shadow/penguin-harness/pull/2366)

[中文版](2026-12-22-server-launch-check.zh.md)

Stopped `penguin server` and `penguin web` from starting a child process when another server held the data root but the CLI could not reach it. Both commands reported the conflict and exited with code 1.
