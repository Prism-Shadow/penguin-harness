# penguin chat waits for a server that went away

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2420](https://github.com/Prism-Shadow/penguin-harness/pull/2420)

[中文版](2026-12-23-chat-server-away.zh.md)

When the server went away while `penguin chat` was showing a run, the chat printed the same error hundreds of times a second, also after the server was back, and Ctrl-C did nothing. It now says once that the connection is lost and tries again every 1.5 seconds. After a lost connection it goes on with the run; a server that restarted has ended the run, and the chat gives you the prompt. Ctrl-C meanwhile leaves the chat.

An open approval question is taken back, and asked again if the server still waits for the answer; what you had typed at the first does not answer the second. Messages sent after an outage at the prompt work again.
