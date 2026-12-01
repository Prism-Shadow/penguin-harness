# 官网新增 `/rsi-api` 协议展示页

- **Date:** 2026-11-29
- **Type:** feature
- **Scope:** `landing`, `ui`, `docs`, `ui-gallery`
- **PR:** [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985)

[English](2026-11-29-rsi-api-landing-page.md)

在官网新增 `/rsi-api` 路由，展示 RSI API v1 协议、三层闭环架构、交互式契约浏览器与 Adapter 快速上手，并将该页面接入全站共享导航。

## 细节

- 在 `packages/landing/src/pages/rsi-api.tsx` 新增懒加载的 `/rsi-api` 页面，并在 `packages/landing/scripts/site-routes.mjs` 注册 `/rsi-api/` 静态路由壳与 `og-rsi-api.png` 分享卡片元数据。
- 实现五个页面分区：带可回放协议闭环演示器（`RsiLoopPlayer`）的首屏、带步骤高亮的三层架构图（`RsiArchitectureDiagram`）、涵盖 11 个 `/api/rsi/v1` 方法、五域四态可见性与缺口规则、`VerificationProof` 与异常恢复的交互式契约浏览器、带可复制编码 Agent 提示词按钮（`CopyRsiPromptButton`）的两步 Adapter 快速上手，以及延伸阅读链接区。
- 在 `packages/ui/src/components/site/site-nav.tsx` 的 `SITE_PAGES`、`MORE_PAGES`、`LANDING_ROUTER_PAGES` 与 `SITE_NAV_COPY` 中加入 `rsiApi`，在 `packages/landing/src/components/footer.tsx` 补充页脚入口，并同步更新 `packages/docs` 与 `packages/ui-gallery` 的导航文案字典。
- 新增演示数据、回放控制器、路由壳元数据与站点导航单测（`rsi-api-demo.test.ts`、`rsi-api-replay.test.ts`、`route-shell.test.ts`、`site-components.test.ts`），并在 `deslop.test.ts` 中将 `rsi-api-mark.tsx` 登记为图形标识。
