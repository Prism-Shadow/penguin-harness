# `penguin run --background` no longer starts a run whose approvals nobody would see

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[中文版](2026-12-22-run-background-approval.zh.md)

Without `--approve`, `penguin run --background` in a Project whose default approval mode asks printed the Session id, exited 0, and the run then waited for ever at its first call that needed an approval. It now starts nothing, names `--approve` in its error and exits 1.

## Details

- The same goes for `--timeout 0`.
- It applies to new Sessions on `always-ask` or `read-only`, whether the mode comes from the Project or from the calling Session.
- A mode named with `--approve` is used as given; its calls are answered in the Web App.
