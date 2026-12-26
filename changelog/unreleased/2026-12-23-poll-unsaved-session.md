# `penguin session input` says when the end of a run isn't saved

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`, `plugins`

[中文版](2026-12-23-poll-unsaved-session.zh.md)

While the disk refused part of a Session, `penguin session input` without `-m` read a history without it. It called a completed run failed, or gave the answer of the run before with exit code 0.

## Details

- The command still prints the last answer it finds. It now says on stderr that the end of the last run may be missing, why, and to ask again once it is saved. The exit code is 1.
- `--json` has `error` with the code `session_unsaved`, and no `lastRun`.
