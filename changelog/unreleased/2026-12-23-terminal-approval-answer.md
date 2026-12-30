# Only a clear yes approves a tool call in the terminal

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `cli`, `project`, `docs`

[中文版](2026-12-23-terminal-approval-answer.zh.md)

At the approval prompt of `penguin run`, `penguin session input` and `penguin chat`, every answer but `n` and `no` approved the call. Now `y`, `yes`, `是` and `批准` approve it, and `n`, `no`, `否`, `不`, `拒绝` and `不批准` deny it. In a terminal, any other answer runs nothing: the prompt says so and asks again. A bare Enter there still approves, as the prompt's `[Y/n]` says.

## Details

- What was typed before the prompt appeared is no longer its answer. `penguin run` and `penguin session input` discard it. `penguin chat` keeps it as the message it was, and puts an unsent message back into the line once the question is answered.
- A paste of several lines is no answer either, whatever its lines say. In `penguin chat` no paste is one: its text is kept as a message, which Enter sends once the question is answered. After an answer that was not understood, the prompt reads `[y/n]`, and a bare Enter answers nothing.
- While such a message waits, the chat's prompt reads `[y/n]`, and a bare Enter answers nothing. What you type on without a pause goes to the message, too: `wh`, then the prompt, then `y` and Enter approves nothing.
- When the input is a pipe or a file, each line answers one prompt and only a clear yes approves. Of several lines sent at once, only the first was read before. A script that sent `ok` or an empty line approved the call before; now it is denied. When the input ends, this call and every later one are denied; `penguin chat` left the call undecided, and `penguin run` waited for ever from the second one on. A pipe that its writer keeps open no longer keeps the command from ending.
- What a bare Enter does is one value, `BARE_ENTER` in `library/session/src/cli/approval-answer.ts`; the keys shown in the prompt are built from it. `approvalAnswer` and `confirmed` replace `parseApprovalAnswer`.
- The `[y/N]` confirmations of `penguin chat` (leaving it) and `penguin config` take the Chinese yes as well.
