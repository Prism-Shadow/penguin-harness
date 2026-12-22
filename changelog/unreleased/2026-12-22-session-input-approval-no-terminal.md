# `penguin session input` ends when there is nobody to ask for an approval

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[中文版](2026-12-22-session-input-approval-no-terminal.zh.md)

Without a terminal, `penguin session input -m` could wait for ever at a call that needed an approval, when the input was an open pipe. It now ends at that call with an error and exit 1, as `penguin run` does.

## Details

- A run the message started is stopped on the server. The error names `penguin run --session <id> --approve <mode>` for scripts that set the mode or answer through a pipe, and says that the Session then keeps that mode. `penguin run --session` without `--approve` gives the same advice.
- A run the message only steered goes on, and the call stays undecided for whoever follows the Session. Before, the command answered for them.
- Under `--json` the object has an `error` with the code `approval_no_terminal`, and the status is `aborted` or `running`.
