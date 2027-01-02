# 为同名重建的工作台分配新的页面 ID

- **Date:** 2026-12-17
- **Type:** fix
- **Scope:** `library/workbench`
- **PR:** [#2292](https://github.com/Prism-Shadow/penguin-harness/pull/2292)

[English](2026-12-17-workbench-page-lifetime.md)

工作台目录删除后重建，即使文件内容完全相同，重新打开时也会获得新的 `pageId`。重载仍在运行的工作台会保留原 ID。
