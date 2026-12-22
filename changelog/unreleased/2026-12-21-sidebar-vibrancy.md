# Frost shows the macOS sidebar material behind the sidebar

- **Date:** 2026-12-21
- **Type:** feature
- **Scope:** `desktop`, `web`, `kit`, `ui`

[中文版](2026-12-21-sidebar-vibrancy.zh.md)

On macOS, with the Frost theme, the desktop window's sidebar and the chrome around the content pane are translucent over the system's sidebar material, as in Finder or Mail. The content pane, the dock, menus and dialogs stay opaque.

## Details

- A theme pack opts in through the new `--ui-shell-nav-vibrant` token (the kit's `--sidebar-vibrant`); Frost sets it in light and dark, and Primer, Console and Doodle keep the sidebar opaque.
- The material is off under macOS's "Reduce transparency", under a wallpaper, and in a browser, on Windows and on Linux.
- The window follows the system's active and inactive appearance.
- A window opens in the page's own colour. The desktop shows through once the page is on screen.
