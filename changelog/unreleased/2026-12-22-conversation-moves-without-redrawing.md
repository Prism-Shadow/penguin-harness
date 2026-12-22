# The conversation moves with the sidebar and the panel without being drawn again

- **Date:** 2026-12-22
- **Type:** perf
- **Scope:** `kit`

[中文版](2026-12-22-conversation-moves-without-redrawing.zh.md)

Dragging the sidebar's edge or the side panel's edge beside a conversation takes less work per frame. The conversation moves a little on every step, and all of its visible text had been drawn again each time.

## Details

- `MessageScrollerContent` draws its rows relative to itself. What rows draw beside the column, such as focus rings and marks in the margin, is not cut.
