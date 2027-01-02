# MCP

Connects the MCP servers an Agent lists and offers their tools beside the built-in ones. An entry is Agent configuration (`agent.md`); the values it refers to are the Vault's (`vault.md`); a plugin that brings a server installs an entry (`plugins.md`).

## Where it lives

In core, so the CLI and the SDK have it too. The rest edits the list. There is no CLI command for it.

| Path | Holds |
| --- | --- |
| `packages/core/src/environment/mcp/config.ts` | From an open `config` object to a checked transport; the `${KEY}` references |
| `packages/core/src/environment/mcp/provider.ts` | `McpToolProvider`: the servers of a Session, and the tool list of a model context |
| `packages/core/src/environment/mcp/server.ts` | `McpServerClient`: one server: connect, call, connect again, close |
| `packages/core/src/environment/mcp/gateway.ts` | `mcp_search` and `mcp_call`, the way to servers with `exposure: on-demand` |
| `packages/core/src/environment/mcp/redaction.ts` | Puts `${KEY}` back for a vault value in an error text, and takes the sign-in's access tokens out of everything a server answers |
| `library/mcp` | The OAuth sign-in: its flow, the credentials and their renewal. Core knows of it only what is in `mcp/auth.ts` |
| `packages/core/src/environment/environment.ts` | Owns the provider, the timeouts and the output cap |
| `<agent>/agent_state/system_config.yaml` | `tools.mcpServers[]`: `{ name, config, plugin? }` |
| `library/agent/src/routes/agent-config.ts` | `POST …/config/mcp-test` |
| `library/agent/src/web/agents/mcp-server*`, `mcp-sign-in.tsx` | The list, the form and its conversion; the check after a save; the sign-in |
| `library/plugin/src/web/plugin-mcp.tsx`, `packages/core/src/plugin/library.ts` | Servers a plugin carries |
| `library/session/src/web/chat/mcp-connect-banner.tsx` | What the chat shows of a connect phase |

## Rules

Entries
- Interpret `config` only in `config.ts`. An invalid entry is a warning and is skipped; one typo in the file must not keep an Agent from opening.
- `command` means `stdio`, `url` means `http`; `sse` is always explicit.
- Save writes first and then tests the connection. The test never decides whether an entry is stored.
- The form keeps keys it does not know (`extras`) and the `plugin` mark, or an uninstall no longer finds its server.

Connecting
- Connect lazily, in parallel, once per phase, each server within its `connectTimeoutMs`. A failure is reported and skipped, never thrown.
- A server whose key the vault lacks is never contacted. That one, and one that waits for a sign-in, is reported as waiting for the user, not as broken.
- The tool list is a snapshot per model context. A changed one (`tools/list_changed`) and a server that went away count from the next context.
- When a context opens, keep every connection whose transport, vault values included, is unchanged.
- A call that was sent is not sent again, unless the server certainly did not run it (`wasNotRun` in `errors.ts`).
- No context waits for an on-demand server, and nothing it does changes the tool list.

Tools
- The name is `mcp__<server>__<tool>`. Skip one the model APIs would refuse, with a warning.
- `readOnlyHint` is a claim of the server: only an explicit `true` reads as read-only, unless the entry sets `permission`. The level counts in the read-only approval mode alone.
- An `mcp_call` is approved, and shown to hooks, as the tool it names.
- Environment is the only timekeeper. The SDK's own timeout is pushed out of the way.

Safety
- `stdio` servers start through the Session's confiner. `http` and `sse` ones are other machines and are not confined: say so.
- The vault as a whole never reaches a server's process, only the keys its entry names. No reference in the host of a URL.
- A server may repeat what it was sent. Its errors go through `redaction.ts` before they are logged, recorded or shown to the model; results and tool definitions do for access tokens only.
- A token goes only to the URL and issuer it was issued for, and into no API answer, prompt, Trace or log. Only the Project owner in person signs in or out.
- The test route fills in vault values only for an entry saved exactly as tested, or a member could send the values anywhere. It writes nothing.

## Change together

- A field of an entry: `config.ts`, `mcp-servers-form.ts`, the dialog, both dictionaries, `tools.*.md` (MCP Servers), `agents.*.md` (Add an MCP server), `penguin-orchestration/reference/mcp.md`.
- An outcome of a connect: the record's type in `packages/amsp`, the banner, `plugin-mcp.tsx`, the row's icon in the settings.

## Prove it

- Core: `mcp-config.test.ts`, `mcp-tools.test.ts` (starts real servers), `mcp-lifecycle.test.ts`, `mcp-on-demand.test.ts`, `mcp-sign-in.test.ts`, `plugin-mcp-install.test.ts`.
- Sign-in: `library/mcp/test`, server `mcp-oauth.test.ts` and `mcp-oauth-session.test.ts`.
- Routes: `library/agent/test/agent-config-mcp-servers.test.ts`, server `agent-mcp-servers.test.ts`.
- Form, dialog and sign-in: `library/agent/src/web/test/mcp-*.test.ts`.

## Read more

- `packages/docs/content/tools.en.md` (MCP Servers), `agents.en.md` (Tools tab), `skills.en.md` (MCP servers in a plugin)
