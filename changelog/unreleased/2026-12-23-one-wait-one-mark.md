# A chat's mark no longer flickers while you answer its questions

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-23-one-wait-one-mark.zh.md)

When a chat asks for several permissions in a row, the hourglass now stays from the first question to your last answer.

## Details

- The mark beside a chat in the sidebar, the state at the top of the chat and the line above its steps used to turn to "Running" and back at every answer, for as little as a thirtieth of a second. They now turn to "Running" when a command you allowed takes longer than a second.
- The same mark no longer turns to "Ended, unread" and back when a message you sent during a run starts right after it.
- A new question still shows at once. A run that ends shows its result a moment later than before, about a third of a second.
