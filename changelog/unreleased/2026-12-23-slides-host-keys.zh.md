# AI PPT 不再处理其他应用的按键

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `use-bento-slides`

[English](2026-12-23-slides-host-keys.md)

AI PPT 打开时，在应用页面里每按一个键，它都会报一次错。现在它会放过这样的按键；在它自己的窗口里按 ⌘S 或 Ctrl+S 仍会保存。
