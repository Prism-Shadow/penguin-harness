# Vault

The secrets of one Agent: environment variables its commands get and its prompt only names. Keys of models are Project configuration (`model.md`); keys that let programs call the Agent are `agent-api.md`.

## Where it lives

| Path | Holds |
| --- | --- |
| `<agent>/agent_state/.vault.toml` | The table, plain text, mode 0600; no file when it is empty |
| `packages/core/src/state/agent-vault.ts` | Read, write, the rules for a key and a value |
| `packages/core/src/agent.ts` | Reads it when a model context opens |
| `packages/core/src/environment/` | Puts it into the environment of commands, and into MCP entries |
| `library/project/src/vault-routes.ts` | `GET` and `PUT …/vault` |
| `library/agent/src/agent-config-service.ts` | `getVault`, `updateVault`: masking and the whole-table save |
| `library/project/src/cli/config.ts` | `penguin config vault` |
| `library/agent/src/web/agents/vault-tab.tsx`, `vault-add-dialog.tsx` | The Vault tab |

## Rules

Where a value may go
- Into the environment of the Agent's commands, and into the MCP entry that names it as `${KEY}`. Nowhere else.
- Never into a prompt, a log, an API answer, an export or a snapshot. Key names may go everywhere.
- `read_file` refuses `.vault.toml` by name, also under another spelling or behind a link. A command can still print a value: the vault keeps secrets out of the prompt, it does not hide them from the Agent.
- An error text that may repeat a value goes through the redaction of the MCP provider.
- A Trace exported with its Agent carries `[vault:<KEY>]` in place of each value of 8 characters or more. The Trace on disk is not changed.

Reading and writing
- Read it when a context opens. A saved change reaches new Sessions at once and a running one after its next compaction. Do not rebuild a running Session for it.
- `PUT` replaces the table: a key left out is deleted, a value left out is kept, a new key needs one. Members read masked values; the owner writes.
- The rule for a key is that of a shell variable, the cap on a value that of a process environment. Both live in core, and the API uses the same ones.
- A key an older hand wrote badly is ignored on reading, not an error.
- The variables through which a command reaches its server (`controlEnv`) win over an entry of the same name.
- A subagent with another Agent gets that Agent's vault, never its parent's.
- `vault.enabled` off hides the names from the prompt. Commands still get the values.
- An overwriting import keeps the vault that is there. A package never brings one.

The CLI writes the file itself and asks no server, so it does not notice a wrong Agent id. Its defaults are the default Project and Agent, not those of the Session it runs in.

## Change together

- What a value may reach: this list, `configuration.*.md` (Vault), `tools.*.md` (Vault references), the dialog that warns about secrets in a chat.
- The prompt block: `default-config.ts` moves the kernel (`agent.md`).
- A CLI option: `config.messages.ts` in both languages, `cli.*.md`, the `penguin-config` Skill.

## Prove it

- Prompt and context: core `agent.test.ts`; environment: `environment.test.ts`, `exec-session.test.ts`; MCP: `mcp-config.test.ts`, `mcp-tools.test.ts`.
- API: server `vault.test.ts`; exports: `agent-archive.test.ts`, `library/agent/test/agent-transfer.test.ts`.
- CLI: `library/project/test/config-vault.test.ts`; dialog: `library/agent/src/web/test/vault-add-dialog.test.ts`.

## Read more

- `packages/docs/content/configuration.en.md` (Vault), `agents.en.md` (Vault tab), `cli.en.md` (vault)
