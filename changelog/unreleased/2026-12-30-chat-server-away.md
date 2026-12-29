# `penguin chat` waits for a server that went away

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `cli`

[中文版](2026-12-30-chat-server-away.zh.md)

When the server went away while `penguin chat` was showing a run, the chat printed the same error over and over, went on after the server was back, and did not stop at Ctrl-C. It now says once that the connection is lost and tries again, with longer and longer pauses up to 10 seconds.

## Details

- Once the server is back, the chat says so and goes on with the run where it stopped, or gives you the prompt if the run has ended.
- While the server is away, the first Ctrl-C leaves the chat and prints the command that resumes it.
- An approval question that is open stays on the screen, below what the chat says. If the server restarted and the question went with it, the chat takes it back.
- A server that went away while the chat waited at its prompt no longer breaks the messages sent after it is back.
