# In a low window the message box and the bottom panel hold still

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/session`, `web`

[中文版](2026-12-23-low-window-steady.zh.md)

In a low window with the bottom panel open, Send stays in view. A long message gives way first: its text scrolls inside the box, and the row under the box and the notices above it keep their place. Before, this held only in a window narrower than 1024 px, where the panel's edge could also jump up and down.

- Each window size has one arrangement, whichever way the window was resized to it.
- The right panel has a least width that grows with the text size, and the conversation beside it keeps its reading width.
- The bottom panel's least height on a touch screen leaves room for a row under the panel's own bars.
