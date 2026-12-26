# The terminal follows the panel while it is being resized

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `terminal`

[中文版](2026-12-22-terminal-follows-the-panel.zh.md)

Lines in a terminal wrap at the panel's edge while the edge is dragged. They had stayed as they were until the hand rested, cut off by as much as 180 px.

## Details

- The shell is still told of the new size once, when the panel rests. Full-screen programs such as `less` or `vim` are told during the drag, one size for each time they draw.
- The line the cursor is on is never cut short, and nothing in the scrollback is lost when the panel gets wide again.
- On touch devices the terminal refits when the panel rests, as before.
