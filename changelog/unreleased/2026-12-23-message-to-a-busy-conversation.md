# A message to a conversation that is already answering is no longer refused

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-23-message-to-a-busy-conversation.zh.md)

A conversation can start answering without the open page knowing yet, for example because a schedule or another window started it. A message sent at that moment was refused with an error and stayed in the message box. It is now taken: it goes into the current run, or waits for its end if that is how you send messages during a run. It also waits if one of the composer's switches is on.
