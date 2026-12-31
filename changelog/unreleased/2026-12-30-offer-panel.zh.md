# 插件可以提供面板而不改变窗口布局

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `web-plugin`, `web`

[English](2026-12-30-offer-panel.md)

插件的网页部分除了 `openPanel`，现在还有 `offerPanel`，用于没有人要求打开的面板，例如 Agent 开始使用浏览器时的浏览器面板。它的参数相同。窗口放不下时，那一侧的按钮会提示面板已经在那里，页面不会移动。

没有用户操作时调用 `openPanel`，效果与 `offerPanel` 相同。用户在同一个对话里按下按钮或快捷键后的一秒内才算主动要求；在文本框里打字不算。
