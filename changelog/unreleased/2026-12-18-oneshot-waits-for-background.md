# Agent API runs and `penguin run` return the final answer, after the background work they started reports

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `core`, `amsp`, `server`, `cli`, `library/platform`, `library/session`, `library/project`, `library/agent`, `library/workbench`, `docs`
- **PR:** [#2315](https://github.com/Prism-Shadow/penguin-harness/pull/2315)

[中文版](2026-12-18-oneshot-waits-for-background.zh.md)

- **An Agent API run now ends later when the agent leaves background work running.** If a Task ends while a command or subagent the agent started with `run_in_background` has not reported yet, the run stays open. The report starts the conversation's next Task on the same stream, and `[DONE]` follows the first Task that ends with nothing left to report. `client.run()` and `stream()` therefore return the agent's final answer instead of a status line such as "the build is still running". A run with no background work ends exactly when it did before. An aborted or failed Task still ends the run at once.
- Work that never reports does not hold a run. This covers a command that kept running past its yield window, such as a dev server, and a subagent round the user started from the agents panel.
- Disconnecting from a run while it waits ends only the wait. The background work keeps running, and its report still starts a Task in the conversation.
- `POST /sessions/:sessionId/abort` (`run.abort()`, `client.abort()`) while a run waits for background reports ends the run at once with the answer it already has, without stopping a Task or the background work. The run's result is the last Task's: `status: "completed"` and its text. The abort answers `202`. The work's report later starts a Task in the conversation, outside that run.
- `RunResult.text` in `@prismshadow/amsp` is now the last Task's text, so a run that went on to a report's Task answers with that Task's text. `status` is the last Task's; `usage` and `requests` still count the whole run.
- A workbench's `sessionResult` and the `AgentTasks.status` reader report `running` until the conversation owes no background results.
- A subagent's round lasts until its own background work has reported, so the parent receives the subagent's answer rather than its status line. Steering sent to a subagent while it waits becomes the input of its next Task.
- **`penguin run` and `penguin session input` now exit later in the same situation.** They render the Task the report starts and exit once nothing is left to report. The exit code and the `--json` `status` and `text` are the last Task's. Ctrl-C during that wait ends it at once with the answer so far, exits as that Task did, and stops nothing. `--timeout` and `--background` keep their meaning. Against a server older than this release, both commands exit when the first Task ends, as before.
- An `idle` `task_state` event on a Session's event stream (`GET /api/sessions/:sessionId/stream`) carries a new optional `quiescent` field. It is `false` while background work will still report and `true` once nothing is owed. When the last owed work settles without a report, a fresh `idle` `task_state` with `quiescent: true` follows.
