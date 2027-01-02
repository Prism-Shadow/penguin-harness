# A poll that sees the end is not reported again

- **Date:** 2026-12-19
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#2323](https://github.com/Prism-Shadow/penguin-harness/pull/2323)

[中文版](2026-12-19-background-report-after-poll.zh.md)

Fixed a double delivery of background work's outcome. When a command started with `run_in_background` exited while `input_command` was polling it, or a background subagent's round ended while `input_subagent` was polling it, the model got the outcome as the call's result and then again as a `[background_task_done]` message. The poll's result is now the only delivery, so it also says what only the report used to: that a command exited cleanly, or that somebody stopped it on purpose. This holds also when several polls of the same work run at once, and when the work ended just before the poll and its report was still waiting for the next turn. A poll that returns before the end, is moved to the background, or is interrupted leaves the report to arrive as before.

A subagent given its next round the moment one ends keeps the two apart. A call returns the round it waited on and nothing the other one says, and the other one keeps its own report, under its own prompt; before, a round could be reported twice, or not at all. A command that exits just as a call's window closes no longer loses the last of its output.
