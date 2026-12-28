# PRFC-0048 MCP OAuth Sign-In

[中文版](PRFC-0048-mcp-oauth.zh.md)

- Feature Name: `mcp-oauth`
- Start Date: 2026-12-04
- Category: Harness / Agent
- Related: [PRFC-0015](./PRFC-0015-agent-state.md) "Agent State", [PRFC-0018](./PRFC-0018-amsp.md) "AMSP and Agent API", [PRFC-0026](https://github.com/Prism-Shadow/penguin-harness/pull/1875) "Authorization" (proposed), [PRFC-0047](https://github.com/Prism-Shadow/penguin-harness/pull/2034) "On-Demand MCP Discovery and Execution" (proposed)

## Summary
[summary]: #summary

A Project owner can sign an Agent in to a remote MCP server that requires OAuth, from the Web App or the CLI. The PenguinHarness server runs the flow, keeps the tokens in its own database and attaches them to requests; the Agent never receives them. A credential works only for the server address it was issued for. When it is lost, that one server asks for a new sign-in and the Session goes on.

## Motivation
[motivation]: #motivation

Many hosted MCP servers accept only OAuth. Today an entry can carry only a static header or environment variable. An entry that declares `oauth` is skipped with `mcp_sign_in_required`, and the message says that sign-in is not supported. A pasted URL without that block fails with a plain connection error. The only way in is to obtain a token elsewhere, paste it into the vault, and do so again whenever it expires.

The vault is also the wrong place for such tokens. Its values reach the Agent's commands as environment variables. That is acceptable for a key the owner chose to paste, but not for a refresh token, which is a long-lived grant and changes as it is used.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Signing in

The owner adds a server by its URL. The server answers `401`, and the Agent's MCP settings show **Sign in**. The dialog names the host where the owner will be asked to approve, then opens that page in the browser. After approval the browser returns to PenguinHarness and the server shows **Signed in**. An on-demand server ([PRFC-0047](https://github.com/Prism-Shadow/penguin-harness/pull/2034)) works from the next call, a direct one from the next model context.

When the browser can't be sent back (a plain-HTTP address in the local network, a remote machine, the CLI), the owner copies the full address of the page where the browser ended up and pastes it into the dialog or the terminal.

The same is available as `penguin agent mcp ls`, `login` and `logout`, for an owner who has signed in with `penguin auth login`.

### What a server's state means

| State | Meaning | What to do |
| --- | --- | --- |
| Signed in | There is a credential, and it works as far as is known. Nothing is asked of the server to find out | Nothing |
| Sign in | The server asks for a sign-in, or the entry declares one, and there is no credential for this address | Sign in |
| Sign in again | The grant was revoked or has expired, or the sign-in service no longer accepts this client | Sign in |
| Could not check | The server or its sign-in service did not answer | Wait or retry; the credential is kept |
| Not needed | The server answered without a sign-in, or the entry has its own `Authorization` header | Nothing |
| Not checked yet | Nobody has asked the server yet, or a vault key that the entry refers to is missing | Nothing, or add the key |

If a tool needs more rights than were granted, only that call fails. The server stays connected, and the owner is offered **Grant more access**.

Everyone who uses the Agent acts with the identity the owner signed in with, as with the vault today. Members see the state and whose sign-in it is, and cannot change it.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Which servers can sign in

Any `http` or `sse` entry without an `Authorization` header of its own. The server's `401` decides whether a sign-in is needed, not the configuration. An entry with its own header is connected with that header, as today. `sse` servers share the same credentials and get nothing beyond that, because MCP has deprecated the transport.

The `oauth` block is optional and holds only overrides: client id and secret, scopes, and the issuer, for servers whose metadata is missing or wrong.

### Where credentials live

Credentials are rows in the PenguinHarness server's database, beside the refresh material of model providers. Each is bound to the Project, the Agent, the entry's name, the entry's canonical URL and the issuer. If any of them changes, the credential no longer applies and the server asks for a sign-in; the token is not sent to the new address. Changing the address in the Agent's configuration, or removing the entry, also ends the sign-in for good: the credential is deleted, and changing the address back doesn't restore it. Deleting the Agent or the Project deletes its credentials.

No route returns a token, and none appears in a prompt, a command's environment, a Trace, an export or a log. Access token, refresh token and client secret are redacted from everything an MCP server returns. That includes values a refresh or a sign-out has replaced: the last 16 per server, kept in memory and so only until a restart. The file tools refuse the database.

### The flow

The protocol follows the [MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), revision 2026-07-28, and uses the functions of the official SDK for discovery, registration, PKCE, exchange and refresh. The flow around them is ours:

1. **Start.** The host discovers the protected resource and its authorization server and creates a pending sign-in with a PKCE verifier and a random `state`. It lasts ten minutes and can be used once.
2. **Return.** The browser arrives at one fixed path, `/api/mcp-oauth/callback`, where `state` finds the pending sign-in. The callback only deposits the code. It needs no login, because the browser may have none at that address.
3. **Finish.** The page or CLI of the owner who started the sign-in polls, and that triggers the exchange. The callback page names the Project, Agent and server, so that somebody who was sent an approval link can see what it was for.
4. **Paste.** A pasted address must match the expected origin, path and `state`, and then takes the same way.

Starting, pasting, polling and signing out require the Project owner and a person's sign-in. The API token that an Agent's commands hold is refused.

### Checks before anything is trusted

| Subject | Rule |
| --- | --- |
| `iss` in the response ([RFC 9207](https://www.rfc-editor.org/rfc/rfc9207)) | Advertised but absent: refuse. Present: must equal the recorded issuer exactly. On a mismatch the response's error text is not shown |
| PKCE | Refuse unless the metadata lists `S256`. A missing list counts as no |
| `resource` ([RFC 8707](https://www.rfc-editor.org/rfc/rfc8707)) | The metadata may name the entry's URL or a parent path on the same origin. That string is sent unchanged. Without metadata, the entry's URL is sent; if it contains vault references, only the part up to the last `/` before the first one, so that no vault value leaves |
| The entry's own URL | `https`, or `http` on a loopback or private address. For an entry with a public `http` address a sign-in is refused, because the token would travel unencrypted. An `http` name is looked up again before each request and gets no token once it answers from a public address |
| Every OAuth URL | `https`. Loopback and private addresses only if the entry's own URL is one, checked on the address actually connected to; `http` only on such an address, and only if the entry spells out a local address itself. For an entry with a name, that is the address its server answered from during the sign-in; a separate DNS lookup proves nothing. A name that leads to this machine opens the way to itself only, not to the private network. When a refresh is refused because of that, the server is contacted once more: if it answers from a private address now, that holds for this refresh alone and isn't stored. Behind an outbound proxy the proxy resolves the names, so only literal addresses can be judged. No redirect to another origin; limits on time and size |
| Authorization page | Opened only if `https`, or `http` on loopback |
| The entry's headers | Sent only to the MCP server's origin, never to a discovery or OAuth URL |

### Client identity

In this order:

1. The client id configured in the entry. Without `oauth.issuer` it goes to the issuer that the MCP server names. A client secret beside it needs `oauth.issuer` in the entry and is sent to that issuer only. The MCP server names its own authorization server and could name one that collects secrets. Without the issuer the sign-in doesn't start; the message names the issuer that was found and the line to add.
2. A [Client ID Metadata Document](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-client-id-metadata-document-00) that the installation serves itself, if it has a public `https` origin and the authorization server supports such documents and `iss`.
3. Dynamic Client Registration ([RFC 7591](https://www.rfc-editor.org/rfc/rfc7591)). The registration is kept per issuer and redirect address, once a sign-in with it has finished. It is dropped when a sign-in with it is never answered, and when no credential uses it after a sign-out. An authorization server that has forgotten the client shows its error to the person only, so nothing else would end the use of a dead registration. MCP 2026-07-28 deprecates this method, but many servers offer nothing else.
4. Otherwise the owner is asked for a client id.

An authorization server that doesn't support `iss` could be confused with another one: a malicious server could have an honest server's code delivered to itself. Such a server therefore gets a registration of its own for the entry and, where registration allows it, a callback path extended by a hash of the entry.

### Scopes

The entry's own scopes win if set, because a person wrote them. Otherwise the scopes named in the server's challenge are requested, and otherwise those its metadata lists. `offline_access` is added when the authorization server advertises it and at least one other scope is known; with none, the request names no scope at all. **Grant more access** adds the scopes granted so far and those the failed call needs, so nothing already granted is lost.

### Using and refreshing a token

A Session asks the host for the current token before each request and reports a `401`. It holds no token cache and never starts a sign-in. The host then:

- refreshes 30 seconds before expiry, or after a `401`; the request is then retried once;
- runs one refresh per credential at a time and reads the stored credential again first, so that a token somebody else has just renewed is used;
- saves the new tokens before they are used, and only if the stored version is still the one it started from. It checks that the database takes writes before it sends the request. If the database fails while the answer is on its way, the new tokens are used from memory and stored as soon as it works again;
- never cancels a refresh because its caller has gone, since the old refresh token may already be spent; only the request's own time limit ends it;
- ends the sign-in and drops its tokens in four cases: the refresh is answered with `invalid_grant`; a token without a refresh token has expired; the server answers `401` to a token without a refresh token; the server answers `401` to a token that was renewed less than 60 seconds ago. Then the owner has to sign in again;
- keeps the tokens when the client is refused. On `invalid_client` or `unauthorized_client` it tries once more with the client id and secret the entry has now. If that is refused too, the server shows **Sign in again** but the tokens stay, and a later request tries again, at most once a minute. A new sign-in replaces the credential and the registration. A network error, a timeout or a server error is temporary and keeps the credential.

An on-demand server is used as whoever is signed in at that moment. After a sign-in the next search or call works in the same model context, and the tool list the model was given stays the same. After a sign-out, or a sign-in with another account, the tools the earlier account was offered are no longer found. A connection belongs to the account it was opened with: a call that is under way when the sign-in changes isn't sent again as somebody else, but fails and says that it may have taken effect.

These rules hold for the whole process, not for one instance of the platform: a hot update hands running Sessions over to a new generation ([PRFC-0015](./PRFC-0015-agent-state.md#the-handoff)), and for a while both can use the same credential.

### Signing out

The credential is deleted locally at once. Revocation at the authorization server is attempted afterwards; its failure changes nothing for the user. The [on-demand catalog](https://github.com/Prism-Shadow/penguin-harness/pull/2034) of that server is dropped with it.

### Remote machines

A Session on another machine runs against that machine's own server and database. Its credentials live there, sign-in uses the paste path, and no token is copied between machines.

### Compatibility

- Entries with an `Authorization` header and all vault contents are unchanged. Nothing is migrated on the Agent's side.
- Entries that declare `oauth` and are skipped today can be signed in to. Plugins that already ship the block need no change.
- An imported Agent has no credentials and shows **Sign in**.
- AMSP gains no record or error code: a server that needs a sign-in reports the existing `mcp_sign_in_required`.
- The MCP connection fixes that [PRFC-0047](https://github.com/Prism-Shadow/penguin-harness/pull/2034) lists as groundwork, redaction of results among them, are needed here too. The on-demand tools are not.

### What tests must show

All against a local fake authorization server:

- A pasted URL without an `oauth` block leads to a sign-in; a static header wins.
- A wrong `iss`, one that was advertised but is missing, a missing `S256`, a reused, expired or foreign `state`: refused, and no code is sent.
- Ten Sessions, and two generations of the platform, cause one refresh. A temporary failure keeps the credential, `invalid_grant` doesn't. `invalid_client` keeps the tokens and asks for a sign-in.
- After a change of URL or issuer the server at the new address receives no token.
- A member, the local API token and a Session are refused at every sign-in route.
- Metadata that points to a private address, directly, by redirect or, without an outbound proxy, by DNS, is not fetched.
- A sign-in for an entry with a public `http` address doesn't start.
- A `403 insufficient_scope` fails one call and leaves the others working.
- No token appears in a Trace, an export, a prompt, a command's environment, an API answer or a log, even if the MCP server echoes it.

## Invariants
[invariants]: #invariants

### The Agent is never handed a credential

> No interface PenguinHarness offers an Agent, whether prompt, tool result, environment, file tool, export or API, carries a token from [the credential store](#where-credentials-live).

An Agent can be steered by text it reads. What it was never given it can't pass on.

### A credential speaks only to the server it was issued for

> A stored credential is sent only while the entry has the URL [recorded at sign-in](#where-credentials-live) and, if it names an issuer, the recorded issuer; any other URL or issuer makes the server ask again.

Members, plugins and the Agent itself can edit an entry. Without this binding, changing a URL would be enough to collect a token. An entry without `oauth.issuer` accepts the issuer that its server names at the sign-in, and a configured client id is sent there. A client secret never is.

### Sign-in is a person's act

> [Starting and finishing a sign-in](#the-flow) takes the Project owner as a person, never an Agent, a Session, a plugin or the local API token.

A sign-in decides as whom the Agent acts. That choice must not fall to the Agent. Ending one is not protected in this way. The sign-out itself takes the owner, but anyone who may edit the Agent's configuration ends the sign-in for good by changing the server's address or removing the entry, because a token must not go to another address. How a shell can get past this rule is under [Drawbacks](#drawbacks).

### A lost credential costs one server

> When a credential is lost, [only its server](#what-a-servers-state-means) becomes unavailable; the Session, its other tools and other servers go on, and nothing asks for a sign-in in the middle of a run.

Sessions run on schedules and for other people, with nobody there to answer.

## Drawbacks
[drawbacks]: #drawbacks

- **A shell can get at the tokens.** A command that can read the data root can read the database, tokens included. A command also holds the local API token and can exchange it for a session that counts as a person's. The sandbox is off by default, and its factory presets don't take these ways away: on Linux and macOS they limit writes but not reads, the data root gets no special treatment, and the network is open ([PRFC-0009](./PRFC-0009-sandbox.md#default-presets)). It takes both of these: masked paths over the data root, and a network that doesn't reach the server. `none` is such a network; `local` still reaches a server on the same machine. Masking the whole data root also hides the Session's scratchpad in it.
- **Behind an outbound proxy, names are not judged.** The proxy resolves them, so a server's metadata can name a host that the proxy finds in a private network. Only literal private addresses are refused there.
- **One identity per Agent.** For mail or documents, members may not expect to act as the owner.
- **An approval link can be passed on.** Whoever approves it lends their identity to the Agent of the owner who sent it. The authorization page and the callback page say what is being approved; nothing technical prevents it.
- **Pasting an address is clumsy.** The browser shows an error page at that moment, and the owner has to copy its address.
- **A gap for some preregistered clients.** With a client id from the owner and an authorization server without `iss`, neither a registration of its own nor a separate callback path can be enforced. The protection against confusing two authorization servers is then missing.
- **Tokens are not encrypted at rest.** They are exactly as readable as the model providers' tokens in the same database.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

| Alternative | Why not |
| --- | --- |
| **Tokens in the vault** | Its values are given to the Agent's commands, and every refresh would rewrite a file the owner edits |
| **The SDK's complete `auth()` flow inside a Session** | It may register a client or start a new authorization when a refresh fails for a passing reason. In an unattended run nobody could finish it. We use its individual functions |
| **A listener on a random loopback port**, as CLI agents have | PenguinHarness already runs a server the browser can reach. Where it can't, a second port wouldn't help either |
| **The OS keychain** | A headless server has none, and the credentials belong to Projects, not to the user who runs the server |
| **A lock across processes** | One server owns a data root. A lock within the process and a version check in the database are enough |
| **Requiring the `oauth` block** | Whoever pastes a URL doesn't know that it is needed and sees only a failed connection |
| **Credentials per user from the start** | It first needs an answer to whose identity a schedule or another member uses |
| **Doing nothing** | OAuth-only servers stay out of reach, or their tokens end up in the vault |

## Prior art
[prior-art]: #prior-art

As of December 2026:

- **[pi](https://github.com/earendil-works/pi)** (MCP in its core since 2026-09-29) tries sign-in for any HTTP server without its own header, accepts a parent path as resource, has a paste path, and uses a document published on its own site before registration. It keeps tokens in a JSON file and uses lock files, because several pi processes share it. We take over the first three.
- **[Codex](https://github.com/openai/codex)** reads the stored token again before a refresh, doesn't let a cancelled caller stop it, and gives a server without `iss` a callback path of its own. It distinguishes a missing sign-in from an unknown state. We take over all of these. It stores tokens in the keychain with a file as fallback, which suits a program for one person.
- **[Claude Code](https://code.claude.com/docs/en/mcp)** has `login` and `logout` commands with a paste option, and lets configured scopes win over discovered ones.
- **PenguinHarness's own model provider sign-in** already keeps the verifier on the server, limits a flow to ten minutes and one use, and lets the callback only deposit the code. This design reuses that shape.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. **Identity per user.** Should a credential be able to belong to a user, and whose is used when a schedule, an organization or another member starts the Agent? This depends on [PRFC-0026](https://github.com/Prism-Shadow/penguin-harness/pull/1875).
2. **A shared client document.** One document published by the project would spare installations without a public origin the registration. The project would have to host it permanently, which is the maintainers' decision.
3. **Who may loosen a signed-in server's permission.** Any member can edit an entry, and `permission: r` lets its tools run in read-only mode without asking, now with the owner's identity. Should that need the owner?

## Future possibilities
[future-possibilities]: #future-possibilities

- The client credentials grant, for servers used by machines without a person.
- Sign-in through an organization's identity provider.
- A **Sign in** button in the conversation, where a call failed for want of it.
- Encryption at rest, for all of the server's stored tokens together.

---

## Changes

### v1.0.0

- Initial version: sign-in for any `http` or `sse` server that answers `401`; credentials in the server's database, bound to Project, Agent, entry, URL and issuer; a fixed callback that only deposits the code, with a paste path; response, address and scope rules; one refresh at a time per credential; four invariants.
