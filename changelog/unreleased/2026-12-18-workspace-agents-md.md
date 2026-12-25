# Load workspace instruction files into system prompts

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2301](https://github.com/Prism-Shadow/penguin-harness/pull/2301)

[中文版](2026-12-18-workspace-agents-md.zh.md)

Appended workspace instruction files after the Agent State prompt so Sessions in subdirectories pick up repository instructions, and updated the Agents docs.

## Details

- Walked from the nearest Git root (including a worktree) down through the Session's Workspace, or checked only the Workspace outside a Git repository, loading at most one file per directory: the first non-empty match among `AGENTS.override.md`, `AGENTS.md` and `CLAUDE.md`.
- Capped loaded workspace instructions at a cumulative 32 KiB when opening a new model context, and kept the prompt recorded in the Trace when resuming an open context.
