# The macOS sidebar material follows the app's light or dark mode

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `desktop`, `web`

[中文版](2026-12-22-sidebar-material-appearance.zh.md)

With the Frost theme on macOS, the sidebar's material is now drawn in the app's own light or dark mode. Before, macOS drew it in the system's mode, so an app set to light on a dark Mac had no material.

## Details

- The desktop window takes the app's mode as its appearance, and follows the system again when the app is set to "follow the system". The choice is kept, so the next launch opens in it.
- Changing the mode in one window changes it in every window of the app. A page that never reports a mode, such as an older server's, follows the system.
- The window's native menus and the start window take the app's mode too, and so do pages in the built-in browser that follow `prefers-color-scheme`.
