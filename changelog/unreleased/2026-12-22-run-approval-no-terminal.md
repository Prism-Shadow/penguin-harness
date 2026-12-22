# `penguin run` stops when there is nobody to ask for an approval

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[中文版](2026-12-22-run-approval-no-terminal.zh.md)

Without a terminal, a run in a mode that asks could wait for ever: at its first call when the input was an open pipe, at its second when the input had ended. `penguin run` without `--approve` now stops the Task on the server at the first call that needs an approval, names `--approve` in its error and exits 1.

## Details

- Under `--json` the final object has `status: "aborted"` and an `error` with the code `approval_no_terminal`.
- With `--approve` given, the answer is still read from the input, so a script can pipe it in.
- An input that has ended denies every later call too, in `penguin run` and `penguin session input`.
