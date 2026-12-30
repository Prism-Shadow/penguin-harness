# The terminal asks where you see it, and names the rule that asks

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `cli`, `session`

[中文版](2026-12-30-terminal-asks-where-seen.zh.md)

When you redirect the output of `penguin run` or `penguin session input` to a file, the approval question went into the file with it. The call and its question now stand on the terminal: on the other of stdout and stderr, or on the terminal itself when both are redirected (`2>&1 | tee log`). When you could not see the question anywhere, the run is stopped with the error `approval_no_terminal`.

## Details

- A command-policy rule with the action `ask` needs a person in every approval mode. Without a terminal, the error advised a mode with `--approve`, which does not help. It now names the rule and where to change it.
- With `--approve allow-all`, or in a Project that never asks, `penguin run` and a new `penguin chat` from a pipe took the next line of their input as the answer to such a call. They now stop there, as they do when the mode asks. With `--approve always-ask` or `read-only` the answers still come from the input.
- `penguin run --background` and `--timeout 0` start nothing when the new Session would ask and `--approve` names no mode. This now also holds when the mode comes from the calling Session. Such a run used to start and wait for an answer.
- In an existing Session, the error of a stopped run says that a mode named with `--approve` stays.
