# A key typed for one question does not answer the next

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `cli`, `session`

[中文版](2026-12-30-terminal-question-taken-back.zh.md)

In `penguin run`, `penguin session input` and `penguin chat`, a question stayed on the terminal after it had been answered on a page. The terminal now takes it back and shows what was decided there. If another call waits, its question appears after a short pause and only a typed `y` or `yes` approves it. A bare Enter asks again.

## Details

- The same applies to a question whose run is stopped. `penguin chat` then gives its prompt back at once; before, it kept the question until the next line was typed.
- In the chat, a message that was set aside for a question comes back afterwards. An Enter meant for the question does not send it.
- The terminal shows "[approved]" or "[denied]" only once the server has taken the answer. When the question was already closed, or the server refuses the answer, it says so. When no reply comes, it says that the answer may not have counted.
- When a run ends while a subagent in the background waits for an answer, the terminal says that the question stays open. Answer it in the Web App.
- With `--json`, the call that is asked about stands before its question on stderr.
