# Settle background subagents across later tasks and handle forms

- **Date:** 2026-11-27
- **Type:** fix
- **Scope:** `core`, `library/session`, `library/platform`, `library/trace`
- **PR:** [#1958](https://github.com/Prism-Shadow/penguin-harness/pull/1958)
- **Issue:** [#1956](https://github.com/Prism-Shadow/penguin-harness/issues/1956)

[中文版](2026-11-27-subagent-cross-task-status.zh.md)

The Agents panel settled background subagents when their completion notice or `input_subagent` follow-up landed after a later user message, and `input_subagent` resolved `subagent-` handles against suffix-registered and foreground-completed children.

## Details

- Topology extraction scanned the full loaded stream for `[background_task_done]` notices and `input_subagent` status notes instead of stopping at the end of the spawning task's slice, and ignored output from tools other than `run_subagent` and `input_subagent`.
- Handle matching in the topology and in the Trace line index covered soft-deadline promotions (including those followed by an approval hint), user-detached runs, and foreground-idle completions alongside `run_in_background` launches, matching across `subagent-` prefixes, eight-character suffixes, and full Session IDs.
- `SubagentSessionManager` and the server's subagent resolver matched `subagent-`-prefixed handles against owned children whose handle was recorded as an eight-character suffix or omitted.
