# Load workspace instruction files into system prompts

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `core`, `docs`
- **PR:** [#2301](https://github.com/Prism-Shadow/penguin-harness/pull/2301), [#2617](https://github.com/Prism-Shadow/penguin-harness/pull/2617)

[中文版](2026-12-18-workspace-agents-md.zh.md)

A new conversation adds the repository's own instructions after the Agent's prompt. In each folder from the nearest Git root (a worktree counts) down to the Session's Workspace, or in the Workspace alone outside Git, it takes the first non-empty file of `AGENTS.override.md`, `AGENTS.md` and `CLAUDE.md`, 32 KiB together. Resuming an open context keeps the prompt recorded in its Trace.
