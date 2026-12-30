# Skills in the Workspace

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `core`, `library/plugin`, `library/workspace`, `web`
- **PR:** [#2302](https://github.com/Prism-Shadow/penguin-harness/pull/2302)

[中文版](2026-12-18-discover-skills.zh.md)

A Session now offers the Skills of the repository it works in, without installing them on the Agent.

## Details

- Skills in `.agents/skills` and `.claude/skills` are read from the Workspace up to the Git root; the nearest copy of a name wins, before an installed one. They are listed in the system prompt with the path of their `SKILL.md`, and in the message box's **Skills** menu and `/` picker.
- `disable-model-invocation: true` in a `SKILL.md` keeps the Skill out of the system prompt; a user can still select it.
- `GET /api/projects/:projectId/agents/:agentId/skills` takes an optional `?workspace=<absolute path>`; without it, only installed Skills are returned, as before.
