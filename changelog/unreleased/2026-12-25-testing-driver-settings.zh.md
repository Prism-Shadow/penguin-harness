# Electron 测试插件又能打开设置了

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `plugins/penguin-testing-electron`

[English](2026-12-25-testing-driver-settings.md)

- 设置现在是页面，不再是对话框，因此 `openSettings` 直接打开它的地址：两种界面语言都可用，也可以在全新实例的第一个窗口里使用。
- `page` 选项指定打开哪一页：八个页面之一，例如 `access`；或用 `plugins/<包名>` 打开某个插件的选项。它取代了 `section`。
