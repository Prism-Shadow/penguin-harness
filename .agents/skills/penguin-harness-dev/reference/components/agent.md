# Agent

An Agent as a thing on disk: its Agent State, settings, memory, vault, MCP servers, export and import, deletion, and the API that lets programs call it. Running it is the engine and `chat.md`; models and keys are Project configuration (`model.md`); what a plugin installs into it is `plugins.md`.

## Where it lives

| Path | Holds |
| --- | --- |
| `<project>/agents/<id>/agent_state/` | `system_config.yaml`, `AGENTS.md`, `.vault.toml`, `skills/`, `hooks/`, `memory/`, `tools/`, `schedule/`, `workbenches/` |
| `<project>/agents/<id>/` | beside it: `traces/`, `scratchpad/`, `workspaces/`, `snapshots/`, `app/` |
| `library/agent/src/` | list, create, delete, config, export, import, memory; `routes/`, `web/`, `cli/` |
| `packages/core/src/state/` | paths, defaults, kernel update, vault, memory indexes, built-in Agents |
| `packages/core/src/agent.ts` | builds a Session and each context from Agent State |
| `packages/core/src/environment/mcp/` | MCP connections and tools |
| `library/agent-api/`, `packages/server/src/amsp/` | API settings and keys; the public routes `/api/amsp/v1` |
| `plugins/agent-development/` | the Skills that teach an Agent to build and drive Agents |

## Rules

State
- An Agent exists while its `system_config.yaml` does. The database row is an index; a folder without a row is listed, a row without the file is not.
- Read Agent State when a model context opens and never inside one. A saved change reaches new Sessions at once and a running one after its next compaction. Only the approval mode and the compaction fields apply at once.
- Edit `system_config.yaml` as a YAML document, only the keys asked for: comments and unknown keys are the user's.
- Settings that expose an Agent or loosen its approval live in the server's database, never in Agent State: the Agent can write its own State.
- A confining sandbox leaves Agent State read-only. Do not add a write path that goes around it.

Defaults
- A change of `defaultSystemConfig()` moves `KERNEL_VERSION` and the tab hashes in `kernel-history.ts`; `kernel-version.test.ts` names the edit.
- A kernel update replaces a tab only when it still equals an old default. An edited tab stays whole. Name, description, author, version and MCP servers are never touched.

Secrets
- Vault values reach command environments and MCP entries that name them as `${KEY}`. They never enter a prompt, a Trace, a log, an export, a snapshot or an API answer; key names may.
- `.vault.toml` is mode 0600. Overwriting an Agent keeps its vault, and an unreadable vault stops the import.
- Store API keys of the Agent API as hashes and show a key once.
- What decides who may reach an Agent takes a person's sign-in (`requireHuman`): every command of an Agent holds the local token.

Packages
- Check a zip's sizes and counts before inflating it. Refuse links, paths outside the root, and any `.git` segment.
- Back up the current State before an overwrite. A part the package leaves out stays as it is.
- `system_agent` hosts the system apps and never runs a Session; `default_agent` cannot be deleted; an employed Agent answers 409.
- Delete by renaming into `agents/.deleting/`, then purge in the background and resume the purge at the next start.

MCP
- Tools are named `mcp__<server>__<tool>`. A server that fails to connect is reported and never stops the Session from opening.
- `stdio` servers run under the Session's sandbox; `http` and `sse` ones do not.

## Change together

- A field of `system_config.yaml`: core types and defaults, `agent-config-service.ts`, the settings tab, both dictionaries, `configuration.*.md`, and the kernel record if the default moves.
- The Agent State layout: `paths.ts` in core, export, import, snapshot, `sessions-and-traces.*.md`, the `agent-initialization` Skill. Data on disk needs the owner's decision first.
- An API route or its wire form: `packages/amsp`, `agent-api.*.md`, PRFC-0018. Outside programs depend on it.
- A CLI flag of `penguin agent`: `cli.*.md`, `penguin-orchestration/reference/agent.md`.
- A Skill under `plugins/`: its version and the plugin's (`node scripts/check-plugin-versions.mjs origin/main`).

## Prove it

- Config, memory, kernel, deletion, transfer: `library/agent/test/`.
- Defaults: core `kernel-version.test.ts`; prompt assembly: `prompt-cache-*.test.ts`; memory: `memory.test.ts`; MCP: `mcp-config.test.ts`, `mcp-tools.test.ts`.
- Server: `agent-archive.test.ts`, `agent-transfer.test.ts`, `vault.test.ts`, `system-agent.test.ts`, `agents-delete-employed.test.ts`.
- Agent API: `agent-api-settings.test.ts`, `amsp-routes.test.ts`, `amsp-session-stream.test.ts`.

## Read more

- `packages/docs/content/agents.en.md`, `configuration.en.md` (Agent config, Memory, Vault), `agent-api.en.md`, `self-improvement.en.md`
- `rfcs/PRFC-0015-agent-state.md`, `rfcs/PRFC-0018-amsp.md`, `rfcs/PRFC-0019-rsi-toolkits.md`
