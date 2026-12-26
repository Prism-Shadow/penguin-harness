# The Files panel is readable at large text sizes

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `workspace`

[中文版](2026-12-23-files-panel-large-text.zh.md)

At the largest text size a Files panel of 480 to 600 px still put the list beside the preview, which left the open file's name two characters and cut the hint in the search box. The panel now shows the list or the preview, one at a time, until both have room at the chosen text size, and the search box becomes a button before its hint is cut.
