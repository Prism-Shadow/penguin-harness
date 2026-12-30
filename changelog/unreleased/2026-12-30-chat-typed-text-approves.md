# Only y or n answers an approval in the terminal

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `packages/cli`, `library/session`

[中文版](2026-12-30-chat-typed-text-approves.zh.md)

Typing the next message in `penguin chat` while a tool call opened its approval no longer approves that call. `y` or `yes` approves and `n` or `no` denies. Any other line goes to the running Task as a message, and the chat asks again.

A message begun before the approval opened stays on the screen. Its Enter sends it, whatever it says, and only then does the chat ask. A paste made at the question is kept as a message too; it used to be dropped.

A bare Enter no longer approves, in `penguin chat` and in `penguin run`, and the prompt now reads `[y/n]`. In `penguin run`, any other line asks again.
