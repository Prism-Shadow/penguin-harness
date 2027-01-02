# A server checks a plugin's interfaces once per process

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `library/plugin`, `library/http`
- **PR:** [#2600](https://github.com/Prism-Shadow/penguin-harness/pull/2600)

[中文版](2026-12-30-interface-check-once.zh.md)

Starting or reloading an App compared every plugin's interfaces with the platform's through the TypeScript compiler, also when neither had changed. The plugin loader now remembers, for the life of the process, which comparisons the compiler accepted. A changed interface is compared again, and one that does not fit is compared every time.
