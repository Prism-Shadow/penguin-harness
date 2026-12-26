# A long queue no longer pushes the message box out of the window

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-23-long-queue-scrolls.zh.md)

Each message you queue during a run gets a row above the message box. With twelve or more waiting in a window of ordinary height, the rows covered the conversation and pushed the message box out of sight. Now at most four rows and part of a fifth show, fewer in a low window, and you scroll to the others.

## Details

- A queued row says "After this run" and then your message. A longer sentence used to stand in front and left no room for the message in a narrow column.
- Messages for the running Agent and messages for after the run share one list and one limit.
- On a phone the status has a line of its own above the message.
- While a run goes on, a narrow message box shows "Type a message" where the longer hint has no room, instead of nothing.
- In a new chat, the expanded message box stays below the notices at the top of the window.
