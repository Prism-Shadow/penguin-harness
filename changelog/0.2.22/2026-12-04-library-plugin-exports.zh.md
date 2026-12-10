# 插件库的包导出与构建产物一致

- **Date:** 2026-12-04
- **Type:** fix
- **Scope:** `library`
- **PR:** [#2047](https://github.com/Prism-Shadow/penguin-harness/pull/2047)

[English](2026-12-04-library-plugin-exports.md)

`@prismshadow/penguin-library-plugin` 现为其导出的每个子路径构建入口：`vet`、`asset-verify` 与 `feature-resolve` 此前有 `exports` 条目却没有构建产物，`web-compile` 两者皆无；Web App 引用的 `./web/lib/plugin-source-assist` 也一并导出。新增 `scripts/check-library-exports.mjs`，在 npm packaging 作业的构建之后运行：已构建的 `library/*` 包的 `exports` 指向不存在的文件，或 `packages/*`、`library/*` 的源码引用了库包未导出的子路径时即失败。
