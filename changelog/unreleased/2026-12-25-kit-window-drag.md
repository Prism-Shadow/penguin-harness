# The kit's bars drag a desktop window

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`, `session`, `organization`, `setting`

[中文版](2026-12-25-kit-window-drag.zh.md)

`PageBar` takes `windowDrag`, and any other box on the window's top row is marked `data-window-drag`. The kit keeps the controls on them, and the menus and dialogs over them, clickable. The app's own rule for this is gone, and the same places drag the window.
