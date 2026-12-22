# `penguin run --background` no longer starts a run whose approvals nobody would see

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[中文版](2026-12-22-run-background-approval.zh.md)

Without `--approve`, `penguin run --background` in a Project whose default approval mode asks printed the Session id, exited 0, and the run then waited for ever at its first call that needed an approval. It now starts nothing, names `--approve` in its error and exits 1.

## Details

- The same goes for `--timeout 0`, and for a new Session whose mode comes from the calling Session. With `--json` the refusal is also printed on stdout, with the code `approval_no_terminal`.
- `penguin run` and `penguin session input` exit 3 instead of 0 when they leave a Task that waits for an approval, at the end of `--timeout` or after a message to a running Session. They name the command that shows the question and takes the answer, `penguin chat --resume <session_id>`. With `--json`, `pendingApprovals` counts the waiting calls, and `error.code` is `approval_waiting`.
- If the Session asks but nothing waits yet, they exit 0, print the same command on stderr, and `--json` has `mayWaitForApproval: true`. This is the case for `--background` with `--approve always-ask`, and for an existing Session named with `--session`.
- `penguin session input` without `-m` says at once when the Task it waits for is held by an approval, and `penguin session ls` shows such a Session as `needs approval`.
