# A key typed for one question no longer answers the next

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[中文版](2026-12-23-terminal-question-taken-back.zh.md)

In `penguin run`, `penguin session input` and `penguin chat`, a question stayed on the terminal after it had been answered on a page. The terminal now takes it back and shows what was decided there. If another call waits, its question appears after a short pause and only a typed `y` or `yes` approves it. A bare Enter asks again.

## Details

- The same applies to a question whose run is stopped. `penguin chat` also gives its prompt back then; before, it kept the question until the next line was typed.
- In the chat, a message that was set aside for a question comes back afterwards. An Enter meant for the question does not send it.
- A yes in the first 0.7 seconds of a question, typed or by a bare Enter, runs nothing, and the question comes again. A second `y` or Enter meant for the question before used to approve the next call. A no counts at once. A script that answers at a terminal has to wait as long, or start the run with `--approve`.
- When a run ends while a subagent in the background waits for an answer, the terminal says that the question stays open and is answered in the Web App. If the server restarted and the question went with it, the terminal says that instead.
- When a call was allowed on a page and is asked about again, because a path of it has moved, the terminal says that the first question was answered elsewhere, and asks the new one.
- The terminal shows "[approved]" or "[denied]" only once the server has taken the answer. If the question was already closed, or the server refuses the answer, it says so. If no reply comes, it says that the answer may not have counted.
