---
title: Security Model
description: How access to PenguinHarness works, from claiming a fresh server to revoking sessions, plus the mechanics underneath.
---

PenguinHarness runs agents with real credentials on real machines, so it is worth knowing exactly who can do what, and on what proof. This page follows the scenarios in the order you meet them, and collects the mechanics (session tokens, what is on disk, the network surface) at the end.

- **First start of a new server?** See [Claim a fresh server](#claim-a-fresh-server).
- **Need to set, change, or recover a password?** See [Manage passwords](#manage-passwords).
- **Scripting or using the CLI on the same machine?** See [Automate on the local machine](#automate-on-the-local-machine).
- **Driving other machines over ssh?** See [Manage remote machines over ssh](#manage-remote-machines-over-ssh).
- **Need to take access away?** See [Revoke access](#revoke-access).

One principle runs through every scenario:

> **Reading the data root is ownership.** The data root (`~/.penguin/data` by default) holds every model credential and every conversation. A secret stored beside them could not protect them from someone who can already read them, so the model never pretends otherwise. Instead, it makes that ownership safe to use: short-lived, revocable, and never requiring a password to be stored or sent.

## What you get

| Capability | Where |
| --- | --- |
| Claim a fresh server through a printed sign-in link; no password exists yet, and none is shown | The startup notice |
| Sign in with a password, stored as an scrypt hash, with attempts throttled | Web login page, `penguin auth login` |
| The desktop app signs its own window in, silently | A session the app mints into the data root |
| Mint a session from local ownership, with no password involved | `penguin auth token` |
| Exchange local ownership for a one-hour Penguin Remote browser session | `POST /api/remote/session` |
| Manage machines over ssh with no password on the wire | The **Machines** page |
| Sessions are server-side rows: revocable one by one and surviving a restart; ordinary login sessions renew while in use (30 days), while short sessions keep their issued expiry | Everywhere |
| Every session records how it was established | Its `via` value (see below) |
| Revoke one session, or every session a user holds | **Sign out**, admin password reset |
| Recover a lost admin password from the machine itself | `penguin server reset-admin-password` |

Each authentication source has a `via` value recording how it was established:

- `password`: a typed password; the public API also reports CLI-minted sessions this way
- `desktop`: the desktop app's own window
- `setup`: the sign-in link on a fresh server
- `cli`: the internal source stored for a session minted by `penguin auth token`
- `remote`: a one-hour browser session issued to Penguin Remote from the local API token; it counts as a person's sign-in
- `token`: the local API token itself, presented as a Bearer header

## Claim a fresh server

A fresh server has no usable password: the seeded value is generated, hashed, and discarded unseen. To let you in anyway, the server prints a sign-in link at every start until a password is set:

```
+---------------------------------------------------------------------------------------+
|   This server has no admin password yet. Open this link to claim it:                  |
|                                                                                       |
|     http://localhost:7364/api/auth/claim?token=...                                    |
|                                                                                       |
|   The link lasts 30 days or until a password is set; restarting prints a fresh one.   |
+---------------------------------------------------------------------------------------+
```

1. Start the server.
2. Copy the sign-in link from the startup output.
3. Open the link in a browser. You land signed in as the built-in `admin` account.
4. Set a password.

### Why the link is safe to print

The link is not one-shot, because a mail client may fetch it before you do and a second open must still work. Three other limits make it safe to print to a console:

- It works **only while the server is unclaimed**, and for at most 30 days. Once a password exists it is refused, so a console scrollback is not a way in.
- The value it is checked against lives **in memory and is replaced at every restart**. A link from an earlier run is refused; if you missed the notice, restart the server and read the new one.
- A wrong token and an already-claimed server get **the same answer**, so a stale link cannot even reveal which of the two it is.

> [!NOTE]
> In a container, the notice goes to the container's log (`docker logs`). The `localhost` in the link is the server's own view of itself. With the documented loopback port mapping, that is your view too, so open the link as printed on the machine running Docker. If the container is published to a network, replace `localhost` with the host you reach it on. Keep the token as it is either way.

`PENGUIN_SEED_ADMIN_PASSWORD` pins the password instead, but only on the first start with an empty data root.

The session the link grants carries `via: setup`. It has exactly one special allowance, setting a password without entering an old one (none exists), and nothing else; in particular, it gets none of the desktop-only routes.

### Sign in from the desktop app

The desktop app signs its window in the way `penguin auth token` mints a session: by writing a session row into the data root's own database, which only an account that can write the data root can do. The window gets that session's cookie and is signed in with `via: desktop`, whoever started the server. The app opens the desktop link and stops a server with a separate, short-lived session of the same kind, so signing out in the window does not cut the app off.

## Manage passwords

A password must be at least 8 characters. It is stored one way only: as an scrypt hash (`N=16384`, a salt per password, and the parameters stored alongside so the cost can rise later). There are four ways to set one, depending on who is asking.

### Change your own password

If you know the current password, use **Change password** in your user settings (see [Change your password](/settings#change-your-password)). The current password is verified first.

### Set a password without an old one

A `setup` session (see [Claim a fresh server](#claim-a-fresh-server)) or the desktop app's own window can set a password without supplying an old one. Both belong to accounts whose password is a random value nobody has seen, so there is nothing to enter as the old password. How the session was established is the authorization.

### Reset another user's password

An admin sets a new initial password for another account with **Reset password** in user management (see [Reset a user's password](/settings#reset-a-users-password)). The user is asked to change it at the next sign-in, and every session that user holds is revoked. See [Revoke access](#revoke-access).

### Recover a lost admin password

**Before you begin**

- Access to the server's machine, with the server stopped. Local filesystem access is the authorization.

1. Run `penguin server reset-admin-password`.
2. Start the server. It prints a fresh sign-in link.
3. Open the link and set a password, as in [Claim a fresh server](#claim-a-fresh-server).

The admin account returns to the unclaimed state, and all of its sessions are revoked. The rescue produces nothing to write down.

### Sign-in attempt limits

Password logins, wherever they come from, are throttled per username with exponential backoff. After five failed attempts, each further attempt waits 1 second, doubling up to 60 seconds. Unknown usernames are throttled identically, so the throttling does not reveal whether an account exists. Neither does the response time: an unknown username is checked against a dummy hash, so every attempt costs exactly one scrypt derivation.

## Automate on the local machine

Scripts and the CLI never need a password, because local ownership already outranks one.

When a CLI command runs against a server on this machine, it authenticates with the local API token, which the server writes to `<root>/api-token` at every start. See [CLI Reference](/cli#server-connection).

The local API token cannot change an agent's exposure: turning an agent's API on, keyless access, its approval mode, its keys and the server-wide Agent API switch take a person's sign-in, because every agent's commands carry that token. The server refuses the token on them with `403` `human_required`, and outside a Session the CLI then sends the request once more with your stored sign-in, if you have one; `penguin auth token`, below, gives the CLI that sign-in. This keeps an agent from exposing itself through the credential the harness hands it; it is not a boundary, since a process running as the data root's OS account can mint a session too. What bounds an agent is a sandbox that closes both ways named under [what is on disk](#what-is-on-disk); the presets alone don't.

For the same reason the token can read the plugin settings (Settings → Plugins) but not save them or run their actions, so an agent cannot loosen its own sandbox or switch on a plugin's riskier powers. A plugin command can also ask to run for a person rather than for the administrator the token stands for: an agent's call then needs a Session, and runs as the signed-in person whose message that Session is working on right now. With no such run in progress — a schedule nobody signed for, the Agent API, company mode, a goal, or a run someone else steered — it is refused. A schedule's runs count as the person who saved it with their own sign-in, until an agent or anyone else changes its file. This narrows the token as well; it is not a boundary: an agent can name another Session of a Project it reaches and borrow the person whose run is in progress there. Real confinement waits for each Session to get a credential of its own.

Penguin Remote may exchange that local ownership for a browser session by sending `POST /api/remote/session` with `Authorization: Bearer <local API token>`, `Content-Type: application/json`, and an empty JSON object. This is the only accepted credential: password, desktop, setup, and Remote cookies are refused even when they belong to the administrator. Refused cookie requests do not renew the session or set a Cookie.

The response contains a new raw `penguin_session` token for the built-in administrator, with a fixed one-hour expiry and an internal `via: remote` marker. It is returned with `Cache-Control: no-store`; the Harness response does not set a Cookie. Penguin Remote's local proxy must set the Cookie on its public-domain response and must treat the returned token as a credential: do not log, cache, or expose it elsewhere. The endpoint does not enable CORS.

The public API reports this session as `remote`, and it counts as a person's sign-in: like a password sign-in, it can change an agent's exposure, choose the browser backend and pair a browser. It opens nothing reserved for the desktop app's own window, and changing the password from it still asks for the current one. Because the session is minted from the local API token, an agent that holds the token can exchange it for one and make those changes too. As above, the token's limits are not a boundary.

A script that needs a session of its own mints one. A session is a row in the data root's `web.db`, so the CLI writes one:

```bash
penguin auth token          # no password, no prompt: inserts a session row
```

Being able to read and write the data root is the whole authorization, and it grants nothing new: the root already holds every credential the token could reach. Minting works whether or not a server is running, and safely alongside one, on any root a server has started at least once: the account it mints for lives in that root's `web.db`.

The minted token lives one hour by default and acts as an ordinary password session, never the desktop kind. Pass `--ttl-seconds` to set another lifetime (at most 30 days), or `--user-id` to mint for an account other than `admin`.

On a multi-user machine, that scoping is the point. The data root belongs to the OS account running the server, so only that account can mint. Everyone else signs in with a password: `penguin auth login --server <url>`.

## Manage remote machines over ssh

The **Machines** page manages other machines over ssh, and everything runs under the ssh account's identity.

To act on a machine's API, the controller runs `penguin auth token` on that machine, over ssh. The machine's own CLI writes a session row into the machine's own database. The only thing that crosses the wire is a one-hour session token.

No password crosses the wire, ever. A machine's admin password stays on that machine, because ssh has already proven everything a password would.

> [!WARNING]
> The trust cuts both ways. Anyone with ssh access to a machine can read its data root by hand, so a minted token grants nothing ssh had not already granted. For exactly that reason, your ssh key is the master credential for every machine it reaches. Guard it at that level.

A Project that syncs model credentials to its machines puts those API keys in each machine's own Project config (mode 0600). A machine that runs your agents necessarily holds the keys they run with.

## Revoke access

A session is a row on the server, so deleting the row revokes the session at once.

| To revoke | Do this | Takes effect |
| --- | --- | --- |
| One session | `penguin auth logout`, or **Sign out** in the Web App | Immediately: the row is deleted |
| One user's sessions | An admin resets that user's password | Immediately: every row for that account is deleted |
| The admin's own sessions | `penguin server reset-admin-password` (server stopped) | At the next start, which prints a fresh first-login link |
| The local API token | Restart the server | At the next start, which writes a fresh token |
| A model API key | Rotate it with the provider, then update the Project config | At the provider |

### If a backup leaks

The design is built around the worst case: **a full backup of the data root leaks**. The response is to rotate the model API keys it contains and to restart the server, and nothing more. Passwords in a backup are scrypt hashes, and the session table holds only the sha256 of each token, never a token.

The one usable credential a backup can hold is the local API token of the server start it was taken from, and a restart replaces it. After that, nothing copied out of the backup can be presented to the live server.

## Windows desktop updates

Windows updates keep electron-updater's SHA-512 check against the update feed and require a valid Authenticode signature. The client pins no signer name, certificate fingerprint or certificate authority, so a certificate rotation at the signing service does not block an update. A cached installer is verified before it is offered and again right before installation; a failed or unavailable check refuses the update, discards the installer and offers a retry. Updates never install on exit.

Trust therefore rests on the GitHub and OSS publishing channels and the accounts that control them. PenguinHarness does not sign the update metadata, so someone able to replace both the metadata and the installer can ship a different, validly signed executable with a matching hash. Clients installed from 0.2.16 or earlier still check the old publisher name and need one manual installation of a newer release.

## How it works

### Sessions

Each cookie carries a 32-byte random token. The session is the `auth_sessions` row keyed by the token's sha256, which holds the account, how the session was established (`via`) and the expiry. Because the row is the session, deleting it revokes the session immediately, and a restart signs nobody out.

A browser session lasts 30 days. Using it a day or more after it was issued or last renewed renews it **in place** for another 30 days: the row's expiry moves, and the cookie value stays the same. The 30 days therefore act as an idle timeout: a session in regular use never expires, and there is never a second copy to chase. Only a session whose own lifetime reaches the renewal window slides, so a one-hour minted token expires after its hour.

Cookies are HttpOnly and SameSite=Lax. They are also Secure when the request really is https, or when a **trusted** proxy says so (`PENGUIN_TRUST_PROXY=1`); by default the `x-forwarded-proto` header is ignored.

### What is on disk

| File | Contains | Kept |
| --- | --- | --- |
| `web.db` | Password **hashes**, session **hashes**, application data; the agents' sign-ins to MCP servers (tokens and client secrets, in plain text) | Permanently; an MCP sign-in until sign-out, or until its server entry is removed or moved in PenguinHarness, or its agent or Project is deleted. An entry deleted in the file by hand leaves it stored; a server added under that name in PenguinHarness starts signed out |
| `<project>/.project_config.toml` | Model API keys, inline, mode 0600 | Until edited |
| `cli-session.json` | One live session token, mode 0600 | Until sign-out or expiry |
| `api-token` | The local API token, mode 0600: admin authority for any request that sends it as a Bearer header | Until the next server start |

Never on disk in usable form: session tokens (only their sha256) and passwords. A chosen password exists only as an scrypt hash, and a seeded one is discarded as soon as it is created.

The local API token is on disk on purpose. Reading it proves access to the data root, which is admin authority already, and each server start replaces it.

Model API keys and MCP sign-ins cannot be reduced further: they must reach the providers and servers verbatim, so they cannot be hashed. No API answer contains an MCP token, and `read_file` refuses `web.db`, but an agent's shell can still read it, because it has the rights of the server's user. The [sandbox](/settings#sandbox) presets don't prevent this: they limit writes, leave reads open and keep the network at **Full**. A command can also exchange the local API token it carries for a session that counts as a person's. To close both ways, choose the network **None** (**Localhost** still reaches the server) and enter the data root under **Masked paths**. This needs a backend that enforces both, and hides everything under the data root from the agent's commands and file tools: its Skills, its scratchpad, and a Workspace kept there. The model keys are confined to the Project config, masked in every API response and in the UI, and read in plaintext only at the moment a request is made.

An MCP access token goes over plain `http` only to this machine or the private network. For a Server written as a name, PenguinHarness resolves the name before each request and withholds the token, as unavailable just now, unless every address is local. Two limits remain:

- The name is resolved again when the connection is made. Whoever controls its DNS answers can change them in between, and the token then travels unencrypted to the new address.
- Through an outbound proxy the proxy resolves the names, so PenguinHarness can judge only addresses written as numbers. A new sign-in to an `http://` name is refused there. For a sign-in made without the proxy, the check uses this machine's own DNS answers, not the proxy's.

An `https://` address has neither problem for the token.

### Network surface

The server binds `127.0.0.1` by default. Exposing it (`HOST=0.0.0.0`) is a deployment decision that belongs behind TLS termination. Such a deployment needs `PENGUIN_TRUST_PROXY=1` and a proxy that keeps the external `Host` header unchanged and overwrites `x-forwarded-proto` with `https`, as a single value. If any of these is missing, every browser write, signing in included, is refused with `403` `cross_origin_write`. The proxy should also overwrite `x-forwarded-host` with the external host, or strip it: many proxies keep `Host` and pass a client's own `x-forwarded-host` through. Serve the external host with HSTS as well, so that a browser never loads an `http://` page of it, which anyone on the browser's network path could serve.

The address the browser is on is the server's **public origin**. With the proxy trusted, its scheme comes from `x-forwarded-proto` and its host from `x-forwarded-host`, else `Host`. Each counts only as a single value: a list such as `https, http`, which a proxy that appends instead of overwriting produces, is ignored, as is a scheme other than `http` or `https`, or a host that is not a bare `host[:port]`. Without the proxy trusted, they are the connection's own scheme and the `Host` header. Every address the server hands back to a browser is built on it: a model provider's authorization redirect, and the address a Chrome extension pairs with. The origin check below reads less: the forwarded scheme with the unchanged `Host`, never `x-forwarded-host`. With the proxy trusted, it also refuses a write whose forwarded header is not a single value.

The desktop app's embedded server trusts the forwarded headers. It listens on loopback only, which does not keep every web page off its port: a page whose domain rebinds to `127.0.0.1`, and a preview page on the loopback preview host, reach it and can set any header on their own same-origin requests. Neither holds the App's session cookie, and the guard that keeps the preview host off the API reads the raw `Host`, never a forwarded one. A page on another origin cannot set the forwarded headers on a cross-origin request (that takes a preflight the server never grants) or on a WebSocket handshake. From outside, the server is reached only through the Penguin Remote relay, which terminates TLS in front of it. The relay's last hop, the Penguin Remote client on the user's machine, should keep the public host as `Host` and overwrite `X-Forwarded-Proto` with `https` and `X-Forwarded-Host` with the public host, each as a single value, so the server sees the browser's `https://` address.

During a transition, and on the desktop app's server only, a write whose `Origin` is the request's own origin, the connection's scheme with its `Host`, passes too. Desktops released before the public origin compare `Origin` with that alone, so a relay hop, today the Penguin Remote client, rewrites the browser's `https://` Origin to `http://` when it names the tunnel's own host. Any other server accepts the public origin alone. Behind a TLS-terminating proxy, the request's own origin is `http://` on the public host. Anyone on the browser's network path can serve that page, and a browser that does not tell `http://` from `https://` for `SameSite` sends the session cookie with its WebSocket handshakes and body-less writes, neither of which waits for a preflight. Before 0.3.0 the client stops rewriting `Origin` and sends the two forwarded headers instead, and in 0.3.0 the desktop accepts the public origin alone too.

The API answers only under its canonical application host, which keeps user-generated preview content in a different browser origin from the application's cookies.

Three independent layers block cross-site request forgery: the SameSite=Lax cookie, an origin check on writes, and a Content-Type check. The SameSite=Lax cookie stops a page on another site from riding the session. The origin check refuses a write from another origin with `403` `cross_origin_write`. When the browser sends `Sec-Fetch-Site`, the check also requires `same-origin` there; the browser works that header out itself, scheme included. The API socket and terminal handshakes are held to the same two rules. This check is needed because `SameSite` treats another port of the same host as the same site, so a page served by another program on this machine could otherwise ride the session; some browsers also treat `http://` and `https://` of one host as the same site. The Content-Type check refuses a write whose content type an HTML form could produce, and a write with a body and no `Content-Type`; both refusals answer `415` `unsupported_media_type`.

Two writes are exempt from the origin check: an Agent API write under `/api/amsp/v1` that presents a key as `Authorization: Bearer …`, which the Agent API's own gate judges; and the browser extension's pairing request, which the server answers for the extension's own origin only.
