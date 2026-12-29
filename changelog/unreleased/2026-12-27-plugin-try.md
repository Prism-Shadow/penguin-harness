# Try a packed plugin before publishing

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `packages/cli`, `packages/server`, `library/plugin`
- **PR:** [#2558](https://github.com/Prism-Shadow/penguin-harness/pull/2558)

[中文版](2026-12-27-plugin-try.zh.md)

Run `penguin plugin try ./plugin.tgz` to load a trusted npm archive in a temporary Home. If a server import or browser entry is missing, fix the package contents and pack it again before publishing.
