# MCP

Connects the MCP servers an Agent lists and offers their tools beside the built-in ones. An entry is Agent configuration (`agent.md`); the values it refers to are the Vault's (`vault.md`); a plugin that brings a server installs an entry (`plugins.md`).

## Where it lives

In core, so the CLI and the SDK have it too. The rest edits the list.

| Path | Holds |
| --- | --- |
| `packages/core/src/environment/mcp/config.ts` | From an open `config` object to a checked transport; the `${KEY}` references |
| `packages/core/src/environment/mcp/provider.ts` | `McpToolProvider`: connect, discover, call, redact, close |
| `packages/core/src/environment/environment.ts` | Owns the provider, the timeouts and the output cap |
| `<agent>/agent_state/system_config.yaml` | `tools.mcpServers[]`: `{ name, config, plugin? }` |
| `library/agent/src/routes/agent-config.ts` | `POST …/config/mcp-test` |
| `library/agent/src/web/agents/mcp-server*` | The list, the form and its conversion |
| `library/plugin/src/web/plugin-mcp.tsx`, `packages/core/src/plugin/library.ts` | Servers a plugin carries |
| `library/session/src/web/chat/mcp-connect-banner.tsx` | What the chat shows of a connect phase |

There is no CLI command for it.

## Rules

Entries
- Interpret `config` only in `config.ts`. An invalid entry is a warning and is skipped; one typo in the file must not keep an Agent from opening.
- `command` means `stdio`, `url` means `http`; `sse` is always explicit.
- The form keeps keys it does not know (`extras`) and the `plugin` mark, or an uninstall no longer finds its server.

Connecting
- Connect lazily, in parallel, once per phase, each server within its `connectTimeoutMs`. A failure is reported and skipped, never thrown.
- A server whose key the vault lacks, or that needs an OAuth sign-in, is never contacted. Report it as waiting for the user, not as broken.
- Discovery is a snapshot per connection: `tools/list_changed` is ignored, because the tool list may not change inside a model context.
- When a context opens, keep every connection whose entry, vault values included, is unchanged.

Tools
- The name is `mcp__<server>__<tool>`. Skip one the model APIs would refuse, with a warning.
- `readOnlyHint` is a claim of the server: only an explicit `true` reads as read-only, unless the entry sets `permission`. The level counts in the read-only approval mode alone.
- Environment is the only timekeeper. The SDK's own timeout is pushed out of the way.

Safety
- `stdio` servers start through the Session's confiner. `http` and `sse` ones are other machines and are not confined: say so.
- The vault as a whole never reaches a server's process, only the keys its entry names. No reference in the host of a URL.
- A server may repeat what it was sent. Put every error text through `redactVaultValues` before it is logged, recorded or shown to the model.
- The test route fills in vault values only for an entry saved exactly as tested, or a member could send the values anywhere. It writes nothing.

## Change together

- A field of an entry: `config.ts`, `mcp-servers-form.ts`, the dialog, both dictionaries, `tools.*.md` (MCP Servers), `agents.*.md` (Add an MCP server), `penguin-orchestration/reference/mcp.md`.
- An outcome of a connect: the record's type in `packages/amsp`, the banner, `plugin-mcp.tsx`, the row's icon in the settings.

## Prove it

- Core: `mcp-config.test.ts`, `mcp-tools.test.ts` (starts real servers), `plugin-mcp-install.test.ts`.
- Routes: `library/agent/test/agent-config-mcp-servers.test.ts`, server `agent-mcp-servers.test.ts`.
- Form and dialog: `library/agent/src/web/test/mcp-servers-*.test.ts`.

## Read more

- `packages/docs/content/tools.en.md` (MCP Servers), `agents.en.md` (Tools tab), `skills.en.md` (MCP servers in a plugin)
