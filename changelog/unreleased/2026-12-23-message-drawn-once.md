# A message you just sent no longer shows twice

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-message-drawn-once.zh.md)

On a busy computer, the first message of a new chat could stand twice in the conversation until you reloaded the page. The agent got it only once.

## Details

- The server saves a message before it announces it. When the page read the conversation in between, it drew the message from there, and once more when the announcement came. The page now compares what is announced with what it has read, until the announcements are past that point.
- The same holds for everything else in a running answer, such as tool calls.
