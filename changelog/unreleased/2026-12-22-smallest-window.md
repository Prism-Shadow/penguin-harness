# The desktop app's window has a smallest size, and the bottom panel gives way before the chat

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `desktop`, `web`
- **PR:** [#2358](https://github.com/Prism-Shadow/penguin-harness/pull/2358)

[中文版](2026-12-22-smallest-window.zh.md)

The window can no longer be made smaller than 640 × 480, the size down to which every page fits. In a short window with the bottom panel open, the chat now keeps about five lines to read. Before, the panel held its height and left the chat a line or two.

## Details

- The panel gives up its height down to its row of tabs, so it can still be closed or shown in full screen. It grows back with the window.
- The same rule applies in a browser with a mouse. On a touch screen the panel keeps its height, as before.
- A preview or terminal window can still be smaller.
