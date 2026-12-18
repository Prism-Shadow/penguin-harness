# Load workspace instruction files into system prompts

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `core`, `docs`

[中文版](2026-12-18-workspace-agents-md.zh.md)

Updated system prompt assembly to keep the agent's Agent State prompt and append workspace instruction files when a new model context opens. Kept the prompt recorded in the Trace when resuming an open context, and documented this behavior with a subdirectory example in the Agents docs.

## Details

- Added workspace instruction discovery from the nearest Git root (including a worktree) down through the Session's Workspace, or only the Workspace outside a Git repository.
- Loaded at most one file per directory by picking the first non-empty match among `AGENTS.override.md`, `AGENTS.md` and `CLAUDE.md` in that order, within a cumulative 32 KiB project budget.
- Retained the Agent State prompt and appended discovered workspace instructions when opening a new model context, and kept the recorded Trace prompt on open context resume.
- Documented discovery scope, file precedence, the 32 KiB budget, resume behavior and a subdirectory example in `packages/docs/content/agents.en.md` and `packages/docs/content/agents.zh.md`.
