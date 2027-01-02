# 扩展的真实服务端 e2e 重新加载 browser-automation 插件

- **Date:** 2026-12-13
- **Type:** process
- **Scope:** `browser-extension`
- **PR:** [#2188](https://github.com/Prism-Shadow/penguin-harness/pull/2188)

[English](2026-12-13-extension-real-server-e2e.md)

仅修改测试，行为不变。浏览器自动化移入预装插件 `browser-automation` 之后，`pnpm --filter @prismshadow/penguin-browser-extension e2e`（`packages/browser-extension/e2e/run.sh`）一直失败：临时服务端从未加载该插件的服务端模块，所有 `/api/builtin-browser` 路由均返回 404，运行在生成配对码一步即中止。

- `run.sh` 在真实运行前，按已安装服务端的方式在服务端入口旁暂存内置插件前缀（`scripts/stage-dev-plugins.mjs`）。临时数据根中的 Project 创建时随之列入预装插件，与真实安装一致。待暂存的插件尚未构建时，`run.sh` 先构建插件；设置 `SKIP_BUILD=1` 时则直接失败退出。
- `run.mjs` 先确认 `/api/builtin-browser` 有响应再继续，否则以失败结束，并在信息中指明未加载的插件与暂存步骤。
