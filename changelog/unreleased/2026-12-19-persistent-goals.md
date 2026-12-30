# Persistent goals

- **Date:** 2026-12-19
- **Type:** feature
- **Scope:** `plugins/goal`, `core`, `library/platform`, `web`, `docs`
- **PR:** [#2324](https://github.com/Prism-Shadow/penguin-harness/pull/2324)
- **Issue:** penguin-harness-community [#170](https://github.com/Prism-Shadow/penguin-harness-community/issues/170)

[中文版](2026-12-19-persistent-goals.zh.md)

Added persistent goals, an opt-in setting on goal mode. A persistent goal stays live between runs. When all that is left is to wait for background work, the model sets the goal to `resting`, and the goal makes no model request until some of that work ends, the user writes, or the goal's time limit passes. Messages sent while the goal is live are kept word for word and restated in every round, and again when the context is compacted in the middle of one. A time or Token limit takes effect at the goal's next step: the running Task is told to wrap up, and is cut off if it goes on. From then on nothing new starts, whatever the approval mode: commands and subagents that are already running may finish and report, but new ones are refused. A persistent goal can also end as `time_limited` or `cancelled`. Once it ends, the background work it started no longer reports; work from before the goal still does.

The goal chip has a **Persistent** switch and a time limit. The goal line shows what a resting goal waits for, the time used, and a stop button that also works at rest, and it keeps showing how the goal ended until the next message. `POST /tasks` takes `goal.persistent` and `goal.timeLimit`, `POST /api/sessions/:id/goal/stop` stops a goal, and a persistent goal publishes `goal_state` events. Persistent goals need version `2026.12.30.1` or later of the goal plugin's hook package; on an agent with an older one, starting one is refused with `409 goal_plugin_outdated`.

A `preToolUse` passed to `Session.run` is now asked before the installed hooks; it used to be ignored. Stop hooks now receive the Session's running background work as `background_work`, and a host can have every end of background work reported, or take back reports by since when they have been owed. While a persistent goal is live, a command that outlasted its foreground window and a subagent round the user stops are reported too; otherwise both still end without a report. A command that is being stopped counts as work that still reports until its process has ended. In this list work goes by what the model said its call is for. A subagent's completion report names it by what it was asked to do, no longer by the `Caller agent:` line its prompt begins with. When the provider refuses a turn and it is sent again on a new context, the steering and notices queued by then go with it; they used to wait for the turn after.
