# 隐藏后立刻恢复的应用以最后一次操作为准

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/workbench`

[English](2026-12-29-app-center-switch-at-once.md)

在应用中心隐藏一个应用，并在服务器应答之前将其恢复，应用可能仍处于隐藏状态。现在两次操作按发出的先后写入，应用列表也不再等待尚未写完的操作。

应用还可以在 package.json 中指定一个 Lucide 图标：`"icon": "chart-column"`，并用 `"iconHue"` 指定图标底色。
