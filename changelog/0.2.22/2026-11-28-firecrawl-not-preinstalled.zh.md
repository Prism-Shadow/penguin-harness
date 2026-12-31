# 默认 Agent 不再预装 Firecrawl 搜索；文档列出每个内置插件的状态

- **Date:** 2026-11-28
- **Type:** fix
- **Scope:** `server`, `cli`, `desktop`, `docs`, `ci`
- **PR:** [#1945](https://github.com/Prism-Shadow/penguin-harness/pull/1945)

[English](2026-11-28-firecrawl-not-preinstalled.md)

新 Project 的 `default_agent` 不再带 Firecrawl 搜索插件（`use-firecrawl`），只在有人从插件库安装时才装上。插件仍随产品一起分发，离线也能安装。文档的「插件」页新增一张表，列出随产品自带的插件，并注明新的 `default_agent` 装有其中哪些；页面还说明 0.2.19 之前创建的 `default_agent` 没有多模态工具，可以在「插件」页安装。

## 细节

- server、CLI、desktop、landing 与组件画廊包钉住了 `use-firecrawl` 0.2.20（PenguinHarness Apps `v2026.11.28`），它的卡片写明 `preinstall: false`。
- 已经装有 Firecrawl 搜索的 Agent 保持不变，可在 Agent 设置的「插件」里卸载。
- 多模态工具仍预装在新的 `default_agent` 上；预装测试改为直接从新 Agent 的文件里读出它的 Skill。
- 服务端的插件库测试按插件库在两种语言下核对文档中的这张表，改动「插件」页时 CI 会运行这组测试。
