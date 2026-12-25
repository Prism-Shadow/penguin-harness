# Messaging a subagent never blocks, and long waits can go to the background

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `core`, `ui`, `library/session`, `ui-gallery`, `docs`
- **PR:** [#2310](https://github.com/Prism-Shadow/penguin-harness/pull/2310)

[中文版](2026-12-18-background-subagent-wait.zh.md)

- `input_subagent` with a `prompt` now returns as soon as the message is delivered: steering a running subagent, starting a follow-up round, reviving a released one, or interrupting and redirecting it. The result says which of these happened. The round reports its completion as a `[background_task_done]` message, and the subagent's approval requests in that round go straight to the user. `yield_time_ms` now applies only to polls with an empty `prompt`.
- `run_subagent` now waits in the foreground for **1 minute by default instead of 5 minutes** (`yield_time_ms` default 60000, was 300000). A subagent still running when the wait ends keeps running in the background, as it did before. Its completion now arrives on its own as a `[background_task_done]` message, so there is no need to poll, and its approval requests go straight to the user. This works the same way as a manual Send to background.
- **Send to background** now also appears on a waiting `input_subagent` poll and a waiting `input_command` poll once they have run for 10 seconds. The wait ends, the subagent or process keeps running, and its completion arrives as a `[background_task_done]` message. A process that already had a completion report is not reported twice.
- When a subagent's run completes, the parent now reads a hint to reuse that session for related follow-up work with `input_subagent(subagent_id="…", prompt=...)`, which keeps its conversation history and context. It appears in a `run_subagent` result that finished in its window, in an `input_subagent` poll that sees the run complete, and in the `[background_task_done]` notice. Failed and stopped runs only show their id.
- In a narrow chat column, a tool row's right-end action or background marker no longer covers the tool's name, duration or expand chevron: the subtitle gives way first, then the name truncates. The component gallery's streaming board shows such rows.
