# Changes made in a row can be undone in a row

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `web`

[中文版](2026-12-23-undo-in-a-row.zh.md)

The line with Undo knew only the last change: after archiving two chats, only the second could be brought back. Undoing now brings back the line of the change before it, so ⌘Z (Ctrl+Z) or the button goes on until all are undone. When the line leaves after ten seconds, none can be undone any more.

## Details

- A click on Undo leaves the focus where it was, in the message box or on a card.
