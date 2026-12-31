# A message you just sent no longer shows twice

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2390](https://github.com/Prism-Shadow/penguin-harness/pull/2390)

[中文版](2026-12-23-message-drawn-once.zh.md)

On a busy computer, the first message of a new chat could stand twice in the conversation until you reloaded the page. The agent got it only once. The page now recognizes what it has already read when the server announces it, tool calls and answers included.
