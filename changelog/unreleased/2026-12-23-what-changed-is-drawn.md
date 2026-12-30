# Only what changed is drawn again

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`, `session`

[中文版](2026-12-23-what-changed-is-drawn.zh.md)

Typing and reading stay smooth while chats are at work: news from one chat, a running reply, a message box that grows or an answer from the server now draws only the part of the page it concerns.

## Details

- When a chat starts, finishes or gets its title, only the folder it is in is drawn, no longer every folder and the open chat. The end of a run updates the list once.
- While a reply runs, only the messages that change are drawn. Before, every message on screen was, about eight times a second.
- A message box that grows or shrinks no longer draws the whole conversation on every frame.
- A conversation that comes back on screen asks for its models, usage, processes, Skills and modes again. An answer that brings nothing new draws nothing.
