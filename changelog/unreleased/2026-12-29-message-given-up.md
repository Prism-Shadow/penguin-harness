# A message the app reported as not sent is not run later

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `http`, `platform`, `machine`, `server`

[中文版](2026-12-29-message-given-up.zh.md)

When the server takes too long to answer, the Web App says that a message was not sent and keeps it in the message box. The server used to run it all the same once it got to it. Now it no longer does, also for a conversation on a connected machine.

## Details

- It holds until the input is taken: while the message waits for its turn in the conversation, while the Session loads, and while a switch's hook runs. Files that came with it are removed again.
- A page that only went away, such as a closed tab, gives nothing up. Its message runs.
