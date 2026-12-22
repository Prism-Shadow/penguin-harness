# Only a clear yes approves a tool call in the terminal

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `cli`, `project`, `docs`

[中文版](2026-12-23-terminal-approval-answer.zh.md)

At the approval prompt of `penguin run`, `penguin session input` and `penguin chat` in a terminal, every answer but `n` and `no` approved the call. Now `y`, `yes`, `是` and `批准` approve it, and `n`, `no`, `否`, `不`, `拒绝` and `不批准` deny it. Any other answer runs nothing: the prompt says so and asks again. A bare Enter still approves, as the prompt's `[Y/n]` says.

## Details

- What was typed before the prompt appeared is no longer its answer. `penguin run` and `penguin session input` discard it. `penguin chat` keeps it as the message it was, and puts an unsent message back into the line once the question is answered.
- A paste of several lines is no answer either, whatever its lines say. After an answer that was not understood, the prompt reads `[y/n]`, and a bare Enter answers nothing.
- While such a message waits, the chat's prompt reads `[y/n]`, and a bare Enter answers nothing.
- When the input is a pipe or a file, each line still answers one prompt, and any but a clear yes denies.
- When the input ends at the prompt, the call is denied. `penguin chat` left it undecided before.
- What a bare Enter does is one value, `BARE_ENTER` in `library/session/src/cli/approval-answer.ts`; the keys shown in the prompt are built from it. `approvalAnswer` and `confirmed` replace `parseApprovalAnswer`.
- The `[y/N]` confirmations of `penguin chat` (leaving it) and `penguin config` take the Chinese yes as well.
