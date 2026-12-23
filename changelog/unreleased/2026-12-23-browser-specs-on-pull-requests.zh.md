# PR 会在浏览器中验证日常对话流程

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `ci`, `web`
- **PR:** [#2438](https://github.com/Prism-Shadow/penguin-harness/pull/2438)

[English](2026-12-23-browser-specs-on-pull-requests.md)

`browser-smoke` 任务新增 15 个浏览器测试：发送与草稿、停止、压缩、请求错误、分叉、文件面板、进程、侧栏的工作区分组，以及页面切换。模型仍使用脚本模拟。本地可用 `pnpm --filter @prismshadow/penguin-web test:e2e:pr` 运行同一组测试。
