# The docs name `penguin-kit build` as the plugin build command

- **Date:** 2026-12-09
- **Type:** process
- **Scope:** `docs`, `skills`, `plugins`, `core`, `server`
- **PR:** [#2096](https://github.com/Prism-Shadow/penguin-harness/pull/2096)

[中文版](2026-12-09-penguin-kit-build-docs.zh.md)

The docs, the `penguin-plugin` and `penguin-testing-electron` Skills, the plugin library README and the messages that say how to build a plugin package now name `penguin-kit build`, the command `@prismshadow/penguin-core` ships for writing `ifaces.json`. This covers a package's `build` script, the fallback when `penguin plugin build` has no generator, and the refusal of an unbuilt upload or link. `penguin-gen-ifaces` still works as an alias of `penguin-kit build`, so existing build scripts need no change.
