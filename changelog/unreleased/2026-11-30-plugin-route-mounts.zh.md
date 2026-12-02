# 插件经 RouteMount 从宿主领取路由组

- **Date:** 2026-11-30
- **Type:** refactor
- **Scope:** `server`, `plugins`
- **PR:** [#2002](https://github.com/Prism-Shadow/penguin-harness/pull/2002)

[English](2026-11-30-plugin-route-mounts.md)

提供 HTTP 的插件现在绑定一个 mount，而不是自己建路由组：宿主用它自己的 Hono 副本创建每一个组，经 `RouteMount`（来自发布面 `@prismshadow/penguin-server/plugin`）递给插件，因此插件的 bundle 不携带 Hono，也不携带 `library/*` 包。代码半仍是裸 Hono 应用的既有贡献照旧挂载，其错误交给 App 的处理器。发布面同时补上浏览器插件过去从 library 包直接导入的机器与设置词汇。

## 细节

- 发布面新增 `RouteGroup` 与 `RouteMount`（宿主的路由器与填装它的 mount），以及值 `readResourceLimit`、`DEFAULT_BROWSER_LIMIT`、`BROWSER_EXTENSIONS_KEY` 与 `BrowserExtensionsRepo`。每个都由传入的参数计算得出，插件 bundle 里的副本不会分裂状态。
- 提供 HTTP 的四个内置插件（`browser-automation`、`multimodal-tools`、`storage`、`task-manager`）改为绑定 mount；浏览器插件经发布面读取资源限额与浏览器扩展助手。
