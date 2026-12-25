# An error message stays until you close it, or until its cause is over

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `kit`, `web`

[中文版](2026-12-25-errors-stay.zh.md)

An error in the corner of the window used to go after a few seconds, read or not. Now it stays until you close it. It goes by itself once the same request works or the connection is back.

## Details

- The same error twice is one message, not a pile.
- Other messages stay five seconds; one with a button stays until you press it or close it. Undo keeps its own time.
- A message never lies on the message box, the send button or a dialog's buttons. While one stands over the end of a page, the page scrolls a little further, so a Save there comes free.
- For pages written with the kit: `toast.error`, and any toast with an action, now stays by default. `duration` changes that.
