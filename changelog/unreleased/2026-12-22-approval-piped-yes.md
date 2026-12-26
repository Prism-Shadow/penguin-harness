# Without a terminal, only a yes approves a tool call

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `cli`, `docs`

[中文版](2026-12-22-approval-piped-yes.zh.md)

At an approval prompt any answer other than `n` or `no` approved the call, also when the input was a pipe or a file. A line written for something else, or an empty one, could approve a command. When the input is not a terminal, only `y` or `yes` now approves, and the prompt shows `[y/N]`.

## Details

- It applies to `penguin run` with `--approve always-ask` or `--approve read-only`, and to `penguin chat`.
- In a terminal a bare Enter still approves.
