# 为同名重建的工作台分配新的页面 ID

- **Date:** 2026-12-17
- **Type:** fix
- **Scope:** `library/workbench`
- **PR:** [#2292](https://github.com/Prism-Shadow/penguin-harness/pull/2292)

[English](2026-12-17-workbench-page-lifetime.md)

修复了工作台目录删除后同名重建会沿用原页面 `pageId` 的问题。在原目录中禁用再启用工作台，仍保留原 ID。
