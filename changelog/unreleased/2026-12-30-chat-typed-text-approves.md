# A message typed at an approval in the terminal no longer approves it

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `packages/cli`, `library/session`
- **PR:** [#2592](https://github.com/Prism-Shadow/penguin-harness/pull/2592), [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521)

[中文版](2026-12-30-chat-typed-text-approves.zh.md)

Typing the next message in `penguin chat` while a tool call opened its approval no longer approves that call. `y`, `yes` or Enter alone approves and `n` or `no` denies, in `penguin chat`, `penguin run` and `penguin session input`. Nothing approves in the first 0.7 seconds, so the Enter that answered one call or sent a message doesn't approve the next.

In the chat, any other line or a paste goes to the running Task as a message, and the chat asks again. A message begun before the approval opened is sent by its Enter first, whatever it says. The other two commands ask again, and throw away what was typed before the question.

From a pipe or a file, where nobody sees the question, an empty line now denies the call, and in `penguin run` and `penguin session input` so does any line but `y` or `yes`. A script that sent an empty line to approve has to send `y`.

The question closes by itself when the run ends or the call is answered elsewhere, and what was being typed stays. A subagent's question outlives the run, because the subagent still waits for it.
