# 旧版 Workbench TSX 页面自动迁移至 UI 组合原语与具名图标

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `server`, `workbench`
- **PR:** [#2016](https://github.com/Prism-Shadow/penguin-harness/pull/2016)

[English](2026-12-02-workbench-ui-auto-migration.md)

在 Workbench 加载与 `.zip` 归档导入流程中新增旧版 `@prismshadow/penguin-ui` TSX 页面自动 AST 迁移，将旧版属性式封装组件与图标字典查询升级至 `@prismshadow/penguin-ui/primitives` 与 `@prismshadow/penguin-ui/icons`，要求在落盘前先将迁移前源码成功提交至 `agent_state.git/` 版本历史，并在预编译校验或历史写入失败时保持原文件不变。详见[本批次的向后兼容](2026-12-02-backward-compatibility.zh.md)。

## 细节

- 在 `@prismshadow/penguin-library-workbench/compile-ui` 中新增 `migrateWorkbenchUi` 与 `transformWorkbenchUiSource`，将 `<Modal>`、`<ConfirmModal>`、`<Dropdown>`、`<Menu*>`、`<Notice*>`、`<FieldLabel>`、属性式 `<CardHeader>` / `<Tabs>`、`<GlyphIcon>` 及根入口原语导入改写至 `/primitives` 与 `/icons`，同时将 `Prose` 与专用标记组件保留在 `@prismshadow/penguin-ui` 根入口。
- 在 Workbench 目录外暂存改写后的 TSX 源码并先通过 `compileWorkbenchUi` 执行严格类型校验，若仍存在编译诊断则丢弃暂存副本且不改动磁盘上的用户文件。
- 在 `packages/server/src/workbenches/service.ts` 加载链路接入 `migrateWorkbenchUi`，使磁盘存量 Workbench 与 `.zip` 导入的 Workbench 在写入升级源码前先将原始快照记录到 `agent_state.git/`。
