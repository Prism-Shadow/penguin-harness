# `penguin session subagents` shows whether a Session's subagents are running

- **Date:** 2026-12-18
- **Type:** feat
- **Scope:** `cli`, `core`, `library/session`, `docs`
- **PR:** [#2317](https://github.com/Prism-Shadow/penguin-harness/pull/2317)

[中文版](2026-12-18-cli-session-subagents.zh.md)

A new command, `penguin session subagents [session_id]`, lists a Session's subagents, newest first, with each one's exact `subagent_id`, agent, title, running or idle, and when its latest Task started and ended. Subagent Sessions never appear in `penguin session ls`, so before this an agent could only see a count in the parent row's `backgroundTasks`. Inside a Session the id can be left out: the command then lists the calling Session's own subagents, so an agent can check from its shell whether its subagents are still running. `--running` keeps only the running ones, and `--json` prints the rows with each subagent's full Session id. The running state is the server's: the same rule the Agent panel uses, read from the subagent's own Trace.

The default system prompt's `# Tool use` section gains one line that points agents at `penguin session subagents` to see which of their subagents are still running. The kernel version stays 2026-12-18. An agent created on the first 2026-12-18 prompt that never edited it moves to the new prompt.
