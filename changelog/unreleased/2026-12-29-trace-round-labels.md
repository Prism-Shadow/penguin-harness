# The rounds of a subagent's Trace are named after their task

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/trace`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[中文版](2026-12-29-trace-round-labels.zh.md)

In the Trace of a subagent every round was called "Caller agent: default_agent", the line its prompt opens with. A round now has the name of its task.
