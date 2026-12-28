# Commands left running report their end, and results say how long they ran

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#2575](https://github.com/Prism-Shadow/penguin-harness/pull/2575)

[中文版](2026-12-28-foreground-command-report.zh.md)

A foreground `exec_command` that outlived its window now reports its end on its own, as a subagent already did, and tool results say how long the work ran.

## Reporting

- A command still running when its foreground window ends reports its exit once, as a `[background_task_done]` message, with its status, its run time and the last 4000 characters of its undelivered output. A command meant to stay, such as a dev server, reports when it stops too.
- An exit that an `input_command` poll returned is not reported again. This also holds for commands started with `run_in_background`, which were reported twice before.
- A poll after the report says how the command ended and that its output is in the report, instead of returning nothing.
- A poll that sees a clean exit says `[exit code: 0]`. A poll during which someone stopped the command says that it was a deliberate stop.
- Runs that wait for background work (`penguin run`, the Agent API, a subagent's round) still do not wait for a command that only outlived its window.

## Run times and limits

- The notes of a command or subagent that is still running, and every completion report, give the run time. A finished call gives it from 10 seconds on; shorter results are unchanged.
- The `yield_time_ms` descriptions state the real maximum: 119000 for the command tools and 599000 for the subagent tools.
- The default compaction reminder says how many tool rounds are left.
- The default prompt's rule on long work is shorter and no longer says that foreground commands have to be polled.

Existing agents get the new reporting at once. The new default prompt, tool descriptions and reminder reach them through the kernel update in the agent's settings.
