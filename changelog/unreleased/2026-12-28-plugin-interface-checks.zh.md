# 减少插件重载时的接口检查耗时

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `library/http`
- **PR:** [#2568](https://github.com/Prism-Shadow/penguin-harness/pull/2568)

[English](2026-12-28-plugin-interface-checks.md)

重载插件时，接口检查不再反复校验 TypeScript 自带的标准库。即使双方的接口声明完全相同，检查仍会报告声明内部的错误。
