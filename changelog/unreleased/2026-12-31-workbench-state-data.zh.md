# Workbench 文档改存到应用数据目录

- **Date:** 2026-12-31
- **Type:** fix
- **Scope:** `library/workbench`, `packages/server`

[English](2026-12-31-workbench-state-data.md)

Workbench 和 Kit 将文档保存在各自数据目录下的 `state.json`。打开已有应用时会迁移旧文档，该文件名由 Host 保留。若恢复的源码中也有旧文档，以数据目录中的文档为准。Kit 不会把预览包中的同名文件当作用户数据。

`getState` 和 `setState` 保留到 v0.3.0。
