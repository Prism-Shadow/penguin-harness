# 登录失效后，已打开的页面直接回到登录页

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2431](https://github.com/Prism-Shadow/penguin-harness/pull/2431)

[English](2026-12-22-signed-out-page.md)

页面打开并使用期间，如果登录过期或被服务器终止，页面此前会一直提示「网络错误」，直到离开窗口再返回才恢复；现在会立即回到登录页。
