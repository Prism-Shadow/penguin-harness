# penguin chat waits for a server that went away

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2420](https://github.com/Prism-Shadow/penguin-harness/pull/2420)

[中文版](2026-12-23-chat-server-away.zh.md)

When the server went away while `penguin chat` was showing a run, the chat printed the same error hundreds of times a second, went on after the server was back, and did not stop at Ctrl-C. It now says once that the connection is lost and tries again every 1.5 seconds. If only the connection was lost, it goes on with the run once it is back. A server that restarted has ended the run, and the chat gives you the prompt. Once the chat has said that the server is away, Ctrl-C leaves it and prints the command that resumes it.

An approval question that is open when the server goes away is taken back. If the server still waits for the answer once it is back, the chat asks again, and what you had typed at the first question does not answer the second. A server that went away while the chat waited at its prompt no longer breaks the messages sent after it is back.
