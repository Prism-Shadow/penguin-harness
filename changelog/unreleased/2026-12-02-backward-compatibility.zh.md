# 本批次的向后兼容

- **Date:** 2026-12-02
- **Type:** process
- **Scope:** `server`, `workbench`
- **PR:** [#2016](https://github.com/Prism-Shadow/penguin-harness/pull/2016)

[English](2026-12-02-backward-compatibility.md)

[旧版 Workbench TSX 页面自动迁移至 UI 组合原语与具名图标](2026-12-02-workbench-ui-auto-migration.zh.md) 的兼容处理集中记录在这里。

## Agent Workbench 中的旧版 `@prismshadow/penguin-ui` TSX 页面

在 `@prismshadow/penguin-ui/primitives` 与 `@prismshadow/penguin-ui/icons` 引入前创建或导出的 Agent Workbench，其 `ui/` 下的 TSX 页面从 `@prismshadow/penguin-ui` 根入口导入属性式封装（`Modal`、`ConfirmModal`、`Dropdown`、`Menu*`、`Notice*`、`FieldLabel`、`GlyphIcon`）与 `ICONS` 路径字典。不同于绑定自身 `.harness/plugin.d.ts` 快照的 Workbench 服务端入口，`ui/` 页面在每次加载时针对当前服务端携带的实时页面运行时编译。

当服务端页面运行时提供 `@prismshadow/penguin-ui/primitives` 与 `@prismshadow/penguin-ui/icons` 时，`migrateWorkbenchUi`（`library/workbench/src/migrate-ui.ts`）会在隐藏暂存目录中将上述 `ui/*.tsx` 与 `ui/*.ts` 源码改写为组合原语与具名图标，经 `compileWorkbenchUi` 整批预检通过并先将迁移前源码成功提交至 `agent_state.git/` 后再原子落盘。若用户通过版本回滚恢复迁移前的修订版本，磁盘上的旧版源码会通过 `.pinned-ui-revision` 原样保留，同时在 `.build/<revision>/ui/` 中编译出可运行的迁移产物。

## 生效范围

所有数据根中持有包含 `ui/` TSX 页面的存量 Workbench，或导入旧版 `.zip` Workbench 归档的 Agent。

## 用户需要做什么

无需操作。

## 何时移除

保留到 1.0。待 1.0 之前编写的旧版 `@prismshadow/penguin-ui` Workbench 完成升级后，由准备 1.0 的人删除 `library/workbench/src/migrate-ui.ts`、`library/workbench/src/migrate-ui-icons.ts`、`library/workbench/src/compile-ui.ts` 中的对应重导出、`library/workbench/src/store.ts` 中的 `PINNED_UI_REVISION_MARKER`，以及 `packages/server/src/workbenches/service.ts` 中的 `migrateWorkbenchUi` / `compilePinnedWorkbenchUi` 调用和相关测试。
