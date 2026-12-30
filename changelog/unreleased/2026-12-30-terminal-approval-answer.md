# Only a clear yes approves a tool call in the terminal

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `cli`, `session`, `project`

[中文版](2026-12-30-terminal-approval-answer.zh.md)

At the approval prompt of `penguin run`, `penguin session input` and `penguin chat`, only a clear yes approves the call: `y`, `yes`, `是` or `批准`. And `n`, `no`, `否`, `不`, `拒绝` and `不批准` deny it. Any other answer runs nothing: the prompt says so and asks again. A bare Enter still approves, as the prompt's `[Y/n]` says.

## Details

- What you typed before the prompt appeared is not its answer. `penguin run` and `penguin session input` drop it. `penguin chat` keeps it as the message it was, and an unsent message is back in the line once the question is answered.
- While such a message waits, the chat's prompt reads `[y/n]` and a bare Enter answers nothing. What you type on without a pause goes to the message, too.
- A yes in the first 0.7 seconds of a prompt, typed or by a bare Enter, runs nothing, and the prompt comes again. A no counts at once. A script that answers at a terminal has to wait as long, or start the run with `--approve`.
- A paste of several lines is no answer. In `penguin chat` no paste is one: its text is kept as a message, which Enter sends once the question is answered. After an answer that was not understood, a bare Enter is none either.
- When the input is a pipe or a file, each line answers one prompt and only a clear yes approves. An empty line and any other word, such as `ok`, deny the call. When the input ends, this call and every later one are denied.
- The `[y/N]` confirmations of `penguin chat` (leaving it) and `penguin config` take the Chinese yes as well.
