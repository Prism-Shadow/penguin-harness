# Default prompt: long work runs in the background, follow-ups reuse the subagent

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `core`
- **PR:** [#2311](https://github.com/Prism-Shadow/penguin-harness/pull/2311)

[中文版](2026-12-18-background-long-work-prompt.zh.md)

The default system prompt's `# Tool use` section gains a rule against blocking on long work. Anything likely to take more than a minute or two (builds, full test suites, long research, multi-file implementation, waiting on a slow service) starts in the background with `run_subagent` or `exec_command` and `run_in_background: true`. While it runs, the agent keeps doing independent work or answers the user instead of polling to wait; its completion arrives on its own as a `[background_task_done]` message. When only waiting is left, the agent ends the turn with a short status of what is running and what comes next. A subagent waits for its own background work instead, because its final answer is what its caller receives. Foreground `run_subagent` is kept for short subtasks whose result the next step needs.

The descriptions of `exec_command`, `input_command`, `run_subagent` and `input_subagent` now say which calls report their completion on their own and which must be polled: a foreground `exec_command` that outlives its `yield_time_ms` is not reported, while a foreground `run_subagent` that does moves to the background and reports on its own, after a default wait of 60000 ms (down from 300000). `input_subagent` describes messaging a subagent as fire-and-forget: a call with a prompt (steering or a follow-up) returns as soon as the message is delivered and that round reports when it finishes, and `yield_time_ms` governs empty polls only. The runtime side of that change ships in [#2310](https://github.com/Prism-Shadow/penguin-harness/pull/2310); the two land together.

`# Suggested workflows` also makes related follow-up work continue the existing subagent (`input_subagent` with a `prompt`) and only independent work start a new one: implementing a plan it researched, fixing a problem in its own code, or a new user requirement that needs its earlier analysis continues it; independent parallel tasks, or a cross-review that needs a fresh perspective, start a new `run_subagent`. The `run_subagent` description says every call creates a new session with no memory of earlier subagents and points to `input_subagent` for follow-ups, and the `input_subagent` description now opens as the tool for continuing an existing subagent.

The kernel version moved to `2026-12-18` (the `prompt` and `tools` tabs). Existing Agents whose tabs are still the built-in defaults adopt the change through a kernel update; customized tabs are kept.
