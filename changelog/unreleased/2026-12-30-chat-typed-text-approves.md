# Only y or n answers an approval in the terminal

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `packages/cli`, `library/session`
- **PR:** [#2592](https://github.com/Prism-Shadow/penguin-harness/pull/2592), [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521)

[中文版](2026-12-30-chat-typed-text-approves.zh.md)

Typing the next message in `penguin chat` while a tool call opened its approval no longer approves that call. Only `y` or `yes` approves and only `n` or `no` denies, in `penguin chat`, `penguin run` and `penguin session input`; a bare Enter does neither, and the prompt now reads `[y/n]`.

In the chat, any other line or a paste goes to the running Task as a message, and the chat asks again. So does a line begun before the call had been on the screen for half a second, whatever it says: the answer to one call, typed twice, does not answer the next. The other two commands ask again, and throw away what was typed in the terminal that early; lines from a pipe still answer.

The question closes by itself when the run ends or the call is answered elsewhere, and what was being typed stays. A subagent's question outlives the run, because the subagent still waits for it.
