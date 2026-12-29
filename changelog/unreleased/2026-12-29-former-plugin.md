# The former Git plugin no longer shows as an error after an update

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/plugin`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[中文版](2026-12-29-former-plugin.zh.md)

Versions 0.2.21 to 0.2.23 listed `agent-state-git` in every new Project. It is no longer part of PenguinHarness, so after an update the Plugins page showed it with the error that it is not installed on this machine. It is now left out of the page and the log. The Project's config keeps the entry, so an earlier version that opens the same data still finds it.
