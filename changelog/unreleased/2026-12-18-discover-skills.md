# Skills in the Workspace

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `amsp`, `core`, `library/plugin`, `library/project`, `library/session`, `library/workspace`, `server`, `cli`, `web`
- **PR:** [#2302](https://github.com/Prism-Shadow/penguin-harness/pull/2302)

[中文版](2026-12-18-discover-skills.zh.md)

A Session can now use the Skills of the repository it works in, without installing them on the Agent, once a person agreed to them.

## Details

- A repository's Skills reach neither the system prompt nor the **Skills** menu until a person agrees. A notice above the message box names them and asks once per repository; messages go out meanwhile without them. The answer is stored in the Project's `[workspace_trust]` table and can be changed at the bottom of the **Skills** menu.
- `penguin run` and `penguin chat` print one line when such Skills wait for an answer, and `--trust-workspace` agrees. An Agent cannot: `PUT /api/projects/:projectId/workspace-trust` refuses the local API token.
- Skills in `.agents/skills` and `.claude/skills` are read from the Workspace up to the Git root; the nearest copy of a name wins, before an installed one. Once agreed to, they are listed in the system prompt with the path of their `SKILL.md`, and in the message box's **Skills** menu and `/` picker.
- A repository's text is limited: a Skill needs a valid folder name and at most 4 KB of frontmatter, a linked Skill folder or `SKILL.md` is skipped, and a description takes one line of at most 1,024 characters. All but the rule for the description also hold for the import from a folder.
- `disable-model-invocation: true` in a `SKILL.md` keeps the Skill out of the system prompt; a user can still select it, also while a Task runs.
- `GET /api/projects/:projectId/agents/:agentId/skills` takes an optional `?workspace=<absolute path>` and then also returns `workspaceSkills: {names, trusted}`; without it, only installed Skills are returned, as before.
