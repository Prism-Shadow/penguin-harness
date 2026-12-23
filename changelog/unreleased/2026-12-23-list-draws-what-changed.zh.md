# 有新对话进来时，侧边栏不再整个重画

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`

[English](2026-12-23-list-draws-what-changed.md)

在其他窗口或用 `penguin chat` 新建对话时，侧边栏以前会把所有对话重画一遍，对话多时窗口会卡一下。现在只画有变化的对话。
