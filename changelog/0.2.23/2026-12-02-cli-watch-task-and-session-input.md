# CLI task watches report failed runs, and `session input` delivers in one request

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `cli`, `docs`
- **PR:** [#2027](https://github.com/Prism-Shadow/penguin-harness/pull/2027)
- **Issue:** [#2013](https://github.com/Prism-Shadow/penguin-harness/issues/2013)

[中文版](2026-12-02-cli-watch-task-and-session-input.zh.md)

`penguin run` and `penguin session input -m` stopped reporting a failed run as completed, and `penguin session input -m` delivered its message in one request whatever the Session was doing.

## Details

- `watchTask` read how a Task ended from the main Session's records (`packages/cli/src/task-outcome.ts`): an `abort` was aborted; the last `request_end` or `compaction_end` that was not `completed` and planned no retry was a failure with its `error_code` and `error_message`, unless a later Request went on; a `task_begin` with no `task_end` was an `internal` failure. Requests inside a compaction's span decided nothing, and its summary text no longer reached the `--json` text.
- `penguin run` and `penguin session input -m` exited 1 on a failed Task and printed `"status": "failed"` with `error: { code, message }` under `--json`.
- `penguin session input -m` sent one `POST /api/sessions/:id/tasks` with `steerIfBusy: true` in place of choosing between `/steer` and `/tasks` from a status read. A message queued behind a compaction or another run was followed to the run it started, and Ctrl+C while it was still queued withdrew it (`DELETE /follow-ups/:id`) instead of aborting the run ahead; a message withdrawn from the queue, by Ctrl+C or another client, reported `aborted`.
- The poll form of `penguin session input` skipped compaction summaries.
- The CLI reference (`cli.en.md`, `cli.zh.md`) described the failed status, its exit code and the delivery rules.
