# 对话区域的焦点环完整显示

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `kit`

[English](2026-12-23-conversation-focus-ring-whole.md)

使用键盘滚动对话时，外围的焦点环会显示在消息之上。此前代码块等带底色的内容经过边缘时，会遮住焦点环的一部分。

## 细节

- 焦点环改由 `MessageScroller` 为其中的滚动区域绘制。
