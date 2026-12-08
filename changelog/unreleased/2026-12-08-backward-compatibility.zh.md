# 向后兼容：仍带 `cover` 的市场文档

- **Date:** 2026-12-08
- **Type:** process
- **Scope:** `server`, `landing`
- **PR:** [#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073)

[English](2026-12-08-backward-compatibility.md)

## 兼容的旧形态

插件条目仍带 `cover { src, thumb?, tone? }` 的插件市场文档（schema 1）。社区仓库已发布的 `assets/plugins/market.json` 目前仍带这一字段。自 [#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073) 起插件封面由页面绘制，或取自新字段 `coverShot` 指明的插件自身截图，服务端与公开站点的构建对这一字段静默忽略：不校验、不保留、不返回（`/api/plugins/market` 不再给出任何封面，图片路由也不再提供封面路径）。无论 `cover` 是什么形状，文档都不会因它而被拒用。内嵌的一份 `library/plugin/src/builtin-market.json` 已不带 `cover`，`scripts/sync-market-assets.mjs` 刷新它时也会去掉这一字段。

## 生效范围

服务端的市场文档读取（`library/plugin/src/market.ts`）与公开站点构建时的读取（`packages/landing/scripts/hub/market.mjs`），对已发布的文档、本地 `PENGUIN_MARKET_DOC` 与内嵌的一份均适用。

## 用户是否需要操作

不需要。

## 何时可以移除

社区市场文档不再携带 `cover` 之后即可移除，最迟在 1.0（兼容代码保留到下一个主版本）。移除时 `cover` 即与其他未知键一样被忽略（读取方本就忽略未知键），只需删去两处代码旁的说明。
