# Electron 测试插件又能打开设置了

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `plugins/penguin-testing-electron`

[English](2026-12-25-testing-driver-settings.md)

- `openSettings` 一直在等旧的设置弹窗，因此总是失败。现在它按地址打开设置页面，中英文界面都可以，全新实例的第一个窗口也可以。
- `page` 选项指定打开哪一页：八个页面之一，例如 `access`；或用 `plugins/<包名>` 打开某个插件的选项。它取代了 `section`。
