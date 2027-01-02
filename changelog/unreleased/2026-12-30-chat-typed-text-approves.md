# A message typed at an approval in the terminal no longer approves it

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `packages/cli`, `library/session`
- **PR:** [#2592](https://github.com/Prism-Shadow/penguin-harness/pull/2592), [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521)

[中文版](2026-12-30-chat-typed-text-approves.zh.md)

Typing the next message in `penguin chat` while a tool call opened its approval no longer approves that call: the message goes to the running Task, and the chat asks again. In `penguin chat`, `penguin run` and `penguin session input`, only `y`, `yes` or Enter alone approves, and nothing approves in the first 0.7 seconds.

From a pipe or a file, an empty line now denies the call. A script that sent one to approve has to send `y`.

The question closes by itself when the run ends or the call is answered elsewhere.
