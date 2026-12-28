# Load active plugins from one installation prefix

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/plugin`, `server`
- **PR:** [#2546](https://github.com/Prism-Shadow/penguin-harness/pull/2546)

[中文版](2026-12-25-plugins-lock.zh.md)

Penguin now installs required and enabled built-in plugins alongside user packages in `<root>/plugins/`. On restart, `plugins.lock` supplies the names of optional plugins selected on this machine before the Project services are available. The npm prefix records package sources and versions.
