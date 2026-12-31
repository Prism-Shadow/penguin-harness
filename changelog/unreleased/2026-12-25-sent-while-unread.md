# A chat goes on while its latest messages can't be loaded

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-25-sent-while-unread.zh.md)

While a chat says that its latest messages couldn't be loaded, a message you send now appears in it at once, and so does the answer. Before, it left the message box and showed up nowhere until the messages could be loaded.

A tool call that needs your approval in that time can be approved or denied, and one that was already waiting stays. Before, the Agent waited without saying so. An approval that is open when a full disk has room again no longer disappears either.
