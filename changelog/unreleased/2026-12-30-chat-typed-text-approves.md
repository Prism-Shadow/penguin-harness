# Only y or n answers an approval in the terminal

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `packages/cli`, `library/session`
- **PR:** [#2592](https://github.com/Prism-Shadow/penguin-harness/pull/2592), [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521)

[中文版](2026-12-30-chat-typed-text-approves.zh.md)

Typing the next message in `penguin chat` while a tool call opened its approval no longer approves that call. `y` or `yes` approves and `n` or `no` denies. Any other line goes to the running Task as a message, and the chat asks again.

A message begun before the approval opened stays on the screen. Its Enter sends it, whatever it says, and only then does the chat ask. A paste made at the question is kept as a message too; it used to be dropped.

A bare Enter no longer approves, in `penguin chat`, `penguin run` and `penguin session input`, and the prompt now reads `[y/n]`. In the last two, any other line asks again, and what was typed in the terminal before the question is thrown away instead of answering it. Lines from a pipe still answer.

The question closes by itself when the run ends or the call is answered elsewhere, for example in the Web App. A subagent's question stays open after the run, because the subagent still waits for it. In the chat, what was being typed stays in the input line.
