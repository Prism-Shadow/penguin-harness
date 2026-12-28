# The desktop window opens where it was closed

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2358](https://github.com/Prism-Shadow/penguin-harness/pull/2358)

[中文版](2026-12-22-window-place.zh.md)

The desktop app's window now comes back with the size and place it had when the app was quit, maximized or in full screen if it was, on the same display. Before, every start opened it at 1280 × 860 in the middle of the main display.

## Details

- With its display unplugged, the window keeps its size and opens in the middle of the main display. A display that got smaller, or a place mostly off the screen, moves the window to where all of it can be seen.
- Only the main window is remembered, the one a start opens. Windows opened with New Window open beside the one in front, in its size.
- The place is kept in `desktop-window.json` in the data root, so two installations with data roots of their own do not share it. It is written when the window has rested for a second and when it closes, not while it moves.
