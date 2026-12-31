# Skill

A folder of instructions an Agent reads when a task calls for it: how it is found, installed, listed to the model, picked in a chat, imported and exported. The plugin that carries one is `plugins.md`; the prompt it is listed in is the Agent's (`agent.md`).

## Where it lives

| Path | Holds |
| --- | --- |
| `<agent>/agent_state/skills/<name>/` | `SKILL.md`, an icon, `reference/`, scripts |
| `packages/core/src/state/agent-state.ts` | `installSkill`, `replaceSkillDirectory`, `removeSkill`, `listInstalledSkills`, the `{{SKILLS}}` block |
| `packages/core/src/plugin/skill-frontmatter.ts` | The tolerant reader of installed Skills |
| `packages/skills/` | The strict reader and `validateSkillDir`, for the Skills we publish |
| `library/plugin/src/routes/skills.ts` | List, zip import and export, uninstall |
| `packages/core/src/state/skill-discovery.ts` | The scan of a folder, `.agents/skills` before `.claude/skills`; the Skills of a Session's Workspace |
| `library/workspace/src/directory-skills*.ts` | Installing Skills of a folder on an Agent |
| `library/http/src/skill-import-limits.ts` | The caps of every upload of this kind |
| `library/agent/src/web/skills/`, `web/agents/agent-skills.tsx` | The pick list, the sub-page of the Plugins tab |
| `packages/web/src/lib/skill-use.ts` | Slash menu and chips; the `[use_skills]` block itself is in `packages/amsp` |

## Rules

Reading
- There is no Skill tool. The prompt holds one line per Skill, name and description; the model opens `SKILL.md` with `read_file`.
- The list is made when a model context opens and does not change inside it. A new Skill shows in new chats at once and in an open one after its next compaction.
- A Workspace's Skills reach the prompt and the menu only after a person agreed (`[workspace_trust]` in the Project's configuration). An Agent's token cannot agree. The nearest copy of a name wins, before an installed one.
- `disable-model-invocation: true` leaves a Skill out of the prompt, not out of the menu.
- `skills.enabled` off removes the list only. A Skill a person picks still works.
- The folder's name is the Skill. When `name` in the frontmatter differs, the folder wins: the model would read a path that is not there.
- A folder without `SKILL.md` is no Skill; broken frontmatter falls back to the folder's name. One bad Skill never hides the others.

Writing
- Install through `replaceSkillDirectory`: staged beside it, swapped in last, nothing left of the old version. An unchanged Skill is not written.
- Check every path before the first write; none leaves the Skill's folder.
- An uploaded zip and a folder the user picked are untrusted. `lstat` before reading, follow no link, check sizes before inflating.
- A listing carries metadata only. Bodies and files travel on export or install.
- Any member may install and remove, as with other Agent State. The switch and its prompt are the owner's.

Text
- The `description` is all the model sees before it decides, so it says when to use the Skill.
- A Skill of ours carries a `version`; when it moves is in `plugins.md`.

## Change together

- A field of the frontmatter: core's reader, `packages/skills`, `skills.*.md` (Skill file format), the `agent-initialization` Skill.
- The prompt block: `default-config.ts` and with it the kernel record (`agent.md`), the tab's placeholder texts.
- A cap: `skill-import-limits.ts` alone, then `skills.*.md`. Agents, memory, hooks and plugins read the same one.
- The marker block: `packages/amsp/src/markers`, both parsers' tests, the default prompt.

## Prove it

- Core: `agent-skills.test.ts`, `skill-discovery.test.ts`; the reader: `packages/skills/test/`.
- Server: `skills.test.ts`, `agent-skills.test.ts`, `directory-skills.test.ts`; library/http `skill-import-limits.test.ts`.
- Web: `library/agent/src/web/test/skill-*.test.ts`, `library/session/src/web/test/skill-slash.test.ts`, `packages/web/e2e/skills.spec.mjs`.

## Read more

- `packages/docs/content/skills.en.md`, `agents.en.md` (Skills and hook packages)
