# `penguin run --background` no longer starts a run whose approvals nobody would see

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[中文版](2026-12-22-run-background-approval.zh.md)

Without `--approve`, `penguin run --background` in a Project whose default approval mode asks printed the Session id, exited 0, and the run then waited for ever at its first call that needed an approval. It now starts nothing, names `--approve` in its error and exits 1.

## Details

- The same goes for `--timeout 0`, and for a new Session whose mode comes from the calling Session. With `--json` the refusal is also printed on stdout, with the code `approval_no_terminal`.
- `penguin session input` without `-m` says at once when the Task it waits for is held by an approval, and `penguin session ls` shows such a Session as `needs approval`.
