# CLI task watches report terminal failures and `session input` delivers atomically

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `cli`, `docs`
- **PR:** [#2027](https://github.com/Prism-Shadow/penguin-harness/pull/2027)
- **Issue:** [#2013](https://github.com/Prism-Shadow/penguin-harness/issues/2013)

[中文版](2026-12-02-cli-watch-task-and-session-input.zh.md)

`penguin run` and `penguin session input -m` now recognize terminal LLM, compaction, and cut-off Task failures on the Session stream instead of reporting them as completed, and `penguin session input -m` delivers messages in one atomic `steerIfBusy` request rather than splitting delivery across `/steer` and `/tasks`.

## Details

- Updated `watchTask` to track `compaction_begin..compaction_end` spans (rehydrating from `GET /api/sessions/:id/messages?live=run` on mid-run joins and `resync_required` events, and resetting across new shard `session_meta` boundaries) so internal summarization `request_end` failures that recover via a completed Trace hand-off note neither mark the watched Task failed nor append internal summary text to `--json` output, and updated `latestAssistantText` in `penguin session input` polls to skip compaction summaries as well.
- Marked main-session Tasks ending on a `fatal` `request_end`, an exhausted `retryable` `request_end` (`retry_in_ms` absent), a `fatal` `compaction_end`, a legacy provider-error `abort`, or an unclosed `task_begin` as failed with `{ code, message }`, while keeping coded aborts (`user_abort`, `backoff_interrupted`, `compaction_interrupted`, `max_turns`) and `aborted` `request_end` / `compaction_end` records as aborted. `StreamRenderer` also releases unclosed partial segments across `session_meta` and compaction boundaries.
- Updated `penguin run` and waiting `penguin session input -m` runs to exit with code `1` on terminal failure and emit `"status": "failed"` with `error: { code, message }` under `--json` (with non-`complete` `--goal` runs retaining their `goal_finished` outcome in `status` while still attaching `error`), omitted interactive approval prompts under `--json`, detached open local approval prompts on `--timeout`, and sliced long timeout timers safely past 32-bit `setTimeout` limits.
- Switched `penguin session input -m` to `POST /api/sessions/:id/tasks` with `steerIfBusy: true` (retaining `queueIfBusy` and `/steer` fallbacks against older servers), correlated queued waits against post-enqueue `pendingFollowUps` item IDs (withdrawing a uniquely matched item on Ctrl-C without aborting an active predecessor or deleting another caller's concurrent duplicate-text item), and honored replacement Session IDs across stream subscriptions and `SIGINT` handling.
- Updated the CLI reference documentation in English and Chinese for the `failed` status, `error` field, exit codes, and `session input` queue/steer rules.
