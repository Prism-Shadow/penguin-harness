# 向后兼容：仍带 `cover` 的市场文档；未记录插件版本的 Agent 插件副本；未记录 `handoff` 的压缩

- **Date:** 2026-12-08
- **Type:** process
- **Scope:** `core`, `server`, `web`, `landing`, `trace`
- **PR:** [#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073), [#2087](https://github.com/Prism-Shadow/penguin-harness/pull/2087), [#1950](https://github.com/Prism-Shadow/penguin-harness/pull/1950)

[English](2026-12-08-backward-compatibility.md)

本批次兼容三种旧形态，各有自己的生效范围与移除条件。

## 1. 仍带 `cover` 的市场文档（[#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073)）

### 兼容的旧形态

插件条目仍带 `cover { src, thumb?, tone? }` 的插件市场文档（schema 1）。社区仓库已发布的 `assets/plugins/market.json` 目前仍带这一字段。自 [#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073) 起插件封面由页面绘制，或取自新字段 `coverShot` 指明的插件自身截图，服务端与公开站点的构建对这一字段静默忽略：不校验、不保留、不返回（`/api/plugins/market` 不再给出任何封面，图片路由也不再提供封面路径）。无论 `cover` 是什么形状，文档都不会因它而被拒用。内嵌的一份 `library/plugin/src/builtin-market.json` 已不带 `cover`，`scripts/sync-market-assets.mjs` 刷新它时也会去掉这一字段。

### 生效范围

服务端的市场文档读取（`library/plugin/src/market.ts`）与公开站点构建时的读取（`packages/landing/scripts/hub/market.mjs`），对已发布的文档、本地 `PENGUIN_MARKET_DOC` 与内嵌的一份均适用。

### 用户是否需要操作

不需要。

### 何时可以移除

社区市场文档不再携带 `cover` 之后即可移除，最迟在 1.0（兼容代码保留到下一个主版本）。移除时 `cover` 即与其他未知键一样被忽略（读取方本就忽略未知键），只需删去两处代码旁的说明。

## 2. 未记录插件版本的 Agent 插件副本（[#2087](https://github.com/Prism-Shadow/penguin-harness/pull/2087)）

### 兼容的旧形态

在安装开始记录插件 npm 版本之前装到 Agent 上的插件副本：不带 `plugin_version` 的 Skill `SKILL.md`、不带 `plugin_version` 的 `hooks.json`、不带 `pluginVersion` 的工作台安装回执 `.plugin.json`、不带 `pluginVersion` 的 MCP Server 条目。这样的副本照常加载、运行与更新。清单不为它返回 `pluginVersion`，它的行与**改用插件库版本**的确认与原来完全相同。不做迁移，重新安装该插件即写上这一字段。旧版本程序遇到带该字段的副本时忽略它。同一插件的各部件记录的版本不一致时，视为未记录。

### 生效范围

`@prismshadow/penguin-core` 中已装部件的读取（Skill frontmatter、钩子清单、工作台回执、MCP 条目），Agent 插件清单，以及 Agent 设置的插件页（`library/plugin/src/web/agent-plugin-groups.ts`、`library/agent/src/web/agents/agent-plugin-version.ts`）。

### 用户是否需要操作

不需要。在 Agent 上重新安装插件后，它的行就会显示版本，但这不是必需的。

### 何时可以移除

没有需要移除的东西。字段只增不改，字段缺失是正常且永久的形态：手写的 Skill 或钩子包从来没有它。日后没有需要清理的兼容分支。

## 3. 未记录 `handoff` 的压缩（[#1950](https://github.com/Prism-Shadow/penguin-harness/pull/1950)）

### 兼容的旧形态

`compaction_end.handoff` 出现之前写下的 Trace。压缩以哪种方式完成仍只由错误对决定，这样的记录读起来与原来相同。压缩行没有 `handoff` 时，Web App 的「交接说明」一节照旧从下一个上下文开头的文本推算。回放从不读取 `handoff`：重新打开待续的上下文时，其开头按本批次之前的方式重新生成，新旧 Trace 一致，因此只有一条回放路径，无需迁移。

### 生效范围

Web App 的流模型（`packages/web/src/lib/amsp/stream-model.ts`）中的压缩行。引擎与回放不需要兼容代码。

### 用户是否需要操作

不需要。

### 何时可以移除

1.0 时移除（兼容代码保留到下一个主版本）。移除后压缩行只从 `handoff` 读取交接说明，早于本批次的 Trace 显示的压缩行将不再有「交接说明」一节。回放是否改为读取 `handoff` 是另一项、以后再定的决定，不属于这次移除。
