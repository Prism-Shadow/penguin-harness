# 全屏时关闭窗口不再留下黑屏

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2358](https://github.com/Prism-Shadow/penguin-harness/pull/2358)

[English](2026-12-23-close-in-full-screen.md)

在 macOS 上，桌面应用处于全屏时关闭窗口，现在会先退出全屏再收起窗口。此前窗口直接消失，留下一个空白的黑色全屏空间。
