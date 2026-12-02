# 插件从宿主领取路由组，检查器钉住插件边界

- **Date:** 2026-11-30
- **Type:** refactor
- **Scope:** `server`, `plugins`, `scripts`
- **PR:** [#2002](https://github.com/Prism-Shadow/penguin-harness/pull/2002)

[English](2026-11-30-plugin-route-mounts-and-boundary-checker.md)

提供 HTTP 的插件现在绑定一个 mount，而不是自己建路由组：宿主用它自己的 Hono 副本创建每一个组，经 `RouteMount`（来自发布面 `@prismshadow/penguin-server/plugin`）递给插件，因此插件的 bundle 不携带 Hono，也不携带 `library/*` 包。代码半仍是裸 Hono 应用的既有贡献照旧挂载，其错误交给 App 的处理器。发布面同时补上浏览器插件过去从 library 包直接导入的机器与设置词汇。

新的检查器（`scripts/check-plugin-boundary.mjs`，以 `check:plugin-boundary` 挂进 CI）按带能力所有者豁免的黑名单执行同一条边界：插件不得值导入 `hono`，不得值导入私有 `library/*` 包，不得跨插件导入，不得触及官方 `/api` 与 `/plugin` 面之外的服务端内部，不得直接调用 `resources.claim()`。`--check-libraries` 对 `library/*` 之间的跨包值导入按只缩不涨的棘轮基线审计；`plugins/*` 目前为零。

## 细节

- 发布面新增 `RouteGroup` 与 `RouteMount`（宿主的路由器与填装它的 mount），以及值 `readResourceLimit`、`DEFAULT_BROWSER_LIMIT`、`BROWSER_EXTENSIONS_KEY` 与 `BrowserExtensionsRepo`。每个都由传入的参数计算得出，插件 bundle 里的副本不会分裂状态。
- 提供 HTTP 的四个内置插件（`browser-automation`、`multimodal-tools`、`storage`、`task-manager`）改为绑定 mount；浏览器插件经发布面读取资源限额与浏览器扩展助手。
- 基线（`scripts/plugin-boundary-baseline.json`）记录仓库今天携带的 library 跨包导入边（54 对 / 215 个值导入）与零插件违例。
