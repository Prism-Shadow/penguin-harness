# 应用的阅读与 Markdown 辅助代码不再来自旧组件库

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`, `messaging`, `session`, `workspace`

[English](2026-12-25-reading-helpers.md)

页内查找、代码着色、文档大纲、回复的 Markdown 和悬停提示背后的代码，不再来自 `@prismshadow/penguin-ui`。只有一处看起来不同：查找的匹配项在所有主题里都用同一种蓝色标出，比原来稍淡，当前匹配项仍然更醒目。

## 细节

- 不绘制界面的辅助代码放在 `packages/web/src/lib`（`find-*`、`highlight/`、`reading/`、`markdown/`、`hint-text`、`esc-layers`）；业务库从 `@prismshadow/penguin-web/internal` 导入。
- 回复与聊天渠道共用的 Markdown 语法是 `@prismshadow/penguin-library-messaging/chat-markdown`。
- 回复逐步显现的代码在 `library/session/src/web/chat/stream`。
- 组件库导出 `paintFind`：你自己的查找用 `useFind` 的颜色标出匹配项，并与页面上的其他查找并存。
- 用 `@prismshadow/penguin-ui` 构建的插件面板保留代码着色和复制按钮。
