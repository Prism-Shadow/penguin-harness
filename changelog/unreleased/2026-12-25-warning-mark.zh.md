# 警告图标有了自己的颜色

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `kit`, `web`, `session`

[English](2026-12-25-warning-mark.md)

`text-warning-mark` 用于表示警告的图标或圆点。它比给文字用的 `text-warning-ink` 浅，在每个主题的每种底色上对比度都不低于 3:1。应用和组件库里所有表示警告或等待你处理的图标，现在都用这个颜色；此前不少图标在 Frost 浅色模式下只有 1.7:1。界面规则检查不再允许图标使用 `text-warning`。
