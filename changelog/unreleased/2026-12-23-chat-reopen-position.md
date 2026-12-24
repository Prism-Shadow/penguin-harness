# A finished conversation opens at its end

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/session`, `ui`
- **PR:** [#2440](https://github.com/Prism-Shadow/penguin-harness/pull/2440)

[中文版](2026-12-23-chat-reopen-position.zh.md)

A finished conversation with a long code block often opened far above its end, with the last reply out of sight. The view is now at the end every time, at any window size and on a phone.

## Details

- The same happened when a side panel was opened beside a conversation: the next message sent, and its reply, stayed below the view. Both are now in view.
- Only a scroll the reader makes ends following the end of a conversation. When the content is redrawn and the browser moves the view for a moment, the view goes back to the end.
- A reader who scrolled up, with the wheel, a finger, the keyboard, the scrollbar, the find bar, the outline or a screen reader, stays there.
- A code block in a reply keeps the height of its lines while its colours are put in. It used to stand at 400 px for one frame, which moved everything below it.
