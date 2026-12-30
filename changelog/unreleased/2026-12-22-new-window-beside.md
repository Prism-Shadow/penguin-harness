# A new window opens beside the one in front, without a white flash

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2358](https://github.com/Prism-Shadow/penguin-harness/pull/2358)

[中文版](2026-12-22-new-window-beside.zh.md)

In the desktop app, **New Window** and a chat's **Open in a new window** now open on the display you are working on, in the size of the window in front and a step beside it. Before, every new window opened at the center of the main display, exactly over the last one.

## Details

- Windows opened one after the other each step down and to the right of the last one, and start again at the top when they would leave the screen.
- The window appears once its page has been drawn. Before, it stood empty and white for a moment, in a dark theme too.
