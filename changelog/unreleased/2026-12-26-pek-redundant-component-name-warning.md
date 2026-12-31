# Warn when an explicit `@Component` name repeats its class name

- **Date:** 2026-12-26
- **Type:** feature
- **Scope:** `toolchain`
- **PR:** [#2542](https://github.com/Prism-Shadow/penguin-harness/pull/2542)

[中文版](2026-12-26-pek-redundant-component-name-warning.zh.md)

`pek build` (`gen-ifaces`) now prints a non-blocking warning to stderr when an explicit `@Component({ name })` matches the declared class name, pointing at the file and line and advising to omit only `name`. Genuine component aliases and implicit `@Component()` declarations remain silent, invalid `meta.key` overrides still report only their error, and the exit status and generated `ifaces.json` are unchanged.
