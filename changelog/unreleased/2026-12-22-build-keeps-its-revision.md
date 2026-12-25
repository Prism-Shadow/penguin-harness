# A build on a busy machine keeps its revision

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `scripts`, `core`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2379](https://github.com/Prism-Shadow/penguin-harness/pull/2379)

[中文版](2026-12-22-build-keeps-its-revision.zh.md)

A build gave Git two seconds to say what it was built from. On a machine running several builds that passed easily, and the finished CLI, server or app reported a version without its commit description. Builds now wait up to two minutes; `penguin version` itself still gives up after two seconds.
