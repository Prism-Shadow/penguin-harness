# Project and Workspace Skill Discovery

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `core`, `library/plugin`, `web`
- **PR:** [#2302](https://github.com/Prism-Shadow/penguin-harness/pull/2302)

[中文版](2026-12-18-discover-skills.zh.md)

Added automatic Skill discovery for persistent Workspaces, explicit SDK user-home discovery, manual-only `disable-model-invocation` support, and workspace-aware Skill listing in the Web composer.

## Details

- Added in-place Skill discovery in `core` for persistent Workspaces (`.agents/skills` then `.claude/skills` to the Git root), explicit `createAgent({ userHomeDir })` user-home Skills, and installed Skills; external Skills pass absolute `SKILL.md` paths in `{{SKILL_METADATA}}`, `disable-model-invocation: true` skips automatic metadata, and explicit `[use_skills]` notes send the absolute `SKILL.md` path and tell the model to resolve relative resources there.
- Extended `GET /api/projects/:projectId/agents/:agentId/skills` with optional `?workspace=<absPath>` discovery (plain requests stay installed-only) and updated the Web composer's **Skills** menu and `/` picker to list active Workspace and manual-only Skills.
