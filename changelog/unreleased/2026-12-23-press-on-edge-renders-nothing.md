# Dragging a panel's edge starts at once

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-23-press-on-edge-renders-nothing.zh.md)

Pressing the edge of the side panel no longer holds up the start of the drag. When you had last worked in the panel, the press passed the focus to the conversation, and both were rendered again before the edge could move.

## Details

- The press took about 21 ms of script in a long conversation with a file open beside it. Now it renders nothing.
- Sizing a panel leaves the page at work as it is: its shortcuts and the window's title stay.
