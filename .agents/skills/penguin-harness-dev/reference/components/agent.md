# Agent

An Agent as a thing on disk: its Agent State, its settings, the update of its defaults, export and import, snapshots, deletion. What it comes with has guides of its own: `mcp.md`, `skill.md`, `sandbox.md`, `memory.md`, `vault.md`, `agent-api.md`, `trigger.md`. Running it is the engine and `chat.md`; models are Project configuration (`model.md`); what a plugin installs into it is `plugins.md`.

## Where it lives

| Path | Holds |
| --- | --- |
| `<project>/agents/<id>/agent_state/` | `system_config.yaml`, `AGENTS.md`, `.vault.toml`, `skills/`, `hooks/`, `memory/`, `tools/`, `schedule/`, `workbenches/` |
| `<project>/agents/<id>/` | beside it: `traces/`, `scratchpad/`, `workspaces/`, `snapshots/`, `app/` |
| `library/agent/src/` | list, create, delete, config, export, import, snapshots; `routes/`, `web/`, `cli/` |
| `packages/core/src/state/` | paths, defaults, kernel update, built-in Agents |
| `packages/core/src/agent.ts` | builds a Session and each context from Agent State |
| `plugins/agent-development/` | the Skills that teach an Agent to build and drive Agents |

## Rules

State
- An Agent exists while its `system_config.yaml` does. The database row is an index; a folder without a row is listed, a row without the file is not.
- Read Agent State when a model context opens and never inside one. A saved change reaches new Sessions at once and a running one after its next compaction. Of these settings only the compaction fields apply at once.
- Edit `system_config.yaml` as a YAML document, only the keys asked for: comments and unknown keys are the user's.
- Settings that expose an Agent or loosen its approval live in the server's database, never in Agent State: the Agent can write its own State.

Defaults
- A change of `defaultSystemConfig()` moves `KERNEL_VERSION` and the tab hashes in `kernel-history.ts`; `kernel-version.test.ts` names the edit.
- A kernel update replaces a tab only when it still equals an old default. An edited tab stays whole. Name, description, author, version and MCP servers are never touched.

Packages
- Check a zip's sizes and counts before inflating it. Refuse links, paths outside the root, and any `.git` segment.
- Back up the current State before an overwrite. A part the package leaves out stays as it is, and so does the vault; one that cannot be read stops the import.
- `system_agent` hosts the system apps and never runs a Session; `default_agent` cannot be deleted; an employed Agent answers 409.
- Delete by renaming into `agents/.deleting/`, then purge in the background and resume the purge at the next start.

## Change together

- A field of `system_config.yaml`: core types and defaults, `agent-config-service.ts`, the settings tab, both dictionaries, `configuration.*.md`, and the kernel record if the default moves.
- The Agent State layout: `paths.ts` in core, export, import, snapshot, `sessions-and-traces.*.md`, the `agent-initialization` Skill. Data on disk needs the owner's decision first.
- A CLI flag of `penguin agent`: `cli.*.md`, `penguin-orchestration/reference/agent.md`.
- A Skill under `plugins/`: its version and the plugin's (`node scripts/check-plugin-versions.mjs origin/main`).

## Prove it

- Config, kernel, deletion, transfer: `library/agent/test/`.
- Defaults: core `kernel-version.test.ts`; prompt assembly: `agent.test.ts`, `prompt-cache-*.test.ts`.
- Server: `agent-archive.test.ts`, `agent-transfer.test.ts`, `system-agent.test.ts`, `agents-delete-employed.test.ts`.

## Read more

- `packages/docs/content/agents.en.md`, `configuration.en.md` (Agent config), `self-improvement.en.md`
- `rfcs/PRFC-0015-agent-state.md`, `rfcs/PRFC-0019-rsi-toolkits.md`
