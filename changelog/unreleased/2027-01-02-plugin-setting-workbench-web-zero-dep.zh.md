# 消除 plugin、setting 与 workbench 前端之间的互相依赖

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/plugin`, `library/setting`, `library/workbench`, `packages/web`
- **PR:** [#2642](https://github.com/Prism-Shadow/penguin-harness/pull/2642)

[English](2027-01-02-plugin-setting-workbench-web-zero-dep.md)

`library/plugin`、`library/setting` 与 `library/workbench` 的前端代码不再直接互相导入。插件市场页面改为通过 `requestSettings`（新增可选 `scopeId`）打开设置弹窗，不再直接挂载 `SettingsDialog`；设置页面继续集中留在 `library/setting/src/web/` 并从 `@prismshadow/penguin-server/api` 读取线协议类型；旧 `/benchmark` 重定向改为经 `@prismshadow/penguin-web/internal-hub` 调用 `installOnAgent`；`agent-plugin-groups.ts` 从 `@prismshadow/penguin-server/api` 读取 `WorkbenchInfo`。
