# 修复 Windows Alt 弹出菜单栏、副窗口 F12 目标与 F11 全屏恢复按钮

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[English](2026-12-25-windows-desktop-alt-menu-and-fullscreen.md)

Windows 桌面端单按 `Alt` 不再弹出隐藏菜单栏。副窗口按 `F12` 改为切换当前窗口的开发者工具，自定义标题栏恢复按钮也可退出 `F11` 全屏。

## 细节

- `main.ts` 与 `util.ts` 将 `autoHideMenuBar` 改为 `false`，`hideMenuBar` 显式关闭自动隐藏。现在仅 `F10` 可切换菜单栏。
- `main.ts` 的 `toggleDevTools` 改为操作当前触发快捷键的 `target` 窗口，不再固定切换主窗口。
- `window-controls.ts` 支持退出全屏，并监听全屏事件以同步恢复按钮状态。
- 更新 `window-controls.test.ts` 与 `util.test.ts` 单元测试。
