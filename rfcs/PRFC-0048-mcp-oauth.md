# PRFC-0048 MCP OAuth Sign-In

[中文版](PRFC-0048-mcp-oauth.zh.md)

- Feature Name: `mcp-oauth`
- Start Date: 2026-12-04
- Category: Harness / Agent
- Related: [PRFC-0015](./PRFC-0015-agent-state.md) "Agent State", [PRFC-0018](./PRFC-0018-amsp.md) "AMSP and Agent API", [PRFC-0026](https://github.com/Prism-Shadow/penguin-harness/pull/1875) "Authorization" (proposed), [PRFC-0047](https://github.com/Prism-Shadow/penguin-harness/pull/2034) "On-Demand MCP Discovery and Execution" (proposed)

## Summary

A Project owner can sign an Agent in to a remote MCP server that requires OAuth, from the Web App. The PenguinHarness server runs the flow, keeps the tokens in its own database and attaches them to requests; the Agent never receives them. A credential works only for the server address it was issued for. When it is lost, that one server asks for a new sign-in and the Session goes on.

## Motivation

Many hosted MCP servers accept only OAuth. Today an entry can carry only a static header or environment variable, so the only way in is to obtain a token elsewhere, paste it into the vault, and do so again whenever it expires.

The vault is also the wrong place for such tokens. Its values reach the Agent's commands as environment variables. That is acceptable for a key the owner chose to paste, but not for a refresh token, which is a long-lived grant and changes as it is used.

## Guide-level explanation

The owner adds a server by its URL. Saving stores the entry first, whatever the server says, and then checks the connection. If the server answers `401`, the same dialog goes on to the sign-in; whoever leaves it finds **Sign in** on the server's row. It names the host where the owner will be asked to approve, then opens that page in the browser. Afterwards the row shows **Signed in**: whose sign-in it is, and the way out. A server that needs no sign-in shows nothing.

When the browser can't be sent back (a plain-HTTP address in the local network, a remote machine), the owner copies the address where the browser ended up into the dialog. This also serves a PenguinHarness server that has no browser of its own, so the CLI has no sign-in.

If a tool needs more rights than were granted, only that call fails, and the owner is offered **Grant more access**.

Everyone who uses the Agent acts with the identity the owner signed in with, as with the vault today. Members see whose it is, and cannot change it.

## Reference-level explanation

### Which servers can sign in

Any `http` or `sse` entry without an `Authorization` header of its own; an entry with one is connected with that header. The server's `401` decides whether a sign-in is needed, because whoever pastes a URL doesn't know. The entry's `oauth` block is optional and holds only overrides: client id and secret, scopes, and the issuer.

### Where credentials live

In the PenguinHarness server's database, in a file only its account can read, bound to the Project, the Agent, the entry's name, its URL and the issuer. When the entry gets another URL or names another issuer, or is removed, or its Agent or Project is deleted, the credential is deleted; bringing the entry back afterwards doesn't restore it. What was changed in the file by hand is noticed when the servers are next saved or the sign-ins next listed.

### The flow

The protocol is the [MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), run with the functions of the official SDK. The flow around them is ours, because no unattended Session may start a sign-in:

1. **Start.** A pending sign-in with a PKCE verifier and a random `state` lasts ten minutes and is good for one answer. A newer one for the same server replaces it.
2. **Return.** The browser arrives at one fixed address, which only deposits the answer. It asks for no login, because the browser may have none there; so it must have no effect of its own. It names the Project, Agent and server, for somebody who was only sent the link.
3. **Finish.** The code is redeemed when the owner who started the sign-in asks for its outcome, or pastes an address that matches the expected one and its `state`.

The installation registers itself with the authorization server at each sign-in. A server that takes no registration needs a client id in the entry.

### Checks before anything is trusted

The MCP server names its own authorization server, and both write addresses that this host then contacts.

| Subject | Rule |
| --- | --- |
| `iss` in the response ([RFC 9207](https://www.rfc-editor.org/rfc/rfc9207)) | Must be the recorded issuer; absent although advertised: refuse. Nothing else of the response is read before |
| PKCE | Refuse unless the metadata lists `S256` |
| `resource` ([RFC 8707](https://www.rfc-editor.org/rfc/rfc8707)) | The metadata must be about the entry's URL. Without metadata the entry's URL is sent, cut before the first vault reference |
| The server's own URL | `https`, or `http` at a literal loopback or private address: elsewhere the token could be read on its way |
| Every other URL | `https` and not in a private network, except on the hosts that the entry itself names (its URL, its issuer). An entry at a literal local address may have its sign-in beside it. `http` for the sign-in page and the tokens only when both are on this machine, also for a LAN server that is its own sign-in service. No redirect to another origin |
| A client secret in the entry | Sent only to the issuer the entry names. Without one the sign-in doesn't start, since the MCP server could name an issuer that collects secrets |
| The entry's headers | Sent to the MCP server only |

### Scopes

The entry's scopes win, because a person wrote them; otherwise those of the server's challenge, otherwise those its metadata lists. What refused calls ask for is bounded in number and length. **Grant more access** asks for what is granted already and what the call lacked, so nothing is lost.

### Using and refreshing a token

A Session asks the host for the token before each request and reports a refusal; the request is then sent once more with the new token. For the host:

- A credential is refreshed once at a time however many Sessions ask. Many servers take a refresh token once and end the grant when they see it again. For the same reason a refresh is not cancelled.
- The sign-in ends when the refresh is refused for good (`invalid_grant`, `invalid_client`, `unauthorized_client`), when a fresh token is refused at once, or when there is nothing to refresh with. Any other failure is temporary and keeps it.
- What a Session holds serves one sign-in. After a sign-out or a new sign-in it gets no token, and the server is connected anew: an on-demand server ([PRFC-0047](https://github.com/Prism-Shadow/penguin-harness/pull/2034)) at the next search or call, a direct one at the next call or context. Tools of the earlier account are not shown to the next one.

Signing out deletes the credential at once and then asks the authorization server to revoke it, and so does removing the entry or the Agent. A sign-in that has ended can be signed out of too. Tokens that a new sign-in replaces are only deleted.

A Session on another machine uses that machine's server and its credentials; none is copied. An imported Agent has none. A server that waits for a sign-in reports the existing `mcp_sign_in_required`.

## Invariants

### The Agent is never handed a credential

> No interface PenguinHarness offers an Agent, whether prompt, tool result, environment, file tool, export or API, carries a token from [the credential store](#where-credentials-live).

An Agent can be steered by text it reads. What it was never given it can't pass on.

### A credential speaks only to the server it was issued for

> A stored credential is sent only while the entry has the URL [recorded at sign-in](#where-credentials-live) and, if it names an issuer, the recorded issuer.

Members, plugins and the Agent itself can edit an entry. Without this binding, changing a URL would be enough to collect a token.

### Sign-in is a person's act

> [Starting and finishing a sign-in](#the-flow) takes the Project owner as a person, never an Agent, a Session, a plugin or the local API token.

A sign-in decides as whom the Agent acts. That choice must not fall to the Agent. Ending one is not protected in this way: whoever may edit the entry ends it by changing the URL.

### A lost credential costs one server

> When a credential is lost, only its server becomes unavailable; the Session, its other tools and other servers go on, and [nothing asks for a sign-in](#using-and-refreshing-a-token) in the middle of a run.

Sessions run on schedules and for other people, with nobody there to answer.

## Drawbacks

- **A shell can get at the tokens.** A command that can read the data root can read the database, and the factory presets of the [sandbox](./PRFC-0009-sandbox.md#default-presets) limit writes, not reads. A command can also exchange the local API token for a session that counts as a person's. Masking the data root and cutting the network to the server closes both.
- **Names are judged before the connection, not on it.** A name that changes its answer in between leads to a server without a certificate for it, so TLS ends the attempt. Behind an outbound proxy only names that also resolve here can be judged.
- **One identity per Agent.** For mail or documents, members may not expect to act as the owner.
- **An approval link can be passed on.** Whoever approves it lends their identity to the Agent of the owner who sent it. The pages say what is being approved; nothing technical prevents it.

## Rationale and alternatives

| Alternative | Why not |
| --- | --- |
| **Tokens in the vault** | Its values are given to the Agent's commands, and every refresh would rewrite a file the owner edits |
| **The SDK's complete flow inside a Session** | It starts a new authorization when a refresh fails for a passing reason. In an unattended run nobody could finish it |
| **A listener on a random loopback port**, as CLI agents have | PenguinHarness already runs a server the browser can reach. Where it can't, a second port wouldn't help either |
| **The OS keychain** | A headless server has none, and the credentials belong to Projects, not to the user who runs the server |
| **Credentials per user from the start** | It first needs an answer to whose identity a schedule or another member uses |

## Prior art

[pi](https://github.com/earendil-works/pi) and [Claude Code](https://code.claude.com/docs/en/mcp) also try a sign-in without any configuration and accept a pasted address. [Codex](https://github.com/openai/codex) also reads the stored token again before a refresh and doesn't let a cancelled caller stop it. The deposit-only callback is that of PenguinHarness's own model provider sign-in.

## Unresolved questions

1. **Identity per user.** Whose credential is used when a schedule, an organization or another member starts the Agent? This depends on [PRFC-0026](https://github.com/Prism-Shadow/penguin-harness/pull/1875).
2. **Who may loosen a signed-in server's permission.** Any member can edit an entry, and `permission: r` lets its tools run in read-only mode without asking, now with the owner's identity.

---

## Changes

### v1.0.0

- Initial version: sign-in for any `http` or `sse` server that answers `401`; credentials in the server's database, bound to Agent, entry, URL and issuer; a callback that only deposits; response and address rules; one refresh at a time; four invariants.
