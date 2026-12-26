# The conversation moves with the sidebar without being drawn again

- **Date:** 2026-12-22
- **Type:** perf
- **Scope:** `kit`

[中文版](2026-12-22-conversation-moves-without-redrawing.zh.md)

Dragging the sidebar's edge beside a conversation takes about a tenth less work. The conversation moves a little on every step, and all of its visible text had been drawn again each time.

## Details

- In a scripted drag beside a conversation of 70 turns, 12 to 21 frames took more than 6 ms instead of 28 to 53.
- Dragging the side panel's edge costs what it did: the text wraps anew there.
- `MessageScrollerContent` draws its rows relative to itself. What rows draw beside the column, such as focus rings and marks in the margin, is not cut.
