# 新增对接 L3 /console/v1 的 RSI 实验工作台插件

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-experiment-workbench`
- **PR:** [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985)

[English](2026-12-03-rsi-experiment-workbench.md)

在 `plugins/rsi-experiment-workbench/` 下新增 `@penguinharness/rsi-experiment-workbench`（工作台 ID 为 `rsi-experiment`），将 [penguin-harness-apps#48](https://github.com/Prism-Shadow/penguin-harness-apps/pull/48) 融入并适配至 `@prismshadow/rsi-server` 的 `/console/v1/*` 接口。工作台后端将 `{ l3_url, console_token }` 以 `0600` 权限保存于当前 Agent 的 `stateDir`（`l3-config.json`）或读取 `PENGUIN_RSI_L3_URL` 与 `PENGUIN_RSI_CONSOLE_TOKEN`，未配置时以 `503` fail closed，非 loopback 地址强制要求 `https://`，转发上游请求时剥离浏览器 Cookie 并通过 `WorkbenchResponse.stream` 透传 SSE 事件流，同时提供 Source 管理、`pr48_legacy` 与 `official` 题库导入、四阶段实验控制、Proof 展示及 Skill 部署 / 覆盖 / 回滚 / `proof-bundle` 导出界面。
