# 机器繁忙时，构建仍会记录自己的版本来源

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `scripts`, `core`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2379](https://github.com/Prism-Shadow/penguin-harness/pull/2379)

[English](2026-12-22-build-keeps-its-revision.md)

构建时只给 Git 两秒来回答代码的来源。同时运行多个构建的机器很容易超过两秒，构建出的 CLI、服务器或应用就会报告一个不带提交描述的版本。现在构建最多等待两分钟；`penguin version` 本身仍在两秒后放弃。
