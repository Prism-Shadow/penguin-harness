# PRFC-0048 MCP OAuth Sign-In

[中文版](PRFC-0048-mcp-oauth.zh.md)

- Feature Name: `mcp-oauth`
- Start Date: 2026-12-04
- Category: Harness / Agent
- Related: [PRFC-0009](./PRFC-0009-sandbox.md) "Agent Sandbox", [PRFC-0015](./PRFC-0015-agent-state.md) "Agent State", [PRFC-0018](./PRFC-0018-amsp.md) "AMSP and Agent API", [PRFC-0022](./PRFC-0022-rfc-invariant.md) "RFC Invariant", [PRFC-0026](./PRFC-0026-authorization.md) "Authorization", [PRFC-0047](./PRFC-0047-on-demand-mcp.md) "On-Demand MCP Discovery and Execution"

## Summary
[summary]: #summary

This RFC lets a remote MCP server that requires OAuth be signed in to from PenguinHarness. Sign-in follows the authorization flow of the [MCP specification](https://modelcontextprotocol.io/specification): OAuth 2.1 Authorization Code with PKCE, the protected resource and authorization server discovered from the server itself, and a client identity chosen in the order Client ID Metadata Document, Dynamic Client Registration, pre-registered client. The browser's redirect lands on a route of the PenguinHarness server, with a paste-the-redirect-URL path where that route is out of the browser's reach. The resulting tokens belong to the Agent, live in a credential store owned by the server and outside every Agent-reachable path, are bound to the server's canonical resource URL, and are attached to requests by the host only when it connects or calls. Secret redaction is extended to every MCP result. Entries that send their own `Authorization` header keep working unchanged.

## Motivation
[motivation]: #motivation

### Servers that only speak OAuth are skipped today

An Agent's MCP servers are declared in `tools.mcpServers[]` of its `system_config.yaml`. The only credential an entry can carry is static: a header (`http` / `sse`) or an environment variable (`stdio`) written as a `${KEY}` reference into the Agent's vault, `agent_state/.vault.toml`, and substituted when the server connects. An entry that declares an `oauth` block without its own `Authorization` header is not contacted at all: the connect phase reports it with the error code `mcp_sign_in_required` and the message that this version does not support sign-in. The Web App shows a sign-in-required mark on such a server and offers nothing to press. Plugins already ship `oauth` blocks (`scopes`, `client_id`, `client_secret`); they are shape-checked and then unused.

A growing share of hosted MCP servers accept nothing but OAuth. For them, the only way in today is to obtain a token by hand elsewhere, paste it into the vault as a static bearer header, and paste a new one each time it expires.

### The vault is the wrong place for OAuth tokens

The vault is a plaintext TOML file inside the Agent's state directory. Project members read it masked and the owner writes it; its values reach `exec_command` subprocesses as environment variables and are substituted into MCP transports. That is acceptable for a key the owner chose to paste. It is not acceptable for an access token and a refresh token minted by a third party on the owner's behalf: a refresh token is a long-lived grant, a token rotates on every refresh, and neither should ever be readable by the Agent whose tools use it. Redaction today covers vault values only in connect errors and thrown call errors, so a server that echoes its bearer token in a successful or `isError` result hands it to the model.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Signing in from the Web App

A Project owner opens an Agent's MCP settings, or a plugin card, and sees a server marked as needing sign-in. The mark now carries a Sign in action. Pressing it opens the server's authorization page in a new browser tab. After the owner approves there, the authorization server redirects the browser to a callback route of the PenguinHarness server, the server exchanges the code for tokens, and the tab closes or shows that sign-in finished. The server's mark changes to signed in, and the next connect uses the token.

Members who are not the owner see the same status (signed in, sign-in required, expired) and cannot start or end a sign-in, the same split the vault uses today. The desktop shell opens the authorization page in the system browser; the redirect lands on the same server route, since the desktop shell talks to a local PenguinHarness server.

### Signing in without a reachable callback

The callback route only works when the browser that approves can reach the PenguinHarness server at a redirect URL the authorization server accepts. When it cannot (the server runs on a remote host reached over SSH, the Web App is served over plain HTTP on a LAN address, or the sign-in starts from the CLI), sign-in uses a loopback redirect URL instead. The browser lands on a loopback address that loads nothing, and the owner copies the URL from the address bar and pastes it into the Web App dialog or the CLI prompt. The server checks the pasted URL against the pending sign-in and finishes the exchange the same way.

### Signing out and expiry

Signing out deletes the stored credential and, when the authorization server advertises a revocation endpoint, asks it to revoke the token. When a token expires the host refreshes it without involving anyone. When a refresh fails because the grant was revoked or expired, the server returns to sign-in-required: tool calls on it fail with a sign-in-required error, every other tool and server keeps working, and the Session goes on. Nothing opens a browser in the middle of a Session.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Which entries can sign in

Sign-in applies to `http` and `sse` entries that declare an `oauth` block and send no `Authorization` header of their own. A static `Authorization` header wins: an entry that has one is connected with it and never offered sign-in, which is how every existing header-based entry keeps its behavior. An `oauth` block on a `stdio` entry is ignored with a warning, as the MCP specification leaves `stdio` credentials to the environment.

The `oauth` block keeps the shape plugins already validate and gives each field its meaning:

- `scopes`: the scopes requested when the server's challenge or metadata does not name them.
- `client_id`: a pre-registered client to use instead of automatic client identity.
- `client_secret`: that client's secret, written as a `${KEY}` vault reference like any other entry secret.

An entry may also name an authorization server metadata URL to use instead of discovery, for servers whose protected resource metadata is missing or wrong.

### The sign-in flow

1. **Discovery.** The host contacts the server without a token, reads the `WWW-Authenticate` challenge, fetches the protected resource metadata ([RFC 9728](https://www.rfc-editor.org/rfc/rfc9728)), and from it the authorization server metadata ([RFC 8414](https://www.rfc-editor.org/rfc/rfc8414) or OpenID Connect discovery). The configured metadata URL, when present, replaces the authorization server step. The resource URL named in the metadata must match the entry's URL; the server's **canonical resource URL** is fixed from it.
2. **Client identity** (see below).
3. **Authorization request.** The host creates a pending sign-in holding a PKCE verifier ([RFC 7636](https://www.rfc-editor.org/rfc/rfc7636), S256 only), a `state` value, the redirect URL, the canonical resource URL, the issuer, the Agent, the server entry, and the user who started it. The verifier never leaves the server. The request carries the `resource` parameter ([RFC 8707](https://www.rfc-editor.org/rfc/rfc8707)) set to the canonical resource URL. A pending sign-in is single-use and expires after a few minutes.
4. **Callback.** The redirect, through the server route or a pasted URL, is accepted only for a live pending sign-in whose `state` matches and whose issuer matches the response's `iss` parameter when the authorization server sends one ([RFC 9207](https://www.rfc-editor.org/rfc/rfc9207)). The code is exchanged with the verifier and the `resource` parameter, and the tokens go straight into the credential store. Neither the code nor any token is returned to the browser, written to a URL, or logged.

Every URL in the flow (the server, the metadata documents, the authorization and token endpoints) must be HTTPS, except loopback addresses.

### Client identity

An entry whose `oauth.client_id` is set uses that pre-registered client; this is the operator's explicit choice. Otherwise the host picks a client identity automatically, in this order:

1. **Client ID Metadata Document.** When the authorization server advertises support, the client id is the HTTPS URL of a metadata document that PenguinHarness publishes on its own site. Because one document serves every installation, it lists loopback redirect URLs only; it is used when the server's callback is itself on loopback, or with the paste path.
2. **Dynamic Client Registration** ([RFC 7591](https://www.rfc-editor.org/rfc/rfc7591)). When the authorization server offers a registration endpoint, the host registers a client for this installation's own redirect URL and keeps the registration in the credential store, reused across sign-ins to the same issuer.
3. **Pre-registered client.** When neither is available, sign-in stops and asks the owner for a client id (and secret, if the client is confidential).

No MCP server, authorization server, or vendor is special-cased in this selection.

### The credential store

OAuth credentials live in a store owned by the PenguinHarness server, inside the home root and outside every Project and Agent directory. A stored credential is keyed by the Project, the Agent, the server entry name, and the canonical resource URL, and records the issuer, the client identity, the granted scopes, the access token with its expiry, and the refresh token.

The store is not the vault and is never reached through it: no `${KEY}` reference resolves to a stored token, `exec_command` subprocesses never receive one, file tools and the sandbox view never reach the store, and Agent export, snapshots, and import never carry it. Under [PRFC-0026](./PRFC-0026-authorization.md), read access to the home root is administrator authority, which places the store on the same side of the boundary as the server's own API token.

### Token use and refresh

The host attaches the access token when it opens a transport or sends a request, inside the MCP provider; the token never passes through the Agent's configuration, the model's context, a tool argument, or a [PRFC-0047](./PRFC-0047-on-demand-mcp.md) bridge payload. The token is sent only to the canonical resource URL it was issued for.

Refresh happens shortly before expiry or on a `401` from the resource. Refreshes of one credential are serialized across every PenguinHarness process that shares the home root, so two Sessions using the same credential never spend the same rotating refresh token twice; a process that waited for the lock reads the refreshed token rather than refreshing again. A refresh that fails with `invalid_grant`, or a resource that keeps answering `401` after a successful refresh, marks the credential expired. A `403` with `insufficient_scope` marks it as needing a new sign-in with the wider scopes. Either way the server becomes sign-in-required; no Session is ended and no other server is touched.

### Binding a credential to its resource

A stored credential applies to an entry only when the entry's canonical resource URL and issuer are the ones recorded at sign-in. If the Agent's configuration, an Agent editing its own state, or a plugin update changes the entry's URL or metadata override, the stored credential no longer matches, the server is sign-in-required, and the credential is never sent to the new address. Together with the existing refusal of `${KEY}` references in a URL's authority, no configuration can steer a stored token to a host of its choosing; only a new sign-in by a human can bind a credential to a new resource.

### Ownership and who may sign in

In this version a credential belongs to the Agent. It has the semantics the vault has today: one identity per Agent and server, used by every Session of that Agent whoever triggered it, including members of the Project who may use the Agent, schedules, and organization runs. Who may sign in, sign out, or replace a credential is who may write the vault today, the Project owner. Starting or completing a sign-in requires a human principal: an Agent's role-bound token, a subprocess token, or a Session cannot start a sign-in, answer a callback, or read a stored credential through any route.

Deleting an Agent or Project deletes its stored credentials.

### Redaction

The host redacts secrets from every MCP output before it leaves the provider: successful results, `isError` results, thrown errors, connect errors, and resource contents, in every projection that [PRFC-0047](./PRFC-0047-on-demand-mcp.md) derives from them. The redacted set is the server's resolved vault values plus its OAuth access token, refresh token, and client secret, in raw, percent-encoded, and JSON-escaped forms, under the existing minimum-length rule.

### Protocol surface

No AMSP record, field, or enum value is added. A server that needs sign-in keeps reporting `mcp_sign_in_required` in `mcp_connect_end` results for direct servers, and the `sign_in_required` status on the [PRFC-0047](./PRFC-0047-on-demand-mcp.md) bridge for on-demand servers; only the message changes from "not supported" to an instruction to sign in. An expired credential is reported the same way. Sign-in, sign-out, and status are management operations on the HTTP surface and are not Session records. No token, code, verifier, or client secret appears in any record.

### Compatibility with existing entries

Nothing on disk is migrated. Entries with a static `Authorization` header connect as before. Entries that declare `oauth` without such a header, skipped today, become sign-in-able and stay sign-in-required until the owner signs in. Plugin `oauth` blocks are read with the meaning given above. Vault contents are unchanged.

## Invariants
[invariants]: #invariants

### The Agent never holds its OAuth credentials

> However an Agent reaches an MCP server, the host attaches the token from [the credential store](#the-credential-store) at connect or call time, and no model context, tool output, vault, file, sandbox view, export, or protocol record visible to the Agent ever contains a stored token.

The point of moving tokens out of the vault is that a prompt-injected or self-editing Agent cannot read the grant it acts under. If any Agent-facing path exposes a token, the store is a second vault with extra steps, and a refresh token leaks a long-lived grant rather than a key the owner chose to paste.

### A credential speaks only to the resource it was issued for

> Whatever the configuration later says, a stored credential is sent only to the canonical resource URL and issuer [recorded at sign-in](#binding-a-credential-to-its-resource), and a change to either makes the server sign-in-required instead of redirecting the credential.

Agent configuration is writable by plugins and, under self-modification, by the Agent itself. Binding the credential to its audience means none of those writers can exfiltrate a token by editing a URL; only a fresh, human sign-in creates a credential for a new resource.

### Sign-in is a human act

> Whichever surface starts it, a sign-in, sign-out, or credential replacement is performed by a human principal holding the [right to write the Agent's secrets](#ownership-and-who-may-sign-in), never by an Agent, a Session, a plugin, or a subprocess credential.

A sign-in decides which outside identity an Agent acts as. Letting an Agent or a plugin start or complete one would let it choose its own authority, which is the decision the owner keeps today by being the only writer of the vault.

### A lost credential degrades to sign-in-required

> When a credential expires, is revoked, or lacks a scope, [token refresh](#token-use-and-refresh) returns that one server to sign-in-required without ending the Session, disturbing other servers, or opening an interactive prompt mid-Session.

Sessions run unattended, on schedules and for other members. A token lifecycle event on one server is ordinary and must look like any other unavailable server, not like a failure of the Session.

## Drawbacks
[drawbacks]: #drawbacks

- **One identity per Agent.** Every member who uses the Agent acts under the owner's sign-in, as with the vault today. For servers that act on personal data (mail, documents) this is often not what members expect.
- **Unconfined shells are still administrators.** An Agent whose sandbox is off and whose shell can read the home root holds administrator authority under [PRFC-0026](./PRFC-0026-authorization.md), and with it the store. The store removes every Agent-facing path to the tokens; it does not make an unconfined shell less powerful.
- **The paste path is clumsy.** Copying a URL from an address bar that shows an error page is unfamiliar. It is needed wherever the server's callback cannot be the redirect URL.
- **A published client metadata document.** Client ID Metadata Documents require PenguinHarness to publish and keep a document at a stable HTTPS URL; installations that cannot reach it fall back to registration or a pre-registered client.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

| Alternative | Why it was not chosen |
| --- | --- |
| Store tokens in `.vault.toml` | Readable by members (masked) and by the Agent's shell environment, plaintext beside the Agent's state, and rewritten on every refresh. It mixes a third-party grant with keys the owner chose to paste |
| A loopback listener on a random port, as CLI agents do | PenguinHarness already runs an HTTP server the browser can reach; a second listener adds a port to firewall and fails on remote hosts, where the paste path is needed anyway |
| OS keychain | Not available on a headless Linux server, and a multi-user server's credentials belong to Projects, not to the OS user who runs it |
| Per-user credentials in v1 | Requires deciding whose identity an Agent uses when a schedule or another member triggers it; recorded as an open question instead of guessed |
| Let the Agent run the flow through a tool | The Agent would see the code or the token and would choose its own identity |

## Prior art
[prior-art]: #prior-art

- **MCP authorization** ([specification](https://modelcontextprotocol.io/specification), authorization section). OAuth 2.1 with PKCE, protected resource metadata ([RFC 9728](https://www.rfc-editor.org/rfc/rfc9728)), authorization server metadata ([RFC 8414](https://www.rfc-editor.org/rfc/rfc8414)), resource indicators, Client ID Metadata Documents, and Dynamic Client Registration. This RFC follows it and adds where the tokens live and who may obtain them.
- **pi** ([pi-mono MCP documentation](https://github.com/badlogic/pi-mono), "Authenticate with OAuth"; [the reversal post](https://earendil.com/posts/you-said-no-mcp/)). PKCE with a loopback callback, `/mcp login`, a paste-the-redirect-URL path for SSH, RFC 9728 and RFC 8414 discovery with an `authServerMetadataUrl` override, and `clientRegistration: auto` choosing a Client ID Metadata Document before Dynamic Client Registration, with explicit modes and a pre-registered client as alternatives. Tokens are stored as a plaintext JSON file with mode `0600`, keyed by server name and URL, and refresh is serialized across processes with lock files. Reusing a pi login for a server is allowed only in user-level configuration and only over HTTPS, so a project file cannot exfiltrate credentials; this RFC's resource binding is the same defense, made independent of which file declares the server.
- **pi-mcp-adapter** ([repository](https://github.com/nicobailon/pi-mcp-adapter), `docs/auth.md`). Uses the official SDK's OAuth support, stores tokens in the OS keychain by default with an encrypted file as an opt-in, supports the client credentials grant, and has a manual flow for headless machines.
- **Claude Code** ([MCP documentation](https://code.claude.com/docs/en/mcp)). OAuth through Dynamic Client Registration, a Client ID Metadata Document, or a pre-registered client whose secret is kept in the macOS keychain; header helpers run only after the workspace is trusted; servers are scoped to local, project, or user configuration.
- **Cloudflare Code Mode** ([post](https://blog.cloudflare.com/code-mode/)). A supervisor attaches credentials to outbound calls so that sandboxed code never sees API keys. This RFC applies the same rule to the Agent and its tools.
- **PenguinHarness model provider sign-in.** Provider key minting already runs PKCE on the server, keeps the verifier in server memory, binds a pending flow to a user and Project for a few minutes, and keeps refresh material in the server's database rather than in Project files. MCP sign-in reuses that shape.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. **Per-user identity.** Should a credential be able to belong to a user instead of the Agent, and when a member, a schedule, or an organization run triggers an Agent, whose identity does it use? This depends on the human role sessions [PRFC-0026](./PRFC-0026-authorization.md) lists as a future possibility. Until it is settled, an Agent uses the identity its owner signed in with, and nothing in the credential key prevents adding a user to it later.
2. **Remote revocation on deletion.** Deleting an Agent or Project deletes its stored credentials. Whether it should also call each authorization server's revocation endpoint, and what happens when that call fails, is open. Exported archives, snapshots, and imported Agents never carry credentials in either case; an imported Agent starts sign-in-required.
3. **Agents on remote machines.** When a Session runs on another machine, should MCP connections that use a stored credential be made by the server that owns the store, or may an access token (never a refresh token) be handed to the remote host for the duration of a connection?
4. **Encryption at rest.** The store is protected by the home-root boundary. Whether it should additionally be encrypted with a key held outside the home root is open.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Per-user credentials**, once the first unresolved question is decided: the same store keyed additionally by user, with a resolution rule for Sessions a user did not start.
- **Client credentials grant** for machine-to-machine servers, using the entry's pre-registered client without a browser.
- **Enterprise-managed authorization**, where an organization's identity provider issues tokens for MCP servers without each owner signing in.
- **Signing in from a sign-in-required tool error**, where the Web App offers the owner the Sign in action inline when a Session reports that a server needs it.

---

## Changes

### v1.0.0

- Initial version: OAuth 2.1 Authorization Code with PKCE sign-in for `http` and `sse` MCP servers with RFC 9728 discovery and a metadata override; client identity by Client ID Metadata Document, Dynamic Client Registration, or pre-registered client; a server callback route with a paste path; a server-owned credential store outside every Agent-reachable path with host-side token injection, cross-process refresh serialization, and resource binding; Agent-owned credentials signed in by the Project owner; redaction of vault values and OAuth secrets from every MCP output; four conceptual invariants.
