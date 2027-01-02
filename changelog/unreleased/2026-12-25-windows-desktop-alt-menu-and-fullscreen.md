# Fixed Windows Alt menu bar pop-up, secondary-window F12 DevTools, and F11 restore button

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[中文版](2026-12-25-windows-desktop-alt-menu-and-fullscreen.zh.md)

Pressing a lone `Alt` key on Windows no longer pops up the hidden menu bar. `F12` in secondary windows now toggles that window's DevTools, and the custom Restore button exits `F11` full screen.

## Details

- Changed `autoHideMenuBar` from `true` to `false` in `packages/desktop/src/main.ts` and `packages/desktop/src/util.ts`, and called `target.setAutoHideMenuBar(false)` in `hideMenuBar` so only `F10` toggles the menu bar.
- Updated `toggleDevTools` in `packages/desktop/src/main.ts` to act on the focused `target` window instead of always toggling the main window.
- Updated `packages/desktop/src/window-controls.ts` so `toggleMaximize` exits full screen when `isFullScreen()` is true, and `isMaximized` / `reportMaximized` track `enter-full-screen` and `leave-full-screen`.
- Updated unit tests in `packages/desktop/test/window-controls.test.ts` and `packages/desktop/test/util.test.ts`.
