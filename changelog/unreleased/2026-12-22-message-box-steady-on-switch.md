# The message box no longer jumps when you switch conversations

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-22-message-box-steady-on-switch.zh.md)

When you opened another conversation, its message box was drawn folded for one frame and open in the next, which pushed the text up. It now has its final height from the first frame: open at the conversation's end, folded where you had left the conversation scrolled up.
