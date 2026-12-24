# 会话信息和列表选项打开得更快

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `library/session`

[English](2026-12-25-popups-render-alone.md)

以前打开或关闭会话信息时，整个对话页面都会重新绘制；打开对话列表的选项时，整个侧栏也会重新绘制。现在只绘制弹出的内容和它的按钮。
