# The right panel stays wide enough to use

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-24-panel-least-width.zh.md)

In a narrow window, opening the sidebar beside the right panel squeezed the panel to as little as 127 px at the largest text size. The panel now has a least width that grows with the text size. Where the sidebar, the conversation and the panel don't all fit, the sidebar you open takes the panel's place: the divider in the panel's button turns dashed, its hint says why, and what runs in the panel goes on. Press that button, widen the window or hide the sidebar, and the panel comes back at the width you chose.
