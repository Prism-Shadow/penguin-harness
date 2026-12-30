---
title: Server API
description: Reference for the PenguinHarness server's HTTP API, covering authentication, every route group, the SSE streaming protocol and DTO type imports.
---

The PenguinHarness server exposes a same-origin HTTP API that the bundled Web App and any other HTTP client use. This page covers authentication first, then the routes grouped by area, each with a route table followed by details, and ends with the SSE streaming protocol. To start the server, see the [Quickstart](/quickstart). The API that programs outside PenguinHarness call with an agent's key is on its own page, [Agent API](/agent-api).

## Overview

- Stack: Hono and `@hono/node-server`; requires Node >= 24.
- Storage: SQLite (the built-in `node:sqlite`, in WAL mode) holds only indexes and aggregates: users, auth sessions, Project authorization, agent and Session indexes, usage, UI preferences, error records and schedule state. All agent, Trace and Workspace data stays as files under `~/.penguin/data`, shared with the CLI and SDK; see the [Configuration Reference](/configuration).
- Binding: `127.0.0.1:7364` by default, adjustable with the `PORT` / `HOST` environment variables.
- Request bodies: writes accept JSON only; the Content-Type check is one of the CSRF defenses. The body size cap is derived from the attachment budget rather than fixed. Attachments travel in the request as base64 `data:` URLs, which inflate them by 4/3, so the cap is `base64(attachmentTotalMb)` plus headroom for one inline image and the JSON framing. That is about 190MB at the default 120MB total, and the cap drops again if an admin lowers the total. The server counts bytes as it reads the body, so a request that declares no length (chunked) is capped the same way.
- JSON answers: under `/api` and `/server`, a JSON answer of 1 KiB or more is compressed for a caller that accepts it — brotli when accepted, gzip otherwise, nothing for a caller that asks for neither (`q=0` is a refusal). A `GET` answer of `200` with a JSON body carries a weak `ETag` computed from its bytes (unless the route sets one of its own), and a request whose `If-None-Match` names it is answered `304` with no body.
- Errors share one shape:

```text
{ "error": { "code": "<machine-readable code>", "message": "<user-facing text>" } }
```

An error that names something a client acts on adds `details`, an object of strings beside `code` and `message`: a 409 `benchmark_exists` names the id in `details.benchmarkId`. Read such facts from `details`, never from the message, which is prose.

## Source layout

```text
packages/server/src
├── index.ts / config.ts / app.ts   # startup entry · env config · the HMR layer's app (network guards, /api/hmr, the platform seam, static hosting; binds no port, testable)
├── api/types.ts                    # the outward DTO contract (type-only import via the "./api" subpath)
├── auth/                           # scrypt passwords, admin seeding, cookie sessions, auth middleware
├── db/                             # node:sqlite connection, schema SQL, one repo per table
├── hmr/                            # hot update: the platform seam and the /api/hmr routes
├── http/                           # the business routes' assembly (app.ts), error bodies, request validation, SSE adapter, routes/
├── machines/                       # remote machines: ssh config, install and connect jobs, the /server/<machineId> proxy
├── organization/                   # company mode's files: chart, tickets, channels, handbook
├── runtime/                        # session-manager (runtime driving) · channel (SSE ring buffer)
│                                   # approvals · usage-recorder · scheduler · title-generator · messaging/ · organization/
├── services/                       # authorization rules, TOML/YAML config IO, Session/Trace/usage/snapshot services
└── terminal/                       # terminals: /api/terminals and the byte-stream WebSocket
```

## Authentication

The API accepts two credentials: a cookie session and the local API token.

- Cookie session: a browser is given `penguin_session_<port>` (HttpOnly, SameSite=Lax), where `<port>` is the port of the address it reached the server on. A client without `Origin` (the CLI, curl) and an address without a port get `penguin_session`; a browser's cookie under the plain name is still accepted. Ordinary login sessions are valid for 30 days with sliding renewal; short CLI- and Remote-minted sessions keep the expiry set when they were issued.
- Passwords are stored as scrypt hashes. A session is a row in `auth_sessions`, keyed by the sha256 of a random cookie token; the raw token is never stored. A session survives a restart, eligible sessions renew in place, and logout deletes the row.
- There is no open registration. At startup the server seeds the built-in admin `admin` with a random password, which it hashes and discards without anyone seeing it. Until a password is set, every start prints a first-login link that claims the account. For automation, `PENGUIN_SEED_ADMIN_PASSWORD` pins a known password instead. An admin creates all other accounts.
- Same-origin only: no CORS middleware is enabled, except on the Agent API's `/api/amsp/v1`, which answers a preflight from any origin and sends `Access-Control-Allow-Origin: *` on a request that carries `Authorization`. That group takes neither credential above: a request presents the agent's API key, or none when the agent allows keyless access. See [Agent API](/agent-api).
- Routes marked admin only answer other users with `403` `admin_required`.

```bash
# Use the password you set when claiming the account from the first-login link.
curl -c cookies.txt -H "Content-Type: application/json" \
  -d '{"userId":"admin","password":"<your password>"}' \
  http://localhost:7364/api/auth/login
```

### Local API token (Bearer)

Every protected route also accepts `Authorization: Bearer <token>` with the **local API token**. The CLI, and agents that drive the harness through it, use this machine-local credential instead of a login.

- The server mints a fresh token at every boot and writes it to `<root>/api-token` with owner-only permissions (`0600`). The previous boot's token stops working as soon as the new one is minted.
- A valid Bearer token authenticates as the built-in `admin`. This is the authorization model by design: local filesystem access to the data root already is admin authority, since whoever can read `api-token` can also read `web.db` next to it. `penguin server reset-admin-password` relies on the same rule.
- Server-driven sessions inject the current token into every tool subprocess as `PENGUIN_API_TOKEN`, together with `PENGUIN_API_URL`, `PENGUIN_PROJECT_ID`, `PENGUIN_AGENT_ID` and `PENGUIN_SESSION_ID`. That is what authorizes an agent's own `penguin` and API calls to reach the server that runs them.
- The token cannot change an agent's exposure. `PUT …/agents/:agentId/api`, `POST …/api/keys`, `DELETE …/api/keys/:keyId`, `POST …/api/try`, and a `PUT /api/admin/settings` whose body carries `agentApiEnabled` answer it `403` `human_required` and write nothing; they take a cookie session. It is the same refusal the [agent browser](#agent-browser) gives the token for choosing a backend and minting a pairing code. The reads stay open to it. Since every tool subprocess holds the token, an agent could otherwise open itself to the network from its own shell. This narrows the credential an agent is handed; it is not a boundary. A process that runs as the data root's OS account outside the sandbox can mint a session itself with `penguin auth token`. The sandbox is the boundary.
- SSE endpoints accept the header like any other route. Consume them with `fetch`, not `EventSource`, which cannot send headers.
- The JSON-only Content-Type check on writes applies to Bearer requests too.

```bash
curl -H "Authorization: Bearer $(cat ~/.penguin/data/api-token)" \
  http://127.0.0.1:7364/api/me
```

### Penguin Remote session exchange

`POST /api/remote/session` converts access to the current local API token into a short browser session for the built-in administrator. It accepts only `Authorization: Bearer <local API token>`: a missing or incorrect Bearer token returns `401`, while an authenticated password, desktop, setup, or Remote Cookie returns `403`. The request must use `Content-Type: application/json`; the body is an empty object (`{}`). No CORS access is added.

The lifetime is fixed at one hour and cannot be selected by the caller. The stored session has the internal source `remote` and is not extended by the 30-day sliding-renewal path. `/api/me` reports it as `sessionVia: "remote"`, and it counts as a person's sign-in: the writes that refuse the local API token with `human_required` accept it, and the Agent identity rules treat it like any other cookie session, so a `sessionId` or `agentId` it sends is not taken as an agent's claim. It opens no route reserved for the desktop app's own window, and a password change from it needs the current password. An agent that holds the local API token can exchange it for such a session as well, so this is not a boundary either; the sandbox is. A Remote Cookie cannot be used to exchange another session; that request needs the actual local API token in the Bearer header. A successful response has `Cache-Control: no-store`, does not include `Set-Cookie`, and returns:

```json
{
  "cookieName": "penguin_session",
  "sessionToken": "<new opaque session token>",
  "expiresAt": "2026-10-14T01:00:00.000Z",
  "maxAgeSeconds": 3600
}
```

`sessionToken` is a raw administrator credential. Penguin Remote's local proxy is responsible for putting it in the named Cookie on a response from the public domain. Clients must not log or cache either the local API token or the returned session token.

The desktop's server trusts the forwarded headers and builds the browser's address from them (see [Security](/security#network-surface)). On every request it forwards, WebSocket upgrades included, the local proxy should therefore keep the public host as `Host` and overwrite `X-Forwarded-Proto` with `https` and `X-Forwarded-Host` with the public host, each as a single value. For desktops released before that, it also rewrites a browser `Origin` of `https://<public host>` to `http://<public host>`, which only a desktop's server accepts; before 0.3.0 it stops rewriting `Origin` and sends only the two headers, and from 0.3.0 the server no longer accepts the rewritten `http://` Origin.

## Auth and Account

Sign-in, sign-out, account claiming, and the current user's password, profile, preferences, archived chats and storage.

| Method | Path | Description |
| --- | --- | --- |
| POST | `/api/auth/login` | Logs in: `{userId, password}` → `{user}` |
| POST | `/api/auth/logout` | Logs out; returns `204` |
| GET | `/api/auth/claim?token=…` | Redeems a sign-in link: sets the cookie and redirects to `/` |
| GET | `/api/install` | Public: `{installId}`, the id of the data root being served |
| GET | `/api/me` | The current user's info |
| PUT | `/api/me/password` | Changes the password: `{oldPassword, newPassword}` |
| PUT | `/api/me/profile` | Sets the avatar and nickname: `{displayName?, avatar?}` → `{user}` |
| GET | `/api/me/prefs` | Reads UI preferences |
| PUT | `/api/me/prefs` | Writes UI preferences (shallow merge); `browserBackend` is refused (`400`), since it is chosen through [`PUT /api/builtin-browser/backend`](#agent-browser), and so is `backgroundImageId`, which only the background image route writes |
| GET | `/api/me/drafts` | Your unsent drafts: `{drafts: {<kind>:<id>: value}}` |
| PATCH | `/api/me/drafts` | Writes drafts by key, `null` removes one: `{drafts, browser?, read?}` → `{kept}`, at most 50 per request. With `browser`, a name for the one that writes, a New chat draft (`chat:<projectId>`) is stored with it and a revision `rev`; without it, with a revision alone, over whatever stands there. `kept` lists the drafts not written because another browser's words stand there, in a revision that `read: {<key>: rev}` doesn't name |
| GET | `/api/me/background-image` | Your background image: `{image, imageId}`, both `null` when there is none |
| PUT | `/api/me/background-image` | Sets the background image (a PNG, JPEG or WebP data URL up to 1 MiB) or removes it with `null`: `{image}` → `{imageId}` |
| GET | `/api/me/archived-sessions/groups` | The groups of [Settings › Storage & backup › Archived chats](/settings#archived-chats): `?q=&source=&projectId=&servers=` → `{groups, total, asOf}` |
| GET | `/api/me/archived-sessions` | One group's archived Sessions: `?projectId=&workspace=&limit=&before=&q=&source=` → `{sessions, hasMore}` |
| POST | `/api/me/archived-sessions/unarchive` | Unarchives Sessions: `{sessionIds}` or `{filter}` → `{done, missing}` |
| POST | `/api/me/archived-sessions/delete` | Deletes Sessions: `{sessionIds}` or `{filter}` → `{done, missing}`; with `until` beside `sessionIds`, Sessions used, archived or unarchived since then, or in use now, stay and are named in `kept`, and ones that could not be deleted in `failed`; a Session's subagents count with it, and a filter with `until` names them the same way. `evenInUse: true` beside `until` stops and deletes ones that run, and keeps only those archived or unarchived since; `stopRunning: true` stops what runs in them, a Task or a background process, and still keeps those used since |
| GET | `/api/me/storage` | The figures of [Settings › Storage & backup](/settings#storage): bytes by category, per Project and agent, and the whole data root for an admin |
| POST | `/api/me/storage/refresh` | Measures again; answers as `GET /api/me/storage` does |
| GET | `/api/me/storage/freeable` | How much each way of making room can give back: → `{temporary: {count, bytes}, oldChats: {olderThanDays, count, bytes}}` |
| GET | `/api/me/storage/cleanup` | What can be removed safely now: `?olderThanDays=` → `{measuredAt, olderThanDays, items}` |
| POST | `/api/me/storage/cleanup` | Removes the chosen items: `{items, olderThanDays}` → `{removed, bytes, skipped}` |
| GET | `/api/me/storage/sessions` | Sessions by size and age: `?projectId=&agentId=&listing=&olderThanDays=&sort=` → `{sessions, total, totalBytes, truncated}` |
| POST | `/api/me/storage/reveal` | Shows a Project's folder, or the data root, in the file manager: `{projectId?}`; answers `204` |

- `GET /api/auth/claim` redeems a first-login link. An invalid or already-used link redirects to `/login?claimFailed=…` instead, where the Web App explains how to get a working one.
- `GET /api/install` needs no authentication. `installId` is an opaque id stored in `<root>/install-id`, minted the first time the root is used. The Web App compares it with the id it stored and, when they differ, clears the browser-side UI state that refers to server entities, so replacing the data root no longer leaves the old Workspace, drafts and pins behind. `null` means the server could not establish an id, and clients must then change nothing.
- `PUT /api/me/password`: a desktop or first-login session may omit `oldPassword`, because its current password is random and was never shown.
- `PUT /api/me/profile` is a patch. An absent field keeps its stored value, `null` clears it, and a body that names neither field is a `400`.
  - `displayName` must be 1–32 characters after trimming, counted as characters (so a CJK name may have 32), with no control characters.
  - `avatar` must be a `data:image/(png|jpeg|webp);base64,…` URL of at most 131072 characters whose payload decodes.
  - Every authenticated session may call it, including the desktop shell's token session. Unlike the password route, a profile has no old credential to check.
- `/api/me/archived-sessions` and its three subroutes serve [Settings › Storage & backup › Archived chats](/settings#archived-chats). They span the archived Sessions of every Project the caller owns or is a member of, on this server only, and an owner or member may act on any Session in such a Project, whoever created it. A Session is archived when the user archived it, or when its `source` is `api`, `schedule`, `cli` or `workbench` and the user has not unarchived it; see [Session Creation and Directory Browsing](#session-creation-and-directory-browsing).
  - The filters are shared. `q` matches the title regardless of case, at most 200 characters; a Session with no title matches by its Trace's first-prompt title. `source` is `user` (archived by hand), `api`, `schedule`, `cli` or `workbench`. `projectId` narrows to one Project; one that does not exist or that the caller cannot open is `404` `project_not_found`.
  - `GET /api/me/archived-sessions/groups` answers `{groups: [{projectId, projectName, workspace, count, latest}], total, asOf}`, one group per Project and Workspace. `workspace` is the Workspace path, or `temp` for the merged temporary Workspaces. `latest` is the group's newest `lastActiveAt`, and the groups come newest first. `total` sums the counts, and `asOf` is the server's time when they were taken. `servers=here` answers this server's groups alone and asks no machine, and `servers=machines` answers the machines' alone; the Web App asks the two apart, so a machine that does not answer never holds this server's groups back.
  - `GET /api/me/archived-sessions` pages one group, newest activity first. `projectId`, `workspace` and `limit` (1–100) are required, and `before=<lastActiveAt>,<sessionId>` continues after the last row held, as on the Session list. A row with no title carries its Trace's first-prompt title.
  - The two batch routes take `{sessionIds: [...]}` (1–500 ids) or `{filter: {q?, source?, projectId?, workspace?, until?, exclude?, limit?}}`, which stands for every archived Session the filter matches, and answer `{done, missing}`. A filter's `until` is a groups response's `asOf`: the batch then acts only on the Sessions archived by that time and not active since, so one archived, opened or run after the count is left alone. `exclude` (1–500 ids) leaves those Sessions out, as the rows unticked after **Select all**. With a filter's `limit` (1–500) a delete stops after deleting that many and answers `more: true` while some are left; the archive page deletes ten at a time this way. Each Session goes through the same path as `PATCH` or `DELETE /api/sessions/:id`, with one event per Session. Unarchive counts in `done` only the Sessions that were archived; delete deletes every Session named, archived or not, and aborts a running one first, but a filter's delete leaves a Session in use alone and does not count it. A Session is in use from the moment a message to it is accepted, also while it is still being loaded. A Session another batch is deleting counts as done once it is gone. `missing` lists the ids that name nothing the caller can open; the filter form never reports any.
- `/api/me/storage` and its subroutes serve [Settings › Storage & backup](/settings#storage) and [`penguin storage`](/cli#penguin-storage). The preinstalled `storage` plugin's server module contributes them, so a server where no Project runs that module answers them `404`. They measure this server's data root only, not a connected machine's.
  - The figures are measured in the background a unit at a time, each Project's folder and the server's own entries, and are held in memory. `GET /api/me/storage` starts measuring a unit that has never been measured and answers at once: `measuring` says more is coming, and `measuredAt` is the oldest measurement shown, `null` until every unit has one. `POST /api/me/storage/refresh` measures every unit again and joins a measurement already under way.
  - `categories` gives the bytes of `traces`, `agentState`, `workspaces`, `scratchpads`, `caches`, `logs`, `plugins` and `other`, and every byte is in exactly one of them. `bytes` and `categories` sum the Projects the caller owns or is a member of, which `projects` lists with their agents. An admin also gets `server`: the whole root's `bytes` and `categories`, the Projects they cannot open as `otherProjects: {count, bytes}`, and each top-level entry that is not a Project in `entries`.
  - `GET /api/me/storage/freeable` measures nothing: `temporary` is everything the cleanup would list by the last measurement, and `oldChats` the listed Sessions last active more than 30 days ago.
  - `GET /api/me/storage/cleanup` measures first, unless the figures are under a minute old, and lists `items`. Each has an opaque `id`, a `kind` (`scratchpad`, `workspace`, `agentCache` or `serverCache`), a `reason` (`orphan` or `idle`), its size, and whether it is `selected` to begin with. A Session's scratchpad is offered when the Session is gone and nothing under the folder changed for a day, or when the Session is not in use and was last active more than `olderThanDays` days ago (1–3650, default 7). A temporary Workspace is offered only when no Session of any Project has it, or a folder inside it, as its Workspace, and nothing under it changed for a day. An agent's `shared_env/<name>/` is offered while none of its Sessions is in use, and the root's `.cache/<name>/` is offered to an admin. So is the copy of the program that is installed on other machines, while no installed machine and no job needs it: its item has `is: "installImage"`.
  - `POST /api/me/storage/cleanup` takes a person's sign-in: the local API token is refused `403` `human_required`, as for the other writes only a person makes. It judges each item again and moves each one that passes aside in the same step, so a Task that starts afterwards never writes into a folder being removed. The contents are removed in the background, and the figures are measured again once they are gone. `skipped` names each item left behind and why: `in_use`, `gone` (which is also the answer for an item the caller may not clean) or `failed`. A member cleans the Projects they can open; an admin can clean anything on the root.
  - `GET /api/me/storage/sessions` lists the Sessions of the caller's Projects that are in a list (a subagent Session goes with its parent), largest first or least recently active first (`sort=size|age`), at most 500. `listing` is `all`, `active` or `archived`, and `olderThanDays` keeps the ones last active before then. A row's `traceBytes` is the size of its Trace files, `scratchpadBytes` its scratchpad as last measured, and `running` marks one in use. `asOf` is when the list was read. Delete them with `POST /api/me/archived-sessions/delete` and `{sessionIds, until}`, `until` being the `asOf` of the list the Sessions were chosen from, not of a later one, so a Session used since stays.
  - `POST /api/me/storage/reveal` works only from the desktop app's own window, like the Workspace files' reveal, and only an admin may show the data root.

## User Administration (admin only)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/admin/users` | Lists users |
| POST | `/api/admin/users` | Creates a user: `{userId, password}` |
| POST | `/api/admin/users/:userId/password` | Resets a password and invalidates all of that user's login sessions |
| DELETE | `/api/admin/users/:userId` | Deletes a user |

Each row of the user list carries the account's nickname when it has one. Avatars are deliberately left out: the list is not paged, and one data URL per account would dwarf the rest of the response.

## Server Settings (admin only)

Server-wide proxy, attachment, company-mode, Chrome extension and Agent API settings, and the settings groups plugins declare.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/admin/settings` | Server-wide settings: `{settings: {proxyForApp, proxyForAgent, proxyUrl, attachmentMaxMb, attachmentTotalMb, companyMode, browserExtensionsEnabled, agentApiEnabled}}` |
| PUT | `/api/admin/settings` | Updates settings; omitted fields keep their current value, and an invalid field rejects the whole PUT. Returns the full updated settings |
| GET | `/api/admin/settings/proxy-probe` | The reachability probe's targets: `{targets: [{provider, url}]}`. Makes no request |
| POST | `/api/admin/settings/proxy-probe/:provider` | Probes one target over the server's outbound path, sending no credential: `{probe: {provider, url, outcome, ms, status?}}` |
| GET | `/api/admin/plugin-config` | Every settings group modules declare, the sandbox's first: `{plugins: [{name, configuration, values, parent?, notices?}]}`. See [Plugin settings](#plugin-settings) |
| PUT | `/api/admin/plugin-config` | Saves one group's values: `{name, values}`. Returns every group, as GET does. Takes a person's sign-in: the local API token gets `403` `human_required` |
| POST | `/api/admin/plugin-config/action` | Runs one of a group's actions: `{name, action}`. Returns what happened, with every group as it stands afterwards. Takes a person's sign-in, as PUT does |

A probe's `outcome` is `reachable` for any HTTP answer, and otherwise `timeout`, `dns`, `refused`, `tls` or `network`. A `:provider` that is not in the target list returns `404` `probe_target_not_found`.

### Proxy settings

The proxy settings are two independent switches that share one optional explicit address. Changes apply to newly opened connections and newly spawned processes right away, with no restart.

`proxyForApp` (the **Application uses the proxy** switch, on by default) governs the server's own outbound traffic: LLM requests, the update check and image fetches.

- On, with `proxyUrl` set: both http and https use that address, which takes precedence over the proxy environment variables. No environment variable needs to be configured.
- On, without an address: the server follows the `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` environment variables, in either spelling.
- Off: always direct.

`proxyForAgent` (the **Agent environment uses the proxy** switch, on by default) governs the environment of agent command subprocesses.

- On, with `proxyUrl` set: `HTTP_PROXY` and `HTTPS_PROXY` (plus their lowercase twins) are injected with that address, together with the merged `NO_PROXY`, overriding inherited values. A `socks5://` address is injected as-is; tools differ in whether they accept SOCKS URLs in these variables.
- On, without an address: the host environment passes through unchanged.
- Off: the proxy variables are removed, and `NO_PROXY` is kept.

`proxyUrl` is the shared explicit address. It defaults to `null`, which means following the environment variables. PUT validates it as follows:

- The value is trimmed, and an empty value or `null` clears the address.
- Accepted values are the proxy URLs undici's dispatcher takes (`http://`, `https://`, and the experimental `socks5://` / `socks://`, with credentials allowed), plus a bare `host[:port]`, which is normalized to `http://host[:port]`. Only the normalized value is stored, and the response echoes it.
- Anything else, whether unparseable or a scheme undici refuses such as `socks4://`, returns `400` with code `invalid_proxy_url`, and the rejected PUT writes nothing.

In every on-state, the effective `NO_PROXY` includes `localhost,127.0.0.1,::1`, so loopback traffic is never proxied.

The server's own traffic to a local destination goes direct in every state: loopback, the private ranges and link-local (`127.0.0.0/8`, `::1`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `fc00::/7`, `fe80::/10`), and `localhost` and `*.local` names — a model endpoint on the local network, for instance. The entries of your own `NO_PROXY` keep working beside them. These are matched as written, without a DNS lookup: a name that resolves to a private address follows `NO_PROXY` like any other name. An injected `NO_PROXY` (agent environment on, with `proxyUrl` set) lists the same ranges as CIDR entries plus `.local`, which curl 7.86 and later, Python and Go read; a tool that does not read CIDR entries skips them. A passed-through environment keeps its own `NO_PROXY`.

Traffic to connected machines never uses a proxy. A machine's API, its events and its terminals travel inside the ssh session this server holds to it, so neither the proxy variables nor `proxyUrl` apply to them.

### Attachment limits

Two whole-MB integers govern file attachments in the composer. Both apply from the next request with no restart, because the validators and the body cap read them on every request.

- `attachmentMaxMb` (default 100) is the per-file cap. A larger file returns `413` `file_too_large`.
- `attachmentTotalMb` (default 120) is the per-message total of decoded bytes. A larger total returns `413` `payload_too_large`.

PUT validates them as follows:

- Each must be an integer from 1 to 200.
- The effective total (the value in this PUT, or the stored one if this PUT does not change it) must not be below the effective per-file cap.
- Anything else returns `400` with code `invalid_attachment_limit`, and the rejected PUT writes nothing.

Three limits cannot be changed: the number of files per message (20), the per-image cap (20MB, `413` `image_too_large`) and the per-audio-clip cap (20MB, `413` `audio_too_large`). An image or clip is sent to the model itself, and providers refuse media far smaller than an attachment may be, so these caps deliberately do not follow the attachment cap upward. Image and audio bytes do count toward the per-message total: they land in the Session scratchpad beside the files. `GET /api/me` reports all of these limits under `uploadLimits`, so a client can check a file against the limits actually in force before sending it.

### Company mode switch

`companyMode` is the server's **Enable company mode** switch, off by default. A change applies without a restart: while the switch is off, every organization route returns `404` `company_mode_off` and the organization scheduler fires nothing.

### Chrome extension switch

`browserExtensionsEnabled` is the server's **Allow Chrome extension connections** switch, on by default. Turning it off closes every connected PenguinHarness Browser extension at once (WebSocket close code `4009`), refuses new connections and pairing codes, and makes the Chrome backend unavailable for every user (`extension_disabled`). Pairings are kept, so turning it back on lets the extensions reconnect. See [Agent Browser](#agent-browser).

### Agent API switch

`agentApiEnabled` is the server's **Allow the Agent API** switch, on by default. Off, every request under `/api/amsp/v1` but a CORS preflight is refused with `403` `agent_api_disabled`. Each agent's API switch, approval mode and keys are kept, and the routes under [Agent API settings](#agent-api-settings) keep working. A change applies from the next request, with no restart. Changing it takes a sign-in: the local API token may change every other setting here, but a body that carries `agentApiEnabled` is refused to it with `403` `human_required`, and none of that body's fields is written. Every member reads the switch as `serverEnabled` in an agent's API settings. See [The admin switch](/agent-api#the-admin-switch).

### Plugin settings

A settings group is a contribution to `PluginConfigProvider.groups`; the sandbox's comes first. Each group in the list carries its schema (`configuration`), its stored values merged onto the defaults with secrets masked, the group whose card it is drawn inside (`parent`), and live status lines (`notices`).

Field types are `string`, `secret`, `boolean`, `number`, `enum` (with `options`) and `list` (one value per line, optional `maxItems`). A `number` may declare `minimum` and `maximum`, and a `string` or `list` a `pattern` (with `patternErrorMessage`, and a `patternErrorCode` for a refusal the Web App says in the reader's language) that every value or line must match. A field marked `advanced: true` is drawn in the card's Advanced fold, collapsed by default; it is stored and validated like any other. A field's `description` is what it means, drawn behind a "?" beside its title; its `hint` is the shape a value must take, shown under it. A `table` field has fixed `rows` and `columns` (`string`, `boolean` or `enum`, each with an optional `description` for its header's "?"), and may declare a `rowChoice` (a single choice of a row, stored in an `enum` field of the group, drawn as its title in brackets after the chosen row's name and picked from the row's "…" menu), a `pin` (a boolean column drawn as a pin toggle, with an `on` and `off` tooltip), a `columnGroup` (a header over adjacent columns) and `extensible` (rows may be added and reordered: stored under `"$added"` and `"$order"` beside the changed cells; only added rows may be deleted, and a row choice naming no row is refused). A row may carry a `description` and an `enum` option a `description`, both for the "?" after the row's name. A configuration may name a boolean field as its `switch`: while it is off, the card draws that field alone.

The sandbox's entry also carries `backend`: `installed` says whether a sandbox backend for this machine's OS is installed, and `recommended` lists the packages this OS defaults to, installed together (`@penguinharness/sandbox-bwrap` and `@penguinharness/sandbox-dsh` on Linux, `@penguinharness/sandbox-seatbelt` on macOS, `@penguinharness/sandbox-wsl` on Windows). Its first notice says what this machine enforces and by what; a notice may carry `details` (and `detailsZh`), shown collapsed under it — here, each installed backend that is not in use, with its reason. Its `enabled` switch decides whether new Sessions start confined, and `defaultPreset` (the presets table's `rowChoice`, drawn as "(Default)" after the row's name) names the row whose mode, network and approval mode they start from. A document saved before the switch existed reads it as on when its old policy confined anything (a mode other than Off, a network that is not open, or masked paths); one saved before the default preset (with its own `mode` or `network`, or masked paths, and no `defaultPreset`) keeps starting new Sessions by its own `mode` and `network` until an administrator picks a default. For such a document `values.defaultPreset` is the first row whose start is exactly that one, and a save pins it; when no row gives it (a network of `none` or `local`, or Off with masked paths), `defaultPreset` is absent, a notice says what is in effect, and a save of other fields writes no `defaultPreset`. Neither is rewritten on read. A table's `rowChoice` may name no row: a save is not refused for that, only for leaving it on a row the table no longer has. The chat defaults' `sandbox.defaultApprovalMode` is the default preset's approval mode while the switch is on. `sandbox.refusesCommands` is `true` when no backend can enforce the policy of a new Session, so each of its commands is refused. `sandbox.closedTemp` is `true` when a new Session can't write temporary folders, and `sandbox.closedTempSupported` says whether a backend can enforce that.

On PUT, fields the request omits keep their value, `null` or `""` clears one, and a secret sent back as its mask keeps the stored value. A refused field returns `400` `plugin_config_invalid` with its name in `details.field`; a value outside a `pattern` also stands in `details.value`, and answers with the field's `patternErrorCode` where it declares one (`invalid_http_url` for a plugin index address); a name no group answers to returns `404` `plugin_config_unknown`. The declaring module picks the change up itself, through its watch or at its next read, with no restart.

## Backup (admin only)

[Settings › Storage & backup](/settings#backup) and [`penguin backup`](/cli#penguin-backup). The preinstalled `backup` plugin's server module contributes them, so a server where no Project runs that module answers them `404`. Every route takes an admin, and a person's sign-in: the local API token is refused with `403` `human_required`, the downloads included.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/admin/backup/:parts` | A backup of the parts named, streamed as a `.tar.gz` download: one or more of `projects`, `plugins`, `agent-state` and `traces`, separated by commas, or `all` for the four |
| POST | `/api/admin/backup/restore/plan` | What each item a backup holds would do here: `{projects?, plugins?, agents?, traces?}` → the same keys, each item with its `action` (`add`, `replace` or `skip`) and, when skipped, its `reason` |
| POST | `/api/admin/backup/restore/projects` | Writes one Project's config: `{project, config}` → `{result, reason?, todo}` |
| POST | `/api/admin/backup/restore/agent-state` | Adds one Agent from its package, or replaces its State: `{agent, dataBase64, replace}` → `{result, reason?, todo}` |
| POST | `/api/admin/backup/restore/traces` | Lands one Agent's conversations, archived: `{projectId, agentId, sessions}` → `{imported, skipped}` |

- A backup file is a gzipped tar: `backup.json` first (the format, the parts, the version and system that made it), the parts in restore order, and `summary.json` last, whose absence marks a file cut short. It holds no secret: a Project's config has every API key taken out and its `[plugins]` table left out, an Agent's package leaves its vault values out, and nothing of accounts, sign-ins, messaging bots, Workspace folders or usage is included. An Agent whose package exceeds the Agent package's caps, or cannot be read, is left out and named in the summary.
- A restore is replayed by the client: it reads the file, asks for the plan, then sends one item per request in the file's order — a missing Project is created first through `POST /api/projects`, and a plugin is installed through `POST /api/projects/:projectId/plugins/installed` into the Project that used it. The server keeps no upload and no restore state.
- `restore/projects` reads the config as the host reads the file and refuses one it cannot read with `400` `invalid_config`, writing nothing. Replacing keeps the API keys entered here for the providers and models the backup also has, and this server's own `[plugins]` table; a default Workspace folder that is not on this computer is dropped. `todo` names the key places still without a key and the dropped Workspace.
- `restore/agent-state` adds an Agent whose id is free and skips one that is here (`present`) unless `replace`; replacing keeps the Agent's conversations, vault and Workspace and saves a snapshot of its State first, and the system Agent is never replaced. The Agent's scheduled tasks arrive switched off. `todo` names its vault keys and the tasks switched off.
- `restore/traces` imports Sessions this install does not have, archived, and skips those it has; their Agent must be here (`404` `agent_not_found`).

## Machines (admin only)

Installs this server's build on other hosts over ssh and manages the connections to them.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/projects/:projectId/machines` | This machine and the host aliases in the server's own `~/.ssh/config`, with this Project's installs, the last statuses and every machine's job: `{machines: [{id, alias, machineId, installed, elsewhere?, member?, local, connection, socket, keepConnected?, reconnect?, api, configSync?, status}], imageVersion, job, jobs}` |
| GET | `/api/projects/:projectId/machines/ssh-hosts` | Every host in the ssh config (included files too) with the `user`, `hostName` and `port` its own block names, literally: `{hosts: [{alias, hostName?, user?, port?}]}` |
| POST | `/api/projects/:projectId/machines/add` | Puts `{machines: [id…]}` on this Project's list without installing anything; answers the list and `refused` by id |
| GET | `/api/projects/:projectId/machines/events` | One SSE stream for this Project's connected machines: every machine's own events, each tagged with the machine it came from, on the hub's one subscription per machine — see **One event stream per machine within the socket hub** |
| POST | `/api/projects/:projectId/machines/probe` | Asks this Project's installed machines what they are doing (one ssh round trip each, five at a time) and returns the list with fresh statuses |
| POST | `/api/projects/:projectId/machines/use` | Brings `{machines: [id…]}` into use as one batch — install or update where needed, start, connect, hand over the Project config — and puts them on this Project's list; `202` with the list and `refused` by id |
| POST | `/api/projects/:projectId/machines/stop-using` | Deletes `{machines: [id…]}` from this Project: drops each connection and stops keeping it connected; the program and its data stay on the machine, its host in the ssh config |
| POST | `/api/projects/:projectId/machines/:machineId/install` | Starts installing this build on that host and assigns the host to this Project; `202` with the same body while the job runs |
| POST | `/api/projects/:projectId/machines/:machineId/connect` | Starts that machine's server and holds the one connection to it, keeping it connected from then on; `202` with the same body while the connect job runs |
| POST | `/api/projects/:projectId/machines/:machineId/reconnect` | Retries bringing back a machine this server keeps connected: skips the rest of the wait before its next attempt (the count stays), or starts a new round of attempts after the automatic ones stopped (five failures in a row, an ssh failure no retry fixes, or a stop); nothing while an attempt runs or the machine is connected. `200` with the list, or `409` (`job_running`, `password_refused`, `not_kept_connected`) |
| POST | `/api/projects/:projectId/machines/:machineId/stop-reconnecting` | Stops bringing that machine back (`reconnect.gaveUp: "cancelled"`) until a retry; an attempt already under way runs out, and nothing follows it. Nothing to stop is not an error. `200` with the list |
| POST | `/api/projects/:projectId/machines/:machineId/disconnect` | Drops the connection, stops keeping it connected, and leaves the remote server running |
| POST | `/api/projects/:projectId/machines/:machineId/restart` | Stops that machine's server and starts it again on the same port; `202`, or `409` while a job runs on it |
| POST | `/api/projects/:projectId/machines/:machineId/stop` | Stops that machine's server and stops keeping it connected; the install stays. `202`, or `409` |
| POST | `/api/projects/:projectId/machines/:machineId/uninstall` | Stops that machine's server and removes the program, its data directory too with `{removeData: true}`; the machine stays on the list as not installed. `202`, or `409` |
| POST | `/api/projects/:projectId/machines/:machineId/sync` | Hands that connected machine the config of every Project using it now; `202`, or `409` (`not_connected`, `job_running`, …) |
| GET | `/api/projects/:projectId/machines/:machineId/dirs?path=` | The subdirectories of `path` on that machine, read over the held connection; the Workspace picker browses these |
| POST | `/api/projects/:projectId/machines/:machineId/release` | Removes that machine from this Project; the install on it stays |
| POST | `/api/projects/:projectId/machines/:machineId/diagnose` | Checks what would stop an install or a connect, writing nothing on the machine: `{machineId, checkedAt, checks: [{id, state, …}]}`; `409` while a job works on it |

These routes are admin only on a personal server as much as on a multi-user one: an install runs ssh with the server account's keys and writes a program directory on another machine, which is an owner's capability rather than a visitor's. The server writes to its ssh config only when someone adds or configures a host from the page, and never resolves it. The list is the config's text, read once however many hosts it declares, and each alias goes to ssh exactly as written, so ssh applies its own config every time.

- `POST …/install` accepts the body `{replaceProgram: true}` to answer a job that came back asking for it: the server installs the program even though its version already matches, and restarts it.
- A host can sign in with a password instead of a key. `POST …/ssh-hosts` and `PUT …/ssh-hosts/:alias` take `password`: a string stores it, and on a `PUT` `null` deletes it and leaving it out keeps it. A `PUT` on a block written by hand may set the password alone, sending the block's own fields unchanged. `GET …/ssh-hosts/:alias` and the list answer `passwordSaved: true` while one is stored, and never the password. It is kept in a 0600 file under `<root>/machines/ssh-passwords/`, never in the ssh config, the database or a log, and reaches ssh only through `SSH_ASKPASS`, in the environment of that one ssh process; such a machine is offered no key and asked once per method. A password ssh refuses is not tried again until a password is saved for the machine again or removed: a job fails at once with `sshReason: "password-rejected"` (`"password-not-offered"` when the host takes no password), and a machine kept connected stops retrying with `reconnect.waitsForPassword`. Deleting the machine from the last Project using it deletes its password. `400` `ssh_password_invalid` for an empty or multi-line password; `409` `ssh_password_unsupported` when this computer's OpenSSH cannot be handed one (on Windows, before 8.4), with what `ssh -V` said in `details.ssh`.
- `POST …/connect` holds an `ssh -T -D` session that never times out when idle. A Windows machine returns `409` `connect_unsupported`, because there is no shell to hold a session on.
- A machine once connected is **kept connected** (`keepConnected`) until it is stopped (`POST …/stop`), deleted (`POST …/stop-using`) or disconnected: when its ssh session drops, its server stops or restarts, or this server itself restarts, the server brings it back on its own — probing it, starting its server if it is not running, holding the connection again and handing over the Project config. A failed attempt waits twice as long as the one before, from 5 seconds up to 5 minutes, and after eight failures in a row (about fifteen minutes) the automatic attempts stop; an ssh failure no retry fixes — a host key unknown or changed, an unusable key file, a refused key, a broken ssh config — stops them at the first. `POST …/reconnect` retries: at once, and after a stop from the first attempt again. While it lasts the machine carries `reconnect`, and after three failures in a row the connection check below runs on its own and its answer is kept there. Nothing is retried while a job works on the machine; a restart of this server begins every streak again.
- What a machine is handed is the config of every Project using it: the models with their groups' connections, the default and vision model, the tool-model bindings (the machine's follow this server's) and the Project's name, the sandbox command policy (`PUT …/command-policy` over there), the new-chat defaults (`PUT …/chat-defaults`; the workspace, a directory on this server, stays the machine's own, and a default Agent the machine lacks leaves its own in place), and the plugin list. A part the machine refuses for one Project is logged and the rest still go. A model entry the machine refuses by name (`model_not_addable`, `model_not_routable`, see `PUT /models`) is left out and the rest of the table is written; a default or vision model pointing at it is not sent. A value this server takes from its environment variables (a key or a base URL a model entry does not hold) is not in the config and never travels. The config goes over at every connect, at `POST …/sync`, and on its own, to the connected machines on this server's image, after every write to a Project's config here: the models, the default model, the tool-model bindings, the command policy, the new-chat defaults, a rename, and the plugin list.
- Before the Project config is handed to a machine — by a connect, a use, or a machine brought back on its own — the server asks the machine's server what it runs (`GET /api/version`). A server that is not running the build installed there, such as a release's own server started on that data root, is restarted onto that build. A server on a build other than this server's image is given the image through its update channel first. When neither works, the job stops at `sync` with what the machine runs and that it must be updated, and nothing is handed over. A server that answers it is still starting (`503` with `retry-after`, see [Server Boot and Subsystems](/server-boot)) is asked again after the wait it asks for, for up to a minute. A machine whose server cannot be asked is connected without the hand-over, and the log says why, with the reason that server gave after its status. A config edit reaches only the connected machines that run this server's image.
- `POST …/sync` is a job with the steps `check` and `sync`. Its check asks the machine what it runs, as a connect does, but changes nothing: a machine on another build fails at `check` with the same sentence, and is brought in line by an update. A machine that is not connected returns `409` `not_connected`.
- `POST …/disconnect` leaves the remote server running because it belongs to that machine, and other people may be using it.
- `POST …/stop` and `POST …/uninstall` are jobs: `stop` takes the steps `check` and `stop`, `uninstall` `check`, `stop` and `remove`. Both refuse to change anything when the machine cannot be reached (the job fails at `check`, with `sshReason` when ssh refused). `uninstall` removes what the installer put in the program directory — `bin`, `lib`, `web`, `node`, and the release's `~/.local/bin/penguin` while it still points there — and with `removeData` the data directory, and the machine's id with it; this server forgets the install, and the machine stays on the Project's list. A Windows machine returns `409` `connect_unsupported` for both.
- `POST …/restart` exists as its own action because a machine's files can be updated while it runs, and only a restart makes the process match them. A restart is done when the restarted server's App answers, not when its port does.
- `POST …/diagnose` (the server also runs it on its own: after a job fails at a step it can explain, and after a machine kept connected fails to come back three times in a row) runs six checks in order, each `pass`, `warn`, `fail` or `skip`: `ssh` (a sign-in the way every job signs in, with the reason and ssh's own words when it fails), `platform` (`fail` with a `reason`: `unsupported`, `glibc` — older than the `need` the release's Node runs on — or `musl`; `warn` with `terminalsNeed` when the machine's `glibc` runs the release but not its terminals), `tools` (what the release installer runs; a missing `curl` alone is a `warn`), `download` (whether the machine reaches release `version` on GitHub or the mirror; `warn` when it reaches neither, since an install then sends the package over ssh), `disk` (free MB in the home against what an install needs) and `port` (`free`, `penguin`, or `other`).
- A machine that cannot download its release itself gets the package from this server: fetched once, checked against its published checksum, kept under `<root>/machines/releases/v<version>/`, and sent over the ssh session.
- `GET …/dirs` addresses the machine by its own id, like the API proxy below. It returns `404` when the machine is not connected, because a read never opens ssh by itself, and `403 dir_permission_denied` for a directory that machine refuses to list. Its entries are folders only, without `kind` or `mtime`.

### Machine fields

- `elsewhere`: the host was installed by another Project, so it can be adopted instead of installed.
- `keepConnected`: `true` while this server keeps the machine connected (see above); absent for a machine only added, stopped, deleted or disconnected.
- `configSync`: what the last config sync to the machine came to, kept in memory and absent until the first one since this server started: `{at, ok, detail?, envOnly, skipped}`. `detail` holds the parts that did not go through, one per line. `envOnly` lists `{projectId, provider, modelId, variable}` for each value a model entry takes from this server's environment, which the sync cannot carry; `skipped` lists `{projectId, provider, modelId, code, reason, builtInHere?}` for each model entry the machine refused; `builtInHere: true` marks one of this server's built-in models that the machine refused as `model_not_addable`, which means the machine's build does not include it yet and updating the machine carries it. Both hold this Project's rows only.
- `reconnect`: present while the server brings a machine it keeps connected back: `{since, attempts, maxAttempts, nextAt, gaveUp?, lastError, sshReason?, diagnosis, waitsForPassword?}` — when the streak began, the attempts that failed and how many failures stop it, when the next one runs (`null` while one runs, and once it stopped), why it stopped (`attempts` or `ssh`, until a retry), the last failure in the far side's words, why ssh refused when it did, the connection check run after three failures (`null` until then), and `waitsForPassword: true` once the stored password was refused, after which nothing is tried until it changes.
- `passwordSaved`: `true` when this server signs in to the machine with a password it stores (see above).
- `member`: `true` when the machine is on this Project's list, its Machines page showing a card for it. `POST …/add` puts it there without installing; `POST …/use` puts it there as soon as it is asked for, so a first install that fails stays on the list with its job until it is deleted (stop-using).
- `checkoutImage`: present only when this server runs from a source checkout (`pnpm dev`, `pnpm desktop`). Such a server builds its install image from the checkout at every install or use, with the hot push's own packer (`scripts/deploy.mjs --out`), and keeps it under `<root>/machines/checkout-image/`, never in its own `hmr/`. The field is `{state}`: `unbuilt`, `building`, `built`, or `failed` with the build's last lines in `detail`. A failed build ends its job at the step `build the install image`.
- `imageVersion`: the version an install would leave on a machine: the base release, plus `+hmr.<platform sha>` for the build that goes with it. A tarball or packaged install answers with its own release plus its pushed state, or, when nothing was pushed to it, plus the install image its release ships (`dist/install-image.gz`). That image is unpacked under `<root>/machines/release-image/` when the first machine needs it: a server that has installed on no machine answers with its release alone, and one that has answers `null` for the moment after an upgrade before the new image is unpacked. A source checkout answers with the checkout's release plus the image it last built, and `null` before its first build. Otherwise `null` means this server carries no image and builds none, and every install fails with `409` `no_install_image`.
- `installed`: the last install this server carried out on that machine, as `{version, at}`, or `null` if there was none. It is stored under the data root, so it survives a restart, a hot push and installs on other machines. It records what was done rather than checking the far side, so a machine wiped by hand still shows as installed until the next install corrects it. A failed install records nothing.
- `machineId`: the machine's own id, 16 base64url characters minted by the server running there (in its `machine` table). It stays the same across renames, alias changes and reinstalls, and stored references should point at it. It is `null` until a server has started on that machine, since nothing has minted it yet. The server learns it on the same round trip as `status` and stores it beside the install record. Two aliases for one host report the same `machineId`.
- `local`: marks the machine this server runs on. It is always listed, always installed and always running, since it is the one answering, and it is never an install target: `POST …/install` on it returns `409` `self_install`.
- `socket`: the API socket this server holds to that machine, as `{state, since, detail?}` — `connected` once the handshake completed, `dialling` while a dial is outstanding, `refused` when the machine answered the handshake with a status, `unanswered` when its server answers HTTP and never answered the handshake, `failed` when the dial itself failed — with `since` the instant that state was entered and `detail` the transport's own words where there are any. It is `null` for the local entry, and until a stream has asked for a socket at all. It is a fact about one process on this side, exactly like `connection`, and the Machines page reads it so a stuck stream does not have to be found in the browser console. `unanswered` is a server process older than the socket: an update handed to a running server swaps its platform, never the process that takes the upgrade, so the machine reports the current build and still has no socket: it is not running this server's version, which a remote machine must. The Machines page reads it as needing a restart; it holds through further dials and clears once a handshake completes.
- `status`: `{state, checkedAt, port?, detail?}`, where `state` is `running`, `stopped` or `unreachable`; `null` when the machine has never been probed. There is no separate ssh status. Because ssh is the transport, a machine ssh cannot reach is `unreachable`, and `detail` carries OpenSSH's own message. `GET` never probes and reports the last answer, because a probe costs one ssh round trip per machine while the list itself is only the config's text. Only `POST …/machines/probe` spends those round trips, and only on machines that have an install.

### Connected machine API

A connected machine's API is reachable at `/server/<machineId>/api/…` on this server's origin. Requests travel through the single ssh session this server holds to that machine, as a channel inside the session through its SOCKS port, never as a second connection.

The URL uses the machine's own id rather than the ssh alias it was reached through. An alias lives in one config file, so keying on it would change a machine's URLs as soon as someone renamed a host. The id is base64url, so it needs no percent-encoding in a path.

This proxy is admin only and uses one identity: the request runs on the far side as that machine's admin, with a session this server mints through its own ssh access (`penguin auth token` on the machine). The browser's cookies never go across, and the machine's cookies never come back. Only `/api` is forwarded; the frontend stays local.

The link to a machine can be slow, so what crosses it is kept small. This server asks the machine for `br, gzip` in its own name on every forwarded request, and decodes the answer before relaying it; the caller's `Accept-Encoding`, `If-None-Match` and `If-Modified-Since` are not passed on, and the caller's own answer follows this server's rule for JSON answers (see [Overview](#overview)). It also keeps, in memory, the last `GET` answer of `200` with a JSON body and an `ETag` (not one marked `no-store`) of each read: per machine, per user who asked and per path with its query. A Session's history reads are not among them — its history stream, an elided value, a record's image, a Trace file's events and analysis — even when this server's copy cannot answer one and the machine is asked: the copy is where their bytes are kept. The next forward of the same read carries that `ETag` in `If-None-Match`, and a `304` from the machine is answered with the kept body, byte for byte — a `200` to the caller. A new answer replaces the kept one. Every read still asks the machine: an unreachable machine fails the read as before. An answer over 2 MiB is not kept, the least recently used go once the kept answers pass 16 MiB, a machine's answers go when it is taken out of a Project or uninstalled, and a restart or a hot push starts empty. A machine whose server sends no encoding and no `ETag` is relayed as it answers.

**A machine's Session is also reachable by its id alone.** An admin's `/api/sessions/:sessionId/…` request for a Session that this server's own index does not hold goes to the machine that holds it, through the same forward, identity and header rules as `/server/<machineId>/api/sessions/:sessionId/…`; streams ride the socket in the same way. This server finds the machine in an in-memory index, which it fills from the machines' `session_created` and `session_deleted` events and, for an id it has not seen, by asking every connected machine of the caller's Projects (`GET /api/sessions/:sessionId`) at the same time: the first machine that answers `200` holds the Session. An id that every machine denies is remembered as unknown for 10 seconds. A Session in this server's own index is always answered here, and a caller who is not an admin gets the usual `404` `session_not_found`. Besides the machine's own answers, there are five outcomes:

- `404` `session_not_found` — every connected machine that could hold the id answered that it does not.
- `403` `session_forbidden` — a machine holds the id and will not show it to this server; `details` carries its `machineId` and `alias`. It is never read as a deletion, and the id is not remembered as unknown.
- `503` `machine_no_answer` — no machine answered that it holds the id, and some that could did not answer within 5 seconds, or gave no usable answer; `details` carries the first one's `machineId` and `alias`, and, when there are several, `machineIds` and `aliases` (comma-separated). The id is not remembered as unknown, so asking again asks those machines again.
- `503` `not_connected` — the machine holding the Session is not connected; `details` carries its `machineId` and `alias`.
- `502` `machine_refused` — the machine refused this server's session (`401` or `403` over there); `details` names the machine as above. A refusal from a machine is never passed on as a `401`, because a client reads a `401` from this server as its own sign-out.

Before a bot is turned on, this server also asks each connected machine of the Project which bot accounts it has enabled (`GET /api/messaging/accounts`); see [Bot accounts across servers](#bot-accounts-across-servers).

A connected machine's own user-level events reach a page through the Project's machines aggregate (`GET /api/projects/:projectId/machines/events`, **One event stream per machine within the socket hub**) rather than through the proxy: the hub holds ONE subscription to each machine's `/api/events` over its socket and tags every server event with the machine it came from, to admins. A page therefore holds one event stream however many machines are connected — a browser allows six HTTP/1.1 connections to one origin, and a stream per machine used them all up with five. A subscription that ends is resumed from the last event id, and a replay the buffer could not honour is answered with `resync_required`, which refetches the page's lists. A machine running a build without the socket hub answers the aggregate's dial with a refusal, so its events do not reach the page live; its rows are still read over HTTP, and updating that machine restores them.

**Streams ride the socket, and only it.** A request whose `accept` asks for `text/event-stream` is relayed over the socket this server holds to that machine; a stream forwarded over HTTP would be a never-ending response — one channel inside the ssh session — held per stream per machine, which is the pile of held connections the socket exists to remove. So when no socket can carry a stream, the proxy answers the request itself, in the error shape above, and the browser re-issues that stream on its own backoff (1 s doubling to 30 s, reset once the stream opens) rather than asking for an HTTP twin:

- `502` `machine_socket_refused` — the machine answered the socket handshake with a status. That is a program predating the socket, or one that turned this server away; the refusal is remembered for a minute, so the streams of that minute are answered at once instead of dialling again, and an older program needs API socket support to use these socket proxy streams.
- `502` `machine_socket_unavailable` — the dial to the machine failed. A dial that has neither opened nor failed within 10 s is torn down rather than awaited, so one stuck handshake can never hold every later stream of that machine behind it. This answer is not remembered: the next stream dials again. When the dial timed out while the machine's server answers HTTP on the same port, the message is written for whoever uses the page, with no machine id in front of it: the machine is on a different version, so click Restart server on the Machines page, and reinstall it if that does not help.
- `504` `machine_stream_not_opened` — the socket is up, but the machine has not opened the stream within 8 s. That is a socket left bound to an App a hot push disposed: the heartbeat keeps it looking alive while nothing is answered. It is torn down here, which ends every stream on it so the browser re-issues each, and the next stream dials the machine's current program.

The socket belongs to the ssh session it was dialled through, not to the machine id alone: when the transport reopens the session — a drop, a reconnect — the socket dialled over the old one is closed and the next stream dials anew, so none outlives the connection it was made on. A machine's own non-streaming answer (a `403`, a `404`) is passed through as it is; only these three codes are the proxy's own.

### One event stream per machine within the socket hub

The Web App is an aggregate reader: it consumes remote machine events from the Project aggregate, which the socket hub serves, so a watched machine's one subscription covers the Web App and every explicit reader alike. This is now a single-upstream guarantee — the HTTP user-event relay that could hold a second upstream subscription is gone, along with the server-side subscription it opened to every machine without asking.

Watching N machines used to cost a tab N streams: it called `/server/<machineId>/api/events` once per machine, so a hub with T tabs held T × N upstream subscriptions, and one machine going quiet multiplied its re-issue storm by the number of tabs. The hub now holds ONE subscription to a machine's `/api/events`, over the same socket it holds to that machine, and serves its aggregate and proxy readers from it. Every reader of a machine's events is served from this one subscription:

- `GET /api/projects/:projectId/machines/events` is the aggregate (admin only, on a Project this caller is a member of, like the routes above): one stream per tab whatever the machine count, carrying every connected machine's events, each tagged with the machine it came from. Its frames are `event: machine_event` with `data: {"machineId": "…", "event": {…ServerEvent}}`, and `event: heartbeat` on the SSE cadence — a tab tells a live aggregate from a stalled one by its frames, exactly as it does on `/api/events`.
- `/server/<machineId>/api/events` keeps answering one machine's stream, out of that same subscription and in the machine's own words: the same events, the same ids, the same replay by `last-event-id` at the boundary the buffer still holds.

A subscription carries its own replay buffer per machine — the most recent 10,000 events or 8MB, whichever comes first, like a channel's. That buffer is what answers a `last-event-id` a reader brings back: an id still in it is replayed from, an id the buffer never held (or has already evicted) is answered with `resync_required` first, and a fresh reader without one is answered with `hello`, as on `/api/events`. The buffer is bounded per MACHINE, never per reader: a reader that stops consuming has its own stream ended rather than buffered without limit, and re-issues it with its last event id.

**A stream that goes silent is detected.** A machine's `/api/events` writes a `heartbeat` server event every 20 seconds, the same cadence as the socket's own ping — on the stream, where the socket's ping cannot be seen. That is what makes the second case of the board's console report visible: a machine whose App an earlier hot push disposed keeps the socket heartbeat while nothing arrives on the stream. The hub ends such an upstream subscription after two missed beats and re-subscribes it with the last event id the machine gave it; the browser ends its own stream on the same rule and re-issues it with its `last-event-id`. Two beats is the cheapest honest reading of "still there": a machine with nothing to say still beats.

**A failed dial does not end a tab's watch.** A tab never re-issues for one machine — its aggregate stays open on the hub's own beat whatever the machines behind it do — so the hub keeps dialling each machine a tab's aggregate watches while that tab is attached. When a dial fails (no socket handshake in 10 seconds, no ssh session held to the machine, a stream the machine never opens), the hub dials again on the browser's backoff: 1 second, doubling to at most 30. Before each new attempt it re-reads the machine's connection, because the ssh session the failed dial rode may have been replaced. On the Machines page the machine's `socket` moves between `dialling` and `failed` while this goes on, and reads `connected` once a dial succeeds. The stream then resumes from the machine's last event id, as after a silence, so a tab hears what it missed if the machine's own buffer still holds it, or `resync_required` if it does not. The same failure repeated is logged and filed in the error table once per run, not once per dial. A reader of `/server/<machineId>/api/events` is still answered the failure at once and re-issues on its own backoff, and the hub stops dialling once no tab watches the machine.

**A machine connected later joins an open tab's stream.** The set of machines a tab's aggregate carries is not fixed when the stream opens. On each of its heartbeats the aggregate reads again which of the Project's machines this server holds a connection to, and attaches any it does not carry yet: a machine brought into use from that tab, one re-held after a restart or a hot push, or one whose ssh session was being reopened when the tab opened. Such a machine joins within one heartbeat (20 seconds) of its connection being readable, on the stream the tab already holds, and from then on it is watched like the others above. A machine already attached is not read again on each beat.

### Jobs

An install is a job, not a single request. It probes the far side, may download and verify a Node runtime, and copies an image over the ssh session, which can take minutes. `POST` starts the job and returns at once. Every change to a job — queued, started, a new step, a log line, done — is told on the user event stream as `machines_changed` (see [Streaming (SSE)](#streaming-sse)), and the client reads `GET` again for `jobs[].log`, which carries the far side's own output (ssh's diagnostics and the remote installer's output).

A use, a connect (`POST …/connect`), a restart, a stop, an uninstall and a config sync are jobs of the same shape, told apart by `job.kind` (`install`, `use`, `connect`, `restart`, `stop`, `uninstall` or `sync`). `job.steps` lists the steps the job goes through, in order — for a use `check`, `install`, `handover`, `restart`, `connect`, `sync`, led by `build` on a source checkout — and `job.phase` is the one it is on, which only moves forward; a step the job does not need is passed over. `job.result` is `null` while the job runs, and then one of:

- `{ok: true, installed: "installed" | "already-installed", version}` for an install
- `{ok: true, connected: true}` for a use, a connect or a restart
- `{ok: true, stopped: true}` for a stop
- `{ok: true, uninstalled: true, dataRemoved}` for an uninstall
- `{ok: true, synced: true}` for a config sync that went through whole
- `{ok: false, step, message, canReplaceProgram?, sshReason?}` for a failure

A use, install or connect that failed at a step the connection check can explain gets `job.diagnosis`: `{state: "running"}`, then `{state: "done", machineId, checkedAt, checks}`.

`canReplaceProgram` marks a failure whose next step is to install the program anyway, with `POST …/install` and `{replaceProgram: true}`. The server offers this step instead of taking it, because it restarts a server other people may be using. `sshReason` is set when ssh itself refused (the same reasons as the connection check's `ssh` check); such a job fails at `step: "check"` when the refusal comes before anything else, and never offers `canReplaceProgram`.

One job runs per machine at a time, a few machines side by side. Jobs live in memory and do not survive a hot push or a restart. To recover, run the job again: every step is idempotent.

### Refusals

These refusals are decided before any ssh command runs, and each has its own code:

- `409` `install_running`, `connect_running`, `job_running`: a job is already queued or running on that machine
- `404` `unknown_machine`
- `409` `not_installed`: nothing this server installed is on that machine (connect, restart, stop, uninstall)
- `409` `no_install_image`
- `409` `self_install`: this server will not push its build over the program directory it runs from. Besides the `local` row, this also covers an alias that points back to this host (such as `Host localhost` or a second name for this host) once a probe has heard this server's own id from it.

## Version and Self-Update

Report the running build, check GitHub for a newer release, and run the self-update.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/version` | The running build's identity and this root's pushed harness |
| GET | `/api/version/update-check` | Compares the newest GitHub release with the running version |
| GET | `/api/version/update` | Admin only. The self-update job's status |
| POST | `/api/version/update` | Admin only. Starts the self-update job |
| POST | `/api/version/restart` | Admin only. Restarts the process through its supervisor |

### GET /api/version

Returns the identity of the running build plus this root's pushed harness: `{version, describe, channel, buildDate, commit, branch, dirty, runtime, harness}`. It is the same record `penguin version --json` prints.

- `describe` is the one-line identity: `v0.2.3` for a release, `v0.2.3-14-g9e8f7d6-dirty` for a build from a checkout.
- `channel` is `release` or `source`.
- `buildDate` (UTC yyyy-mm-dd) and `commit` are stamped at build time, so reading them needs no network. They are null in a source build and in a release that predates the stamping.
- `branch` and `dirty` carry a source build's git position and are null for a release.
- `harness` describes the data root's HMR store as `{source, pushedAt, bundles}`, where `source` is the pushing checkout's `{repo, revision}`. It is null when nothing was ever pushed to that root.

### GET /api/version/update-check

Compares the newest GitHub release with the running version: `{currentVersion, latestVersion, updateAvailable, releaseUrl, publishedAt, checkedAt, disabled?, error?}`. `?force=1`, which the manual **Check for updates** action sends, bypasses the TTL cache, and the result is cached as usual.

The lookup fails softly:

- A failed lookup still returns 200, with `error` set (`network`, `rate_limited` or `bad_response`) and `latestVersion: null`.
- Results are cached in memory: for 1 h after a success and 10 min after a failure.
- `PENGUIN_UPDATE_CHECK=off` disables the lookup entirely: the response carries `disabled: true`, and no network call is made.

That switch turns off this check and nothing else. Model requests, an enabled remote-control connection, owner-initiated provider key authorization and the proxy test go out whatever it is set to.

### GET /api/version/update

Admin only. Returns the self-update job's status: `{state: idle | running | done, targetVersion, phase?, percent?, output, result?, startedAt?, finishedAt?}`. The Web App polls it while a run is in progress.

- While the job runs, `phase` is `resolving`, `downloading` or `installing`, and `percent` is read from the installer's progress bar.
- When the job is done, `result` is `{status, reason?, output, needsRestart}`.

The `status` in `result` is one of:

- `updated`: restart the service to run the new version.
- `failed`.
- `unsupported`: either the server was not started with `penguin server` or `penguin web` (`reason: "not_launched_via_cli"`), or the CLI refused to update (a source checkout, an unrecognized install layout, or Windows).

`output` carries the last part of the CLI's own output.

### POST /api/version/update

Admin only. Starts the self-update job, which runs `penguin update --yes` on the server host in the background. If a job is already running, the request joins it. The response is the status, exactly as `GET /api/version/update` returns it. A finished job can be started again as a retry.

### POST /api/version/restart

Admin only. Asks the process to exit with the supervisor's restart code after a graceful shutdown, so `penguin server` or `penguin web` relaunches it on the installed release. Returns `{restarting: true}`, or `{restarting: false, reason: "no_supervisor"}` when no supervisor runs the process.

## Projects and Members

Projects, their members, and the Project-wide settings stored in `.project_config.toml`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/projects` | The Projects visible to the current user |
| POST | `/api/projects` | Creates a Project: `{projectId, name?}` → 201 `{project}` |
| PATCH | `/api/projects/:projectId` | Renames a Project: `{name}` → `{project}` |
| DELETE | `/api/projects/:projectId` | Deletes a Project |
| GET | `/api/projects/:projectId/members` | Lists members |
| POST | `/api/projects/:projectId/members` | Adds a member: `{userId}` |
| DELETE | `/api/projects/:projectId/members/:userId` | Removes a member |
| GET / PUT | `/api/projects/:projectId/chat-defaults` | Reads / replaces the defaults a new chat starts with |
| GET / PUT | `/api/projects/:projectId/command-policy` | Reads / replaces the sandbox command policy |
| POST | `/api/projects/:projectId/suggest-id` | Proposes a semantic id for the display name of an object being created |

- A Project whose `.project_config.toml` is not valid TOML is listed without a `name`, with `configFault: {file, line, column, reason}`: where the file stops being TOML and why. Until it is mended, every request that needs one of its settings returns `500` `project_config_unreadable` with the same fields in `details`. Neither quotes the file, which holds the API keys.
- `PATCH /api/projects/:projectId` is owner only and changes only the display name (1–100 characters). The Project id names its directory and never changes.
- `DELETE /api/projects/:projectId` is owner only. `default_project` is shared with the CLI and cannot be deleted: `409` `cannot_delete_default_project`.
- Member writes are owner only.
- `chat-defaults` is the `[default_chat]` block: `{agentId?, workspace?, approvalMode?, thinkingLevel?}`. Any member can read it, and only the owner can replace it. A PUT replaces the whole block: an omitted key clears that default, and an empty body removes the block. `agentId` must name an existing agent of the Project (otherwise `400` `unknown_agent`). `workspace` is a prefill and is not checked until a Session is created; an empty value means a temporary Workspace. When the file's approval mode cannot be read, `approvalMode` is `always-ask` and `approvalModeUnread` carries the setting as written; a PUT ignores that field. `unknownKeys` lists the block's keys this version does not know, which have no effect; a PUT drops them. `thinkingLevel` is the fallback for agents whose config sets none, and `none` is not accepted. The default model is not part of this block; it stays with the model routes.
- `command-policy` is the `[command_policy]` block: `{enabled?, rules: [{name, pattern, description?, enabled?, action?}]}`, where `action` is `"deny"` (the default) or `"ask"`. The policy is on when the file stores `enabled = true`, or a value that is no boolean; a PUT that omits `enabled` stores it switched off. The answer carries `unread` when the file holds something that could not be read: `enabled` and `rules` as written, and `noPattern`, the names of the rules without a pattern. `unknownKeys` lists the block's keys this version does not know, as for `chat-defaults`. It also carries `revision`, which changes with the block: a PUT that hands back an older one is refused with `409` `command_policy_changed` and writes nothing, and a PUT without it always writes. Any member can read it, and only the owner can replace it. A PUT always carries the full rule list (an empty array means no rules), with at most 64 rules. Stored rules without a pattern are not part of that list: they stay in the file, each until a PUT adds a rule of the same name. Each rule needs a name of up to 64 characters and a pattern of up to 512 characters that compiles as a regular expression, and a description may have up to 300 characters. A pattern that does not compile on the server's engine returns `400` `invalid_rule_pattern`, whose `details` carry the rule's name (`rule`), its 0-based place in the list (`index`) and the engine's `reason`; any other malformed rule returns `400` `invalid_rules`, and a non-boolean `enabled` returns `400` `invalid_enabled`. See [Command policy](/configuration#command-policy).

### Semantic id proposals

`POST /api/projects/:projectId/suggest-id` takes `{name, kind, taken?}` and returns `{id, source, reason?}`. `kind` is `project`, `agent`, `org` or `channel`, or a kind a server module contributes through the `SemanticIdModule.kinds` slot, and `taken` names the ids the proposal must avoid. A kind nobody contributes returns `400`. It is the one route behind every **Generate with AI** button beside an id field.

- The default model of the Project in the path translates the name into one English id in the kind's spelling (`source: model`); the **New Project** dialog borrows the Project it was opened from. An answer that yields no id has the model asked once more, with the format spelled out.
- An ASCII slug of the name answers when no model is configured or neither answer is usable (`source: fallback`).
- A name neither path can name gets a dated placeholder (`source: placeholder`) with a `reason` of `no_default_model`, `model_failed`, `unusable_answer` or `no_ascii`: `project_<yyyymmdd>`, `agent_<yyyymmdd>`, `<kind>-<yyyymmdd>` for a contributed kind, `co_org_<yyyymmdd>` or `ch_channel_<yyyymmdd>`, with the username in front for a non-admin's Project.
- The kinds differ only in the id's shape, the ids the server avoids on its own, and who may ask. `project` is snake_case for an admin and `<username>-<suffix>` for everyone else, and avoids every Project id on the server; `agent` is snake_case and avoids the Project's agents; a contributed kind is kebab-case (letters, digits, `_` and `-`, at most 100), avoids the ids its contribution names as taken, and is owner only when the contribution says `access: "owner"`; `org` and `channel` carry the `co_` and `ch_` prefix, never doubled when the answer already has it, and return `404` `company_mode_off` while company mode is off. Every other caller must be a member of the Project.
- The ids the server avoids on its own are the names the kind's create route would refuse as taken, a leftover folder no list shows included. They never reach the prompt; a collision only adds a `_2` / `-2` suffix. A core the kind's rule rejects for starting with a digit or being one character long is retried behind the kind's noun (`3D Viewer` → `agent_3d_viewer`).
- The route never fails for a name it cannot translate, so a dialog that asked for an id always gets one. Every model dead end is recorded as an `id_suggest_failed` error, under the source `organization` for `org` and `channel` and `id_suggest` for the rest. The completion runs with thinking off and within the shared meta budget, belongs to no Session and is not metered.

## Models

Manage a Project's model table and probe model endpoints. Reading the table and a group's balance is open to any member; every other route here is owner only.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/projects/:projectId/models` | Lists models (`api_key` masked); a row with a running promotion carries it as `discount` |
| PUT | `/api/projects/:projectId/models` | Replaces the whole table, keyed by `(provider, modelId)`; an entry's `discount` stores or clears its promotion |
| PUT | `/api/projects/:projectId/models/providers/:provider` | Sets or clears one group's connection in `[providers.<provider>]`, field by field: `{apiKey?, clearApiKey?, baseUrl?, clientType?}` (`null` clears a field) → the model table |
| POST | `/api/projects/:projectId/models/sync-presets` | **Add new models** or **Restore defaults** against the built-in catalog: `{mode: add\|restore}` → the model table plus `added` and `restored` counts |
| GET | `/api/projects/:projectId/models/balance?provider=<group>` | Reads a group's account balance with the group key, else the environment key its endpoint allows (`force=1` skips the one-minute cache); while the group's requests go to another address than the provider's, nothing is requested and `error` is `custom_base_url`: `{ok, provider, amount?, currency?, error?, fetchedAt, …}` |
| PUT | `/api/projects/:projectId/models/default` | Sets the default model: `{provider, modelId}` → `{defaultModel}` |
| GET | `/api/projects/:projectId/models/tool-bindings` | The tool-model bindings the loaded plugins declare: `{bindings: [{key, title, package, model?, candidates}]}` — `candidates` are the configured models the binding accepts |
| PATCH | `/api/projects/:projectId/models/tool-bindings` | Owner only. Binds one key, or unbinds it with `model: null`: `{key, model}` → the bindings; `404 unknown_binding` for a key no plugin declares, `400 model_not_accepted` for a model the binding does not take |
| POST | `/api/projects/:projectId/models/test` | Tests connectivity: `{provider, modelId, …}` → `{ok, latencyMs?, message?}` |
| POST | `/api/projects/:projectId/models/detect` | Detects the protocol a custom base URL speaks |
| POST | `/api/projects/:projectId/models/list` | Lists the model ids an endpoint serves, for the add-group import |
| POST | `/api/projects/:projectId/models/detect-vision` | Probes whether a model accepts images |
| POST | `/api/projects/:projectId/models/detect-audio` | Checks whether a model accepts audio |

Every route that names a model takes the complete `(provider, modelId)` pair. Nothing is inferred: a request that carries only half the pair is a 400, never a lookup. Where the model reference itself is optional (Session creation, schedules), omitting both halves selects the Project's default model.

A row's `pricing` is always the list price. A promotion, a fraction above 0 and below 1 taken off that price, is never written to `.project_config.toml`: the server keeps it per row in `web.db` and applies it when it prices usage. On `PUT /models`, an entry's `discount` decides it outright — a number stores the promotion, `null` clears it, and any other value is a `400` before anything is written. An entry that omits `discount` keeps the stored promotion, unless it renames the row (`renamedFrom` naming another pair) or its `pricing` differs from the stored one, in which case the promotion is cleared. A row left out of the new table takes its promotion with it.

- `PUT /models` also invalidates the Project's cached Session runtimes, with the same effective-value semantics as a vault update. A run already in progress is not switched over, but the next Task on any Session of the Project reloads its runtime and reads the new `api_key` / `base_url`. The route also publishes a `credentials_updated` event to the Project's open Session channels (see [Streaming (SSE)](#streaming-sse)). The models response carries `updatedAt`, the config file's modification time, which the Web App compares with the last auth failure to decide whether a composer disabled by that failure stays disabled.
- `PUT /models` refuses an entry it adds to a vendor group under a model id that cannot be routed (`400` `model_not_routable`), or to a built-in group that carries only its own presets (`400` `model_not_addable`). Both name the entry in `details.provider` and `details.modelId`.
- `PUT /models/default` changes only the default model, without resending the table or its credentials. The pair must name a configured entry, otherwise the route returns 400. Existing Sessions keep the model they were created with, so the route neither invalidates runtimes nor publishes `credentials_updated`.
- `POST /models/detect` probes `openai-responses`, `ant-messages`, `openai-chat`, then `google-genai`. It tries the normalized base URL first, then the same URL with `/v1` added or removed. Google detection requires a successful model-list response from `GET /v1beta/models?pageSize=1`. Select the protocol manually for MMSP or a Vertex service account. The request is `{baseUrl, apiKey?, …}` and the response is `{detected?, baseUrl?, probes}`.
- `POST /models/list` returns the ids the endpoint serves on a detected protocol: `{baseUrl, clientType, apiKey?}` → `{ok, models?, unsupported?, message?}`.
- `POST /models/detect-vision` sends one 1x1 image with this model's credential, which is a real, billed completion: `{provider, modelId, apiKey?, baseUrl?, clientType?}` → `{outcome: supported|unsupported|failed, message?}`.
- `POST /models/detect-audio` uses the same request and outcome fields as the vision check. The project owner can send a synthetic WAV sample for a potentially billable completion. The probe does not save settings.
- A new custom row on `PUT /models` can set `audioInput` to a boolean. The returned `audio` field reports support for the current connection and is read-only.

### Provider key minting

A provider group that publishes an authorization flow in the built-in catalog can mint a new API key for the user in the browser, so the user does not have to copy one out of a console. These routes are owner only, except the redirect receiver `GET /callback`, which answers without a session and can only hand the code it was redirected with to the flow (see below).

| Method | Path | Description |
| --- | --- | --- |
| POST | `/api/projects/:projectId/model-oauth/start` | Opens a flow: `{provider, mode?: callback\|manual}` → `{flowId, authorizeUrl, mode}` |
| GET | `/api/projects/:projectId/model-oauth/callback` | Where the provider redirects (`?flow=&code=`): stores the code on the flow and answers with an HTML page. `HEAD` answers 405 |
| GET | `/api/projects/:projectId/model-oauth/:flowId` | Polls a flow, redeeming a stored code and applying the key: `{status: pending\|done\|error, provider, error?}` |
| POST | `/api/projects/:projectId/model-oauth/:flowId/code` | Redeems a code the user pasted: `{code}` → `{ok, applied?, error?}` |

The server generates the PKCE verifier, keeps it in memory for ten minutes and never sends it to a client. The minted key is written once, as the provider group's key, and is never returned, logged or put in a URL. A flow belongs to one user in one Project and can be used once: a second redemption is refused, and `/start`, `/:flowId` and `/:flowId/code` refuse anyone except that user.

`GET /callback` has to be the exception. A loopback OAuth redirect arrives in whichever browser the provider redirected, which is not necessarily the one that started the flow. The desktop shell, for example, opens the authorization page in the *system* browser, which holds no cookie for the app's origin. So this one path is mounted outside the session gate and authorizes with the flow id instead: 32 random bytes, valid for ten minutes and usable for one deposit. A deposit is accepted only for the Project the flow was opened in, and only for a flow that asked for a callback: a `manual` flow is refused, because it was never given a callback URL.

What the callback may do is limited a second time: it stores the code on the flow and nothing else. The exchange with the provider and the write into the Project's models both happen on `GET /:flowId`, the owner's own poll, behind the session gate. No key reaches a Project unless its owner asks for the flow's status, and a failed exchange is reported there as `{status: error, error}` rather than on the redirect page. Nothing next to the callback is exempt either: a longer path, any other method (`HEAD` on the exact path answers 405), and the three sibling routes all still require a session.

The callback URL is built on the browser's [public origin](/security#network-surface): the address it reached the server at, or behind a trusted proxy the address the proxy reports, so a desktop reached through Penguin Remote is redirected back to its `https://` relay address. The provider redirects only to HTTPS or to plain HTTP on `localhost`, `[::1]` or `127.x.x.x`; a `callback` request from any other plain-HTTP origin opens as `manual`, and the answer's `mode` says which mode the flow opened in.

`mode: manual` sends no callback URL, so the authorization page shows a one-time code for the user to paste back, for deployments the redirect cannot reach. Whichever route redeems the code, a completed flow invalidates cached runtimes and publishes `credentials_updated`, exactly as `PUT /models` does.

### Penguin Go key authorization

Penguin Go delivers its key through a device authorization the server polls, not through a redirect, so it has routes of its own. All of them are owner only. The browser is handed a local flow id and an authorization URL, and never the device secret, the delivered key or anything else the platform returns.

| Method | Path | Description |
| --- | --- | --- |
| POST | `/api/projects/:projectId/platform-auth/start` | Opens a one-time flow, with the platform's deadline capped locally at ten minutes: → 201 `{flowId, authorizeUrl, expiresAt}` |
| POST | `/api/projects/:projectId/platform-auth/sync` | Fetches the platform catalog with the group key, adds missing models and refreshes existing prices, promotions and Go-managed routes: → the model table plus `added` and `updated` counts |
| GET | `/api/projects/:projectId/platform-auth/:flowId/status` | Polls Penguin Go from the server, then writes the delivered key as the group key and adds the platform's models: `{status: pending\|applying\|completed\|cancelled\|apply_failed\|error, error?, applied?}` |
| POST | `/api/projects/:projectId/platform-auth/:flowId/retry` | Retries the local write after it failed; the single-use delivery is not requested again, and a flow in any other state answers `409 platform_auth_not_retryable` |
| POST | `/api/projects/:projectId/platform-auth/:flowId/cancel` | Cancels the local flow; the platform's pending record expires on its own TTL |

The server validates the delivered key, the endpoints and the catalog before it writes anything. It then writes the key once, as the group key in `[providers.penguin-go]`, which every model of the group without a key of its own uses, and adds the models the platform advertises and the Project does not have, with their list price, protocol and promotion. An added model stores its endpoint as **Add new models** does: where the group's settings hold a base URL, only where it differs from the platform's own relay URL, so a group pointed at a proxy takes it along; where they hold none, in full. Existing advertised models receive the platform's list price and promotion, clearing an ended promotion. Their other annotations and user-redirected connections are preserved, and Go-managed routes are refreshed. Models absent from the response keep their prices and promotions; nothing is deleted. A completed write invalidates cached runtimes and publishes `credentials_updated`, exactly as `PUT /models` does.

A flow id that names no live flow is `404 platform_auth_flow_not_found`. `sync` answers `409 platform_reauthorization_required` when there is no stored key or the platform rejects it, and `502 platform_sync_failed` when the platform refuses the catalog or returns one that does not parse; the platform being unreachable is `502 platform_unreachable`. A delivery the server could not write locally leaves the flow in `apply_failed`, which is what the retry route is for.

## Agents

The paths below omit the `/api/projects/:projectId` prefix, except the global `/api/plugins` routes.

| Method | Path | Description |
| --- | --- | --- |
| GET / POST | `/agents` | Lists agents / creates one |
| DELETE | `/agents/:agentId` | Deletes an agent (owner only): its folder leaves the agents directory in one rename and its files are removed in the background → `202 {deletion}`; `409 agent_folder_busy` when another program holds a file in the folder open, with nothing deleted |
| GET | `/agent-deletions/:deletionId` | How far a delete's background removal has got (owner only): `{deletion: {phase: counting\|removing\|done\|failed, total, removed, error?}}` |
| GET / PUT | `/agents/:agentId/config` | Reads / writes the config (`AGENTS.md` and `system_config.yaml`; PUT preserves YAML comments) |
| POST | `/agents/:agentId/config/mcp-test` | Tests one MCP server entry: `{name, config}` → `{ok, tools?, error?, latencyMs?, saveFirst?}` |
| POST | `/agents/:agentId/config/kernel-update` | Merges the config up to the current defaults: → `{advanced, kept, kernelVersion}` |
| POST | `/agents/:agentId/config/reset` | Overwrites `system_config.yaml` with the current defaults and returns the fresh config |
| GET / PUT | `/agents/:agentId/vault` | Vault environment variables (values masked; PUT replaces all of them and is owner only) |
| POST | `/agents/:agentId/vault/template-placeholder` | Inserts the `{{VAULT}}` placeholder into the prompt template (owner only) |
| GET | `/agents/:agentId/memory` | Memory overview |
| POST | `/agents/:agentId/memory/template-placeholder` | Inserts the `{{MEMORY}}` placeholder into the prompt template |
| GET | `/agents/:agentId/memory/scopes/:key/files` | Lists one scope's topic files, the files each keeps, and the files no topic keeps |
| GET / DELETE | `/agents/:agentId/memory/scopes/:key/files/:path` | Reads one file, a topic or a file it keeps / deletes it (a topic with its folder) |
| GET | `/agents/:agentId/memory/scopes/:key/export` | Exports one scope folder as a zip |
| POST | `/agents/:agentId/memory/scopes/:key/import` | Writes an exported zip back (owner only) |
| GET | `/agents/:agentId/archive` | Exports the agent as a zip of its directory; the query picks the parts and the Traces |
| POST | `/agents/import` | Imports an agent from a zip, or a tar.gz snapshot package, sent as the raw body → 201 `{agent, mode, version, backup?, sessions}` |
| GET | `/agents/:agentId/skills` | Installed Skills (library installs go through `/plugins`) |
| POST | `/agents/:agentId/skills/template-placeholder` | Inserts the `{{SKILLS}}` placeholder into the prompt template |
| POST | `/agents/:agentId/skills/archive` | Installs a Skill from a zip: `{dataBase64, overwrite?}` → 201 with the Skill list |
| GET | `/agents/:agentId/skills/:name/archive` | Exports an installed Skill as a zip |
| DELETE | `/agents/:agentId/skills/:name` | Uninstalls a Skill |
| POST | `/agents/:agentId/plugins` | Installs library plugins by name: `{names}` → 201 `{skills, hooks, mcpServers}` |
| GET | `/agents/:agentId/hooks` | Installed hook packages |
| POST | `/agents/:agentId/hooks/archive` | Installs a hook package from a zip: `{dataBase64, overwrite?}` |
| GET | `/agents/:agentId/hooks/:name/archive` | Exports an installed hook package as a zip |
| DELETE | `/agents/:agentId/hooks/:name` | Uninstalls a hook package |
| GET | `/agents/:agentId/mcp-servers` | The agent's MCP server entries, with their plugin and what they still need: `{servers}` |
| DELETE | `/agents/:agentId/mcp-servers/:name` | Removes one MCP server entry |
| GET / PUT | `/agents/:agentId/api` | The agent's API settings: its switch, keyless access, the approval mode and the keys (PUT is owner only) |
| POST | `/agents/:agentId/api/keys` | Creates an API key: `{name}` → 201 `{key, secret}` (owner only) |
| DELETE | `/agents/:agentId/api/keys/:keyId` | Deletes an API key (owner only) |
| GET | `/api/plugins` (global) | The plugin library by category (any signed-in user) |
| GET | `/api/plugins/:plugin/files` (global) | The files one library plugin ships, as text keyed by path (any signed-in user) |
| GET | `/api/plugins/:plugin/readme` (global) | A library plugin's `README.md`, from its package root: `{name, readme}`; 404 without one (any signed-in user) |
| GET | `/api/plugins/:plugin/archive` (global) | A library plugin's package as a zip (any signed-in user) |

### Agent routes

- `GET /agents` lists each agent with its `author` (`user`, `agent` or `company`; a config without one reads as `user`). An employee of one of the Project's organizations whose config has no `author` gets `author: company` written into it the first time the list is read, a one-time migration for agents made before the field existed.
- `POST /agents` takes `{agentId, name?, description?, author?, plugins?, skillsDirectory?, directorySkills?}` and answers 201 `{agent}`. `author` defaults to `user`; a value other than `user`, `agent` or `company` is a 400. `plugins` names library plugins to preinstall, and unknown names are rejected before the agent's directory exists. `skillsDirectory` and `directorySkills` import Skills from a directory the user picked (see `GET /dir-skills` under [Session Creation and Directory Browsing](#session-creation-and-directory-browsing)) and must be sent together.
- `GET …/archive` answers `<agentId>-<yyyymmdd>.zip`, the agent's directory as it is on disk: `<agentId>/agent_state/…`, and `<agentId>/traces/<date>/<session>_<index>.jsonl` for every file of the chosen Sessions. The query takes `skills`, `hooks`, `memory`, `workbenches`, `workbenchData` (each workbench's `state.json` and its data folder, `<agentId>/app/data/<id>/…`) and `schedules` as `0` or `1`, all `1` by default but `schedules`, and `traces` as `none` (the default), `last:<N>` (1–500 by last activity, a subagent Session following its parent) or `<yyyy-mm-dd>..<yyyy-mm-dd>` (date folders, both ends included). What a snapshot leaves out never travels: `.vault.toml`, `*.penguin-tmp*`, `.git` entries, and each workbench's `.build/` and `node_modules/`. A vault value of 8 characters or more in a Trace is written as `[vault:<KEY>]`; the config travels as it is, so a credential written there literally travels too. An export past what an import takes is 413 `archive_too_large`.
- `POST /agents/import?agentId=<id>&overwrite=1` takes the file itself as the body, sent as `application/octet-stream`: up to 64MB, unpacking to at most 512MB and 20,000 entries. The id is the query's, else the zip's top-level folder; a tar.gz snapshot package, accepted until 1.0, needs the query. A free id creates the agent, as any member may. A taken one is 409 `agent_exists` with `details.agentId`, unless `overwrite=1`, which only the Project owner may send (403 otherwise): the current State is first packed into `snapshots/import-backup-v<version>-<time>-<random>.tar.gz` (`backup`). Either way the package's `agent_state/` replaces the State by rename and the vault is kept; the agent's Sessions, other Traces and API keys stay. A zip with a link, an entry outside its folder, a name with a control character or two names that differ only in letter case, and a package without a readable `system_config.yaml`, is a 400 that writes nothing. A `system_config.yaml` without `system_prompt` is laid over the template's config, objects merged key by key and arrays and scalars replaced, and checked as a config write. Then each Session in `traces/` lands as a Session of the agent; one whose id this install already has is skipped and listed in `sessions.skipped`. The agent keeps the `author` its `system_config.yaml` carries (none reads as `user`).
- `POST …/config/mcp-test` connects to one MCP server entry from this host, lists its tools and disconnects, and writes nothing to the Agent State. A malformed entry returns 400. An unreachable server is a normal `{ok: false, error}` result. The entry's `${KEY}` references are filled in from the agent's vault only when the entry is saved on the agent exactly as sent, same name and same `config`, as when a conversation connects; when the vault lacks a key, the answer is `{ok: false, error}` with an `error` that starts `needs setup:` and names the keys, and nothing is contacted. A new or changed entry that references the vault answers `{ok: false, saveFirst: true, error}`: nothing is filled in and nothing is contacted, so a caller cannot send a vault value to an address of its own. Save the entry, then test it. The response never echoes the entry.
- `POST …/config/kernel-update` is the non-destructive sibling of `reset`. It moves settings tabs that are absent or still hold an old default up to the current defaults (`advanced`), keeps customized tabs whole (`kept`), and writes the new defaults generation (`kernelVersion`).
- The `template-placeholder` routes are idempotent. The vault and Skills routes insert `{{VAULT}}` or `{{SKILLS}}` into the prompt template, or turn a legacy hard-coded `# Vault` or `# Skills` section into the placeholder. The Memory route inserts `{{MEMORY}}` and is how an agent created before Memory adopts it.
- `POST …/skills/archive` accepts a zip of up to 14MB. Without `overwrite`, a Skill that is already installed returns 409 `skill_exists`. `GET …/skills/:name/archive` names the file `<name>.zip`, or `<name>-v<version>.zip` when the Skill's `SKILL.md` declares a version. The export and uninstall routes return 404 `not_found` for a Skill that is not installed.

### Memory

- `GET …/memory` returns the Memory switch, whether the prompt template carries `{{MEMORY}}`, and one entry per scope: the user scope (`user`, `kind: "user"`) first, then the Workspaces.
- In the scope routes, `:key` is a workspace key or `user`.
- `GET …/scopes/:key/files` lists one scope's topic files with their frontmatter and file stats. Each topic carries `files`: the files in its folder, the topic's file name without `.md` (`csv-tools/` for `csv-tools.md`), at any depth, each with its `path` in the scope (`csv-tools/lib/io.py`), `size` and `modifiedAt`. `orphanFiles` lists, the same way, the files in folders with no topic of their name.
- `…/scopes/:key/files/:path` takes a file's path in the scope, one URL segment per path segment: a topic's name, or `<folder>/<path>` for a file a topic keeps. `GET` returns a topic with its frontmatter and `files`, or a kept file's text, whose `file` then carries the path as its `name`; a kept file over 512 KB is refused with 413 `memory_file_too_large`, and one that is not UTF-8 text with 415 `memory_file_not_text`. `DELETE` deletes a topic file with its folder and removes its lines from the `MEMORY.md` index, or deletes one kept file and the folders it leaves empty. Neither follows a symlink.
- `GET …/scopes/:key/export` returns the scope folder as a zip attachment: `MEMORY.md`, every topic file and every folder's files at the zip's root, as the files they are. Past 1,000 files, 5 MB per file or 20 MB in all it returns 413 `memory_too_large`.
- `POST …/scopes/:key/import` takes `{dataBase64, mode?, confirm?}`, the zip in base64, or `{payload, mode?, confirm?}` with a `version: 1` JSON document, which the export answered with before the zip. A memory is a topic file and the folder of its name, and moves as one; a folder with no topic is a memory of its own, named `<folder>/`. `mode` is `skip` (the default, which adds only memories the scope lacks), `overwrite` (which replaces same-named memories, topic and folder) or `replace` (which also deletes the memories the import omits). Anything that would overwrite or delete needs `confirm`, otherwise the route returns 409 `memory_import_confirm_required`, whose `details` carry `overwritten` and `removed` as JSON arrays of memory names and `replacesIndex`. A zip entry that is no memory file, climbs out of the scope, hides behind a dot or is a link is refused with 400; when a non-directory stands at a memory's folder or on the way to one of its files, the route returns 409 `memory_folder_not_a_directory`. Either way nothing is written.

### Plugins and hooks

- `POST …/plugins` installs each named plugin's Skills, hook package and MCP servers, and reinstalling updates them. An unknown name returns 404 `unknown_plugin`, and nothing is written. The MCP servers are appended to the agent's `tools.mcpServers`, each with `plugin` set to the plugin's name; reinstalling replaces exactly the entries carrying that name. When the agent already has a server of the same name that the plugin does not own, the route returns 409 `mcp_server_name_taken`, naming the server and whether another plugin or a hand-written entry holds it, and nothing is written. The 201 answer is `{skills, hooks, mcpServers}`, with `mcpServers` in the shape `GET …/mcp-servers` lists.
- `GET …/mcp-servers` returns `{servers}`, one item per `tools.mcpServers` entry: `{name, transport, target, plugin?, missingKeys, signIn}`. `target` is the URL, or the command line of a stdio server, with `${KEY}` references as written; `plugin` names the plugin that installed the entry and is absent on one the user added; `missingKeys` lists the keys the entry references that the agent's vault does not hold, by name only; `signIn` marks an entry that needs an OAuth sign-in, which this version cannot do. No header, `env` or `oauth` value is ever returned.
- `DELETE …/mcp-servers/:name` removes the named entry whatever installed it and answers 204; a name the agent does not have returns 404 `unknown_mcp_server`. Any member may call it, as any member may rewrite the whole list through `PUT …/config`.
- `GET …/hooks` returns each installed hook package's name, description, version, hook points and plugin icon.
- `POST …/hooks/archive` expects `hooks.json` and its scripts at the root of the zip or inside one top-level directory, and every listed command must name a file inside the package. Without `overwrite`, an installed package of the same name returns 409 `hook_exists`. The zip that `GET …/hooks/:name/archive` exports can be installed again through this route.
- `GET /api/plugins` returns every library plugin by category: its npm `version`, its npm `package` name and its `source` (`builtin` for a plugin the build ships, `installed` for one an admin installed on the server), its Skills' metadata with each Skill's own date `version`, its hook points and the hook package's `hookVersion`. The library lists every package of the server's plugin prefix whose built `ifaces.json` contributes Skills, a hook package, MCP servers or workbenches to the library; a package still written with the retired `penguin` block and no `ifaces.json` is left out, with one line in the server log; a name the build ships stays the build's. A plugin also carries the display fields its package declares — `title`, `titleZh`, `author`, `license`, `homepage`, `repository` — each only when it is there, and its `description` may be empty. `mcpServers` lists the MCP servers it declares, `[]` for none: `{name, transport, target, setup, oauth, signIn}`, where `setup` holds the vault keys the server needs (`{key, label?, labelZh?, help?}`), `oauth` whether it signs in with OAuth, and `signIn` whether it needs that sign-in, having no `Authorization` header of its own; no header or `env` value is included.
- `GET /api/plugins/:plugin/files` returns everything one library plugin ships, as text keyed by path: each Skill's installable `SKILL.md` and reference files under `skills/<name>/`, and the hook scripts under `hooks/`. The plugin detail dialog's file browser uses it.
- `GET /api/plugins/:plugin/readme` returns the `README.md` at a library plugin's package root, for the detail dialog. A plugin that ships none returns 404 `readme_not_found`, and a name the library does not carry 404 `unknown_plugin`.
- `GET /api/plugins/:plugin/archive` downloads a library plugin's package directory as a zip, without `node_modules/`, under a top-level `<name>/` directory and named `<name>-v<version>.zip`; another server imports it as it is. A package past the import caps returns 413 `plugin_too_large`, and a name the library does not carry 404 `unknown_plugin`.

### Agent API settings

These routes back the agent's **API** tab and `penguin agent api`. The settings belong to this server and live in its database, outside the Agent State and the Project file, so an agent can neither expose itself nor loosen its own approval mode. Any member reads them. Writes and keys are the Project owner's; a member gets `403` `owner_required`. They also take a sign-in: the local API token gets `403` `human_required`, as described under [Local API token (Bearer)](#local-api-token-bearer).

```ts
interface AgentApiResponse {
  api: {
    enabled: boolean;      // the API tab's switch; off = every /api/amsp/v1 request for the agent is 404 agent_not_found
    open: boolean;         // keyless access: a request without Authorization is accepted
    approvalMode: "allow-all" | "deny-all" | "read-only" | "always-ask";
    model: { provider: string; modelId: string } | null;
    thinkingLevel: "none" | "low" | "medium" | "high" | "xhigh" | "max" | null;
    workspace: string | null;
    maxConcurrentRuns: number; // positive integer, default 4
    keys: AgentApiKeyInfo[];
  };
  serverEnabled: boolean;  // the admin's agentApiEnabled, readable by every member
}

interface AgentApiKeyInfo {
  keyId: string;
  name: string;            // 1-64 characters
  prefix: string;          // the key's first 16 characters
  createdBy: string;       // the owner who created it
  createdAt: string;
  lastUsedAt: string | null; // null until a run authenticates with it
}
```

- An agent never configured reads as off, keyed and `allow-all`, with no keys.
- `PUT …/api` takes `{enabled?, open?, approvalMode?, model?, thinkingLevel?, workspace?, maxConcurrentRuns?}` and answers the whole `AgentApiResponse`. Omitted fields keep their value, and every field is checked before any is written. Each API Session copies `approvalMode` when it is created, so a change applies to API Sessions created afterwards.
- `model`, `thinkingLevel` and `workspace` apply only to newly created API Sessions. `model: null` follows the Project default, `thinkingLevel: null` follows the Agent/Project configuration, and `workspace: null` creates a temporary workspace. A model must name a configured `(provider, modelId)` pair; a workspace must be an existing directory.
- `maxConcurrentRuns` is a positive safe integer, default 4. It applies to subsequent API run requests, including Try it, without interrupting active sessions. Admission counts active Agent sessions and API starts still in progress; requests at capacity receive `429` `too_many_runs` with `Retry-After: 2`.
- `POST …/api/keys` takes `{name}` and answers 201 `{key, secret}`. The `secret`, `penguin_` followed by 43 characters, is in this answer and nowhere else: the server stores its SHA-256 and lists the key by `prefix`.
- `DELETE …/api/keys/:keyId` answers 204, and the key is refused from its next request. An unknown key returns `404` `key_not_found`.
- `GET /agents` marks each agent with `apiEnabled`, the same switch, which the Agents page shows as an icon. Deleting an agent deletes its API settings and keys; deleting a Project deletes those of all its agents.
- What a program does with a key is on [Agent API](/agent-api), and the stream it reads is [AMSP](/amsp).

## Plugin Registry and Project Plugins

The plugins in this section are packages installed on the server: modules the server loads into its own module tree, such as the sandbox backends, and the packages of Skills, hooks or MCP servers an admin installs, which join the library (see [Plugins and hooks](#plugins-and-hooks)). The registry routes are global and open to any signed-in user; the installed-plugin routes belong to one Project, and only an admin writes them.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/plugins/registry` | The plugin index: `{plugins: PluginIndexEntry[], failures: {source, error}[]}` |
| GET | `/api/plugins/registry/readme?name=…` | One listed entry's readme: `{name, readme}` |
| GET | `/api/plugins/registry/archive?name=…` | One listed package on this server, as a zip |
| GET | `/api/plugins/market` | The plugin market's curation: `{hero, selected, art, source, popularity?}` |
| GET | `/api/plugins/market/asset?path=…` | One picture the market document names, as an image |
| GET | `/api/projects/:projectId/plugins/installed` | The plugins this Project asks for, joined with what the process runs: `{plugins, shipped, file, restartPending}` |
| POST | `/api/projects/:projectId/plugins/installed` | Admin only. Installs a plugin by npm name or https link: `{specifier, machineId?}` |
| POST | `/api/projects/:projectId/plugins/installed/archive` | Admin only. Installs a plugin from a zip: `{dataBase64, overwrite?}` |
| PUT | `/api/projects/:projectId/plugins/installed` | Admin only. Replaces the list: `{plugins}` |
| DELETE | `/api/projects/:projectId/plugins/installed?specifier=…` | Admin only. Removes a plugin from the list |

- The index follows the schema of typst/packages' `index.json`: a flat array of per-version entries with `name`, `version`, `description`, `authors` and `license`, plus optional `repository`, `homepage`, `keywords`, `categories` and `updatedAt`, and the optional card fields `descriptionZh`, `shortDescription`, `shortDescriptionZh` and `icon` (raw SVG). For a package on this machine the listing takes those card fields from the card its own `ifaces.json` declares and from its icon instead, and sends no icon that is not a plain SVG. The published index never supplies `icon`: the server drops it from every remote entry, since the Web App inlines the SVG into the page. An entry's `name` is the package name a Project's list uses. The sources are merged into one table: the index built into the server package, plus every `index.json` address on the server's plugin-index settings group's list — the address this release publishes (a release asset on a fixed tag, `releases/download/nightly/index.json`) sits on the list by default, and the group holds no switch: the list is the whole configuration. The addresses are fetched in the order written, at most every 30 minutes, and the source that registers a package first provides its whole entry. A source that cannot be read shortens the listing rather than emptying it, and is named in `failures`; inside one document, though, a single malformed entry still fails that whole index. An emptied list reads no source beyond the builtin entries (no outbound request). A registry is for discovery only and never imports plugin code.
- Besides the indexes' entries, the listing has a row for each package of server modules an admin installed from a link or a zip, described by its own `package.json`.
- `GET …/readme` returns the package's own `README.md`, read from the copy on this machine; `readme` is `null` when there is none. A name the listing does not have returns `404` `not_found`, and a request without `name` returns `400` `bad_request`. `GET …/archive` downloads a listed package on this server as a zip, the way the library route does; one not on this server returns `404` `plugin_not_here`.
- `GET /api/plugins/market` answers the market document: `hero` and `selected` list npm package names (the plugins the maintainers selected, and those that may lead the market's carousel), and `art` gives, by package name, a plugin's raster `icon`, its `screenshots` (`{url, thumbUrl?, caption?, captionZh?}`) and, when the document opts the plugin into a screenshot cover, `coverShot` (`{url, thumbUrl?}`), one of those screenshots, which the app shows in place of the drawn cover. Every `url` is this server's picture route. The document's `coverShot` names one of the entry's own screenshots by its `src`, and must be a real screenshot of the plugin's UI, never artwork. A document's legacy `cover` is ignored and never answered: every other cover is drawn by the app. `popularity`, when the document carries it, is `{source, generatedAt, items}` with `items` giving each plugin's `{installs, weekly}` by package name; today these are **placeholder numbers** (`source: "placeholder"`), generated with a fixed seed, which a real install-count API will replace (`source: "live"`). A block that does not read is left out, and the rest of the document still answers. The document is the community repository's `assets/plugins/market.json`, fetched at most every 30 minutes through the same mirror rules as the index; until it has answered, and whenever it is down, malformed or of another `schema`, the copy built into the server answers, and `source` says which (`embedded` or `published`). `PENGUIN_PLUGIN_MARKET=off` reads the built-in copy alone with no outbound request, and any other value replaces the document's URL. The picture route answers only a path the current document names, with anything else `404` and nothing fetched. No picture ships with the server: with `PENGUIN_PLUGIN_MARKET=off` none can be had. Otherwise the server fetches the picture from beside the document, serves it only when its bytes are WebP, PNG or JPEG of 2 MB or less, and keeps it under `<data root>/.cache/plugin-market/`, revalidating it after a day and serving it from there while the source is down. A picture it cannot get is `404`. The directory is a cache: deleting it costs a fetch per picture.
- `GET …/installed` is open to any member of the Project. Each entry in `plugins` is `{specifier, active, builtin, modules, replaces, error?, unsatisfied?}`: `active` means the process has loaded the package and runs it, `builtin` that it ships with this build, `modules` and `replaces` are the nodes its generated `ifaces.json` declares, and `error` says why it is not running, such as a package that is not on this machine or a load that failed. `unsatisfied` is `{disabled, reason}` when the running build cannot fully run the package because it lacks a slot, module or interface the package was built against: with `disabled` the package is left out and `active` is false, without it the package runs minus the contributions this build has no slot for. `shipped` lists every plugin package the build ships, asked for or not. `file` names the file that holds the list. `restartPending` is true when a listed plugin is neither running, nor failed, nor `unsatisfied`, which a server restart resolves. A Project whose `.project_config.toml` cannot be read returns `400` `invalid_plugins_file`.
- The writes answer with the same body as the GET; an install adds `installed: {name, version, library, modules, unchanged?}`, what landed on the server. `POST` takes an npm package name, optionally with a version, range or tag (`@scope/name@^1.2`), or an https link npm fetches: a git repository (`https://github.com/o/r`, `git+https://…`, `github:o/r#tag`) or a tarball. A path, a `file:`, `http:` or ssh link, credentials inside a link, an `npm:` or `file:` alias behind a name, and a link to a folder or a file inside a GitHub repository (`…/tree/…`, `…/blob/…`) are refused with `400` `bad_request` before npm runs. A link install fetches whatever https URL the admin gives, internal addresses included: npm runs on the server, inside its network. After installing, a package under the name of a module the build ships is removed again and refused with `409` `plugin_shipped` (it would replace that module for every Project), and a package that is no plugin with `400` `not_a_plugin`; its install scripts have run by then, and the message says so. A plugin the build ships is listed without a download; anything else is installed with `npm install` into the data root's `plugins/` prefix first, and npm's refusal returns `400` `plugin_install_failed`. What is installed decides what is listed: a package of server modules is listed — a link's for this machine only, in its own `[plugins.<machineId>]` table, because another machine handed its name would fetch whatever the registry has under that name — while a package of Skills, hooks or MCP servers alone joins the library and is not listed. `PUT` sends names only, and a name that stays in the list keeps the requirement the file records for it. `DELETE` removes the name from the list, and uninstalls the package from the prefix once no Project lists it for this server. A `PUT` or `DELETE` that would take a built-in plugin providing a system app of the App Center out of what this server runs for the Project answers `409` `system_app_module_locked` and writes nothing.
- `POST …/installed/archive` installs the package directory of an uploaded zip: `package.json` at its root or inside its one top-level directory, with a valid npm name (whose part after the scope is a plugin name) and a release version, no `node_modules/`, and an `ifaces.json`: the package must be built (a zip without one is refused, naming `penguin-kit build`), and its table must contribute Skills, a hook package, MCP servers or workbenches that the library would read as it is, or list server modules. The caps are 14 MB of zip and 2,000 files, 5 MB each and 50 MB in all, read before anything inflates (`413` `plugin_too_large`); anything else wrong is `400` `plugin_archive_invalid`. The server packs the files with `npm pack --ignore-scripts` and installs the tarball, which it keeps in the prefix's `archives/`. The zip may not carry a `.npmrc`, which would configure npm while it packs, and a package under the name of a module the build ships is refused with `409` `plugin_shipped` before anything installs. The same version already installed answers `200` with `unchanged`; another version answers `409` `plugin_exists` unless `overwrite` is true. A package of server modules from a zip is listed for this machine only.
- On a server with no npm (none beside its node and none on its `PATH`), `POST` by name, its fallback to the index channel, `POST …/archive` and `DELETE` work without npm for a package that declares no `dependencies`, `optionalDependencies`, `bundleDependencies` or non-optional `peerDependencies`, no `preinstall`, `install` or `postinstall` script and no `binding.gyp`. The server reads the package's registry document (the **Plugin Sources** registry, then the **Plugin mirrors**), checks the tarball against `dist.integrity`'s sha512 before unpacking it, writes regular files only, and records the install in the prefix's `package.json` as npm would. A zip installs exactly what `npm pack` would publish from it (its `files` field, `.npmignore` or else `.gitignore` in each folder, npm's always-ignored names, and `bin` and `main`), packed by the server into `archives/`; a release channel's asset is kept in `archives/` too, so a later npm run never fetches it again. Redirects are followed only to https, or within the loopback. Any other package, and any link, answers `400` `plugin_install_failed` with the reason and a pointer to Node.js. A server that has npm uses it for everything, as above.
- A write takes effect without a restart: the App [re-assembles itself](/server-boot#re-assembly) around the new list, with the effects of a hot swap. Agent runs in progress are stopped in every Project, because all Projects share one module tree. If the new App fails to boot, the edit is undone and the previous App is restored.
- The list is the `[plugins]` table of the Project's `.project_config.toml` (see [Project config](/configuration#project-config)). The process loads the union of every Project's table, so a plugin one Project asks for is loaded for all of them.

## Plugin-Contributed Languages

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/languages` | The languages this App's plugins contributed: `{languages: [{id, displayName, aliases?, extensions?}]}` — no grammars |
| GET | `/api/languages/:id/grammar` | One language's TextMate grammar, in the shape Shiki's `loadLanguage` takes; `404` for an id nothing contributed |

The listing carries no grammars: one is tens to hundreds of kilobytes, and only the languages a conversation shows are worth fetching. A grammar response is cached for an hour, since it cannot change without a new App, and a new App is a new page load. The aliases and file extensions have to arrive *before* the grammar, because Shiki registers a grammar's own aliases only once it is loaded, and the fence info string is what decides whether to load it. A grammar is data, not code: nothing on this path evaluates anything a plugin ships.

## Theme Packs

A theme pack is a folder with a `pack.json` manifest and a few stylesheets (PRFC-0026). An admin imports one per server as a zip, and every account on that server can pick it. Any pack, built-in or imported, exports to the same zip.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/themes` | The imported packs, in install order: `{themes: ThemePackDto[]}`. The built-in packs are not listed, because the Web App ships them |
| GET | `/api/themes/:id/files/<path>` | One file the pack serves: its `index.css`, a font or a drawing. Anything else is `404` |
| POST | `/api/themes[?replace=1]` | Admin only. The body is the raw zip, sent as `application/octet-stream`. Answers `201 {theme}` |
| DELETE | `/api/themes/:id` | Admin only. Answers `204` |
| GET | `/api/themes/:id/export` | Any pack, built-in or imported, as a zip attachment |

- A `ThemePackDto` is the normalised manifest (`id`, `names`, `version`, `api`, `base`, `modes`, `swatches`, `accent`, `fonts`, `avatar?`) plus `href` and `v`. `v` is a digest of the pack's content and `href` is `/api/themes/<id>/files/index.css?v=<v>`. A replace that changes anything therefore changes both, so cached copies miss.
- An import is checked before anything is written. The zip holds `pack.json` at its root or inside one top-level folder. It may hold `tokens.css`, `recipes.css`, `accents.css`, `fonts.css`, `sections/<hook>.css`, `fonts/*.woff2`, `art/*.svg|png|webp`, `README.md`, `LICENSE*` and `LICENSES/*.txt`, and nothing else. Its caps are 200 files, a 16 MiB zip, 24 MiB unpacked and 512 KiB of stylesheets. Every stylesheet is parsed against the grammar of PRFC-0026 and stored as the parser re-emits it, never as uploaded. It is then held to the clean baseline's static rules (R1, R2, R5–R11), with no hit allowed. The stored `index.css` holds nothing of the build. It is served with the app stylesheet's whole cascade layer order in front, so loading it before the app's own sheet, as the pre-paint script does after a reload, leaves the layer order unchanged. The `v` a pack is listed and served at mixes that order in, so a Web App build that changes it moves the address.
- Refusals:
  - `400` `theme_invalid`: `details` is `{file, reason, line?, column?}`, pointing at the first thing refused.
  - `400` `theme_id_reserved`: a built-in pack's id.
  - `409` `theme_exists`: the id is installed, with `details.themeId`. `replace=1` replaces it.
  - `413` `theme_too_large`.
  - `422` `theme_api_unsupported`: a pack written for a newer theme API.
  - `503` `themes_unavailable`: the server's Web App build carries no built-in pack sources to check against.
  - `403` `admin_required`: a write by a member.
- A served file is answered with its type, `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=31536000, immutable`, `Content-Security-Policy: sandbox; default-src 'none'` and `Cross-Origin-Resource-Policy: same-origin`. Only the files the pack's `installed.json` lists are served.
- Menus and other layers over the page are always solid. A pack that blurs what is behind them, or fills them with a see-through colour, is imported and exported as written; its `index.css` is served without the `backdrop-filter`, with those fills laid over the pack's `--ui-canvas`.
- `DELETE` of a built-in pack is `400` `theme_builtin`. An id that is not installed is `404` `theme_not_found`, as is an export of an unknown id.
- The export of an imported pack is the zip as uploaded. The export of a built-in comes from the served build's own copy of its sources, so it works offline. It is in the shape an import takes: Frost's rules are scoped to `:root[data-theme="modern"]`, and a pack whose faces are the app's shared ones has no `fonts.css`. Frost's export leaves its `recipes.css` behind, because a pack on `"base": "modern"` takes Frost's recipes from the base; its `README.md` says so. To start a pack of your own, export Frost, rename its id in `pack.json` and in its selectors, and import it. Console exports its recipes, whose clean-baseline hits have to be cleared before it imports.
- Packs live under the data root at `themes/<id>/`, and each upload is kept at `themes/archives/`. They are not synced to machines.
- Every import, replace and removal sends `themes_changed` to every signed-in user's event stream.

## Plugin-Contributed CLI Commands

A plugin may contribute commands to the `penguin` CLI. The commands live in the server's tree with the rest of the plugin, so the server is the one that knows them, and the CLI reaches them through two routes: one lists them, the other runs one. Listing is open to any signed-in user. Running a command is an admin operation unless the command says `access: "member"`: then any member of the run's Project may run it, and a non-administrator's run holds the package's member commands only (`403 admin_required` for any other).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/cli/commands` | Every plugin command, with its package: `{commands: [{package, key, summary, access, files?}]}` — `key` is the command path (`a.b.c` answers `penguin a b c ARGS`), `summary` carries one line per language, `access` is `admin` or `member`, and `files` names the options whose files the terminal sends (`read`) and the one it saves returned files under (`write`) |
| POST | `/api/cli/commands/run` | Parses `args` against one package's commands the caller may run and answers with what they printed, their exit code and the files they handed back |

The run request is `{package, args, language, prog, projectId?, sessionId?, files?}`: `package` is the plugin package as the listing names it, `args` the arguments as they would follow the program name, `language` (`"en"` or `"zh"`) for the summaries and the command's own text, and `prog` the program name usage lines print (`penguin`, or `penguin exec <plugin>`). `projectId` and `sessionId` are the caller's context: the server checks the caller can see the Project (`404` otherwise) and that the Session is the Project's (`404 session_not_found`), and a member command needs a Project (`400 project_required`). A command that says `requiresProjectListing` runs only where the Project lists its plugin for this machine (`403 plugin_not_enabled`). A command that says `tokenCaller: "session-driver"` runs, for the local API token, as the signed-in person who started the run in progress in the named Session (for a subagent's Session, in its root), and that person's access to the Project is checked instead of the token's: without a `sessionId` it answers `403 session_required`; with no run in progress, a run nobody signed in started (the token, a schedule nobody signed for, the Agent API, company mode, a goal), a run someone else steered, or a driver who cannot open the Project, `403 driver_unknown`. A person's own sign-in is never replaced, and every other command treats the token as the administrator. The Session is the caller's to name, so an agent can borrow the driver of a run in progress in another Session of a Project it names — a known limit until per-Session credentials. `files` are `[{value, name, data}]`, one per file the terminal read for a `read` option, keyed by the option's value as typed, bytes base64; they count against the request body cap. The answer is `{exitCode, stdout, stderr, files?}`, `files` being `[{name, mimeType?, data}]` — plain names, at most 64 MiB in all.

Each run builds a fresh command program from the named package's commands alone: every command sits on the node its key locates, described by its summary in the requested language, and `args` is parsed against that program. With no arguments the run prints the package's help and exits 0; a usage error is reported as commander prints it, with commander's own exit code; the command's own failure comes back as exit code 1 with its message on stderr. Output is buffered, not streamed: everything the command writes through its context, and what the program prints for help and usage errors, arrives in the response when the run ends. A run never escapes into the server — a command that fails leaves the server and its other routes untouched.

Errors: `403` `admin_required` when the caller is not an admin, `403` `plugin_not_enabled`, `session_required` and `driver_unknown` as above, `400` `bad_request` for a body that is not shaped as above, and `404` `unknown_package` when no plugin of that name contributes CLI commands.

The CLI itself dispatches on this listing: a first word that names none of the CLI's own commands is matched against the listed keys, one package answering runs, and two or more answering is reported with one `penguin exec <package>:<id> …` line per candidate — see [penguin exec](/cli#penguin-exec).

## Schedules

The paths below omit the `/api/projects/:projectId` prefix.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/schedules` | Every agent's scheduled tasks in the Project in one list, each stamped with its `agentId` (any member) |
| GET / POST | `/agents/:agentId/schedules` | Lists scheduled tasks / creates one (409 if the name exists) |
| POST | `/agents/:agentId/schedules/template-placeholder` | Inserts the `{{SCHEDULES}}` placeholder into the prompt template (idempotent) |
| GET / PUT / DELETE | `/agents/:agentId/schedules/:name` | Reads / updates / deletes a single task |

Schedule writes are owner only. A task in new-Session mode carries `modelId` and `provider` together or not at all. The pair is checked against the Project's model table when the task is saved, and again when the scheduler reconciles it.

A `POST` or `PUT` is refused with 400 when `startAt` has passed on a one-shot task, or `endAt` has passed on any task. The listings never include a task that is done, missed or expired: the scheduler archives its file into `agent_state/schedule/expired/` (see [Finished tasks are archived](/schedules#finished-tasks-are-archived)), so such a task only shows while a queued fire is still to be sent, or if the move failed.

## Benchmarks

The Benchmark routes are the [Self-Evolution Workbench](/self-evolution-workbench)'s, served by its handler under the workbench API of the agent it is installed on, `/api/projects/:projectId/agents/:agentId/workbenches/benchmark/api/` (`default_agent` for a new Project's). The paths below omit that prefix. Every member of the Project may call every route. Each agent that has the workbench has Benchmarks of its own, in that workbench's data folder. Within it, one Benchmark can evaluate any number of agents, and each evaluation names the agent it tested (`agentId`, or `null` for a record that names none). A summary's `agentIds` lists those agents in the order they first appear.

> [!WARNING]
> **Breaking change.** The Project-level routes `/api/projects/:projectId/benchmarks…` were removed. The workbench routes take the same requests and give the same responses and error codes, so a client moves by changing the prefix, and no longer needs to be the owner to create or delete.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/benchmarks` | Benchmark scoring data |
| POST | `/benchmarks` | Creates a Benchmark by hand |
| DELETE | `/benchmarks/:benchmarkId` | Deletes a Benchmark directory with its cases, manifest and scoreboard (204, or 404 when absent) |
| POST | `/benchmarks/archive` | Imports a Benchmark package from a zip: `{dataBase64, overwrite?, origin?}`, or the zip itself as the body with `?overwrite=1` → 201 `{benchmark}` |
| GET | `/benchmarks/:benchmarkId/archive` | Exports a published Benchmark's package as a zip |
| GET | `/benchmarks/:benchmarkId/cases` | A Benchmark's cases: each case's id and the heading of its statement README; `?page=` reads five at a time and adds `total`. Rubrics are never returned |
| GET | `/benchmarks/:benchmarkId/cases/:caseId/files` | Browses one case's `statement/` |
| GET | `/benchmarks/:benchmarkId/cases/:caseId/files/content` | Reads one file of the statement (`?path=`, `?preview=1`, `?download=1`) |
| GET | `/benchmarks/:benchmarkId/cases/:caseId/rubric/files` | Browses one case's `rubric/` |
| GET | `/benchmarks/:benchmarkId/cases/:caseId/rubric/files/content` | Reads one file of the rubric, with the same parameters |
| POST | `/prompt` | The request a task sends: `{kind, …}` → `{prompt, skills, required}`; `GET /prompt?kind=…` takes the same fields as a query |
| GET / POST | `/tasks` | The tasks the workbench's page started, newest first (`?benchmarkId=` narrows them) / records one: `{sessionId, kind, benchmarkId?, agentId, approvalMode}` → 201 `{task}` |

- `GET /benchmarks` answers `{benchmarks, dir}`: `dir` is the absolute data folder, and each entry carries its own absolute `dir`. It lists only directories that hold a `benchmark_config.toml`. A directory without one, which is what a Benchmark deleted during an evaluation leaves behind, is skipped. Each entry carries `status` (`draft` while the Skill is still building the Benchmark, `failed` when its calibration never finished, and `published` otherwise) and, when the manifest has them, the date `version` and the `origin` (`{kind, url?, ref?, path?, importedAt?}`, `kind` one of `builtin`, `manual`, `agent`, `git`, `zip`); a manifest written by an earlier release has neither. A Benchmark whose manifest cannot be used is listed under its directory name as `failed`, with `manifestError` (`{code, message}`; `code` is `benchmark_manifest_invalid` or `benchmark_id_mismatch`) and without `version` or `origin`. A manifest the filesystem cannot read fails the request.
- `POST /benchmarks` takes `{id, title, description?, runs?, cases: [{id, title, statement, rubric}]}` and answers 201 `{benchmark}`. The handler writes `benchmark_config.toml` (with the `id`, `status = "published"`, the day's first version and origin `manual`), a `scoreboard.yaml` with `evaluations: []`, and each case's `statement/README.md` (with the title as its heading) and `rubric/README.md`. Ids use the same characters as agent ids, and case ids start with `CASE-`. If the directory already exists, the route returns 409 `benchmark_exists`.
- `POST /benchmarks/archive` takes a zip of up to 14MB holding `benchmark_config.toml` and the `CASE-*` directories, at its root or inside exactly one top-level directory named by the manifest's `id`; a manifest at the root, with no directory to name it, must give its `id`. Anything else at the top level, `scoreboard.yaml` and `.jobs/` included, an entry starting with `.` there, a symbolic link, an entry name holding a control character or matching another but for letter case, a case without `statement/README.md` and `rubric/README.md`, a manifest the list would mark as unusable, or one past the limits the handler writes to (a title of 1 to 200 characters, a description of at most 2,000, at most 1,000 runs) is refused with 400 (`benchmark_archive_invalid`, `benchmark_case_invalid`, or the manifest's own code); a `status` other than `published` is 400 `benchmark_not_published`. Over 14MB, 5MB in one file or 20MB in all, it is 413 `benchmark_too_large`. The handler writes the cases as they are, the manifest with its `id`, the origin `{kind: "zip", imported_at}` and the package's own version (none when the package has none), and a `scoreboard.yaml` with `evaluations: []`. A request that names the repository folder the package was fetched from, `origin: {kind: "git", url, ref, path}` (an http(s) link, the 40-character commit it resolved to and the folder), gets the origin `git` with those fields and `imported_at` instead; any other `origin` is 400. An id that is taken returns 409 `benchmark_exists`, whose `details.benchmarkId` names it, unless `overwrite` is true, which replaces the whole directory, its scoreboard and `.jobs/` included. While `.jobs/` holds a trial without its `result.json`, or a Test Agent State packed for one (`*.agent-state.tar.gz`), an evaluation is still writing there, and an overwrite returns 409 `benchmark_busy` instead.
- `GET /benchmarks/:benchmarkId/archive` names the file `<id>-v<version>.zip` (`<id>.zip` for a Benchmark without a version) and packs `<id>/benchmark_config.toml` as it reads on disk with every `CASE-*` tree, leaving out the scoreboard, `.jobs/`, other entries starting with `.` and symbolic links; the zip imports back through `POST /benchmarks/archive` unchanged. Every entry carries the same fixed time, so exporting an unchanged Benchmark again gives the same bytes. A draft or failed Benchmark returns 409 `benchmark_not_published`; one whose manifest cannot be used, or is past the limits an import holds it to, returns 409 with the manifest's code; a missing one 404, and one past the import's size limits 413 `benchmark_too_large`.
- The file-content routes apply the same inline hardening as Workspace files; see [Workspace file responses](#workspace-file-responses).
- `POST /prompt` takes the fields of one of the workbench's forms, `kind` being `create`, `import`, `evaluate`, `optimize` or `ask`, with `language` `en` or `zh`, and sends nothing. `prompt` names the Benchmark's absolute folder; `skills` are the Skills to preselect, and `required` the ones the task cannot do without. The page starts the task itself, through `POST …/agents/:agentId/sessions` and `POST /api/sessions/:sessionId/tasks` (see [Session Creation and Directory Browsing](#session-creation-and-directory-browsing) and [Tasks and steering](#tasks-and-steering)). `GET /prompt` exists too, but a long request may not fit in a URL.
- `GET /tasks` lists only the records; where each conversation stands is read from `GET /api/sessions/:sessionId`.

## Organizations (company mode)

All paths below are under `/api/projects/:projectId/organizations`. While the server's company-mode switch is off, every route answers `404` `company_mode_off` (see [Company mode switch](#company-mode-switch)). Any Project member can read and write; only the Project owner deletes an organization. Pausing (`status: paused`) switches one off and keeps its conversations, employees, desks and tickets. For the files behind these routes, see [Company Mode](/company-mode).

| Method | Path | Description |
| --- | --- | --- |
| GET / POST | `/` | Lists organizations / creates one |
| GET / PATCH / DELETE | `/:orgId` | The organization's overview / changes its settings / deletes it (owner only) |
| GET | `/:orgId/chart` | The employee tree, with each employee's live state, desk and spend for the period, and the organization's budget warning and pause ratios |
| POST | `/:orgId/employees` | Hires an employee: an existing agent or a new one |
| PATCH / DELETE | `/:orgId/employees/:agentId` | Changes an employee / removes the employee from the organization |
| GET / POST | `/:orgId/employees/:agentId/desk` | The desk session, opened when missing / a renewed desk session |
| GET / PUT | `/:orgId/handbook` | The handbook index (`handbook/README.md`) |
| GET | `/:orgId/handbook/files` | The knowledge-base files, the index first |
| GET / PUT / DELETE | `/:orgId/handbook/files/<path>` | One document by relative path; the index cannot be deleted |
| GET | `/:orgId/file?path=<cited path>` | A file cited in the organization's messages, read-only: under the handbook, the shared workspace or an employee's workspace, never a Project config or an Agent vault |
| GET / POST | `/:orgId/calendar` | Every employee's events with their run state / creates an event |
| GET / PUT / DELETE | `/:orgId/calendar/:agentId/:name` | One event |
| GET / POST | `/:orgId/tickets` | The board by column, plus files that could not be parsed / creates a ticket |
| GET / PUT | `/:orgId/tickets/:ticketId` | Ticket detail / updates the ticket |
| POST | `/:orgId/tickets/:ticketId/move` | `{status, reason?}`; moving into `rejected` needs a reason |
| POST | `/:orgId/tickets/:ticketId/undo-move` | Takes a move of yours back: `status` is the column it came from, `movedAt` the `at` of its `history` entry. Answers `ticket` and `told`, the employees whose sweep had already listed the move. `409 ticket_changed` when that move is no longer the last thing written into the ticket |
| POST | `/:orgId/tickets/:ticketId/block` | `{reason, by?}`, where `by` is a ticket id or a principal; the ticket stays in its column |
| POST | `/:orgId/tickets/:ticketId/unblock` | Clears the block |
| POST | `/:orgId/tickets/:ticketId/progress` | `{text}`: appends one plain sentence to `## Progress` |
| POST | `/:orgId/tickets/:ticketId/start` | `{agentId?, message?, workspace?}` → 202 `{sessionId}`: starts a ticket session |
| POST | `/:orgId/tickets/:ticketId/attach` | `{sessionId}`: records an existing session as contributing |
| GET / POST | `/:orgId/channels` | The channels the caller may see, `default_channel` first / opens a channel |
| GET / PATCH | `/:orgId/channels/:channelId` | The channel and its members / renames it, changes `purpose`, sets `archived` |
| POST | `/:orgId/channels/:channelId/members` | `{principal}`: adds a member |
| DELETE | `/:orgId/channels/:channelId/members/:principal` | Removes a member |
| GET / POST | `/:orgId/channels/:channelId/messages` | A day's messages with the caller's unread and mention counts / sends a message |
| POST | `/:orgId/channels/:channelId/read` | `{upTo}`: the caller's read cursor in this channel |
| GET | `/:orgId/finance` | Spend per employee (own and cumulative along the reporting line) and per ticket (rolled up along `Parent`), the daily trend, alerts and the organization's budget warning and pause ratios; `?period=yyyy-mm` |
| GET | `/:orgId/sessions` | The organization's desk sessions, and its ticket sessions grouped by ticket. A desk whose Session has an enabled messaging binding carries its `messagingChannel`, as the Session's own row does |

### Caller identity

Write bodies may carry `agentId` and `sessionId`, the calling employee and the calling session, which the CLI fills in from `PENGUIN_AGENT_ID` and `PENGUIN_SESSION_ID`. The file then records the employee rather than the token's user: `agentId` wins when it names an employee, and the session decides otherwise. The channel reads and the member DELETE have no body, so they take the same pair as `?agentId=` / `?sessionId=`. The server honours both only on requests that carry the local API token; that is how an employee is answered as itself instead of as the signed-in person.

### Organizations

- `POST /` takes `{orgId, mission, name?, timezone?, workspace?, model?, ceoBudget?, language?}` and answers 201 with the organization detail. Creating an organization also creates the CEO agent and opens its desk with an initialization run. The route returns 409 when the id or the CEO's agent id is taken. The CEO's chart entry is written with `workspace: ceo`, a partition of the shared workspace like every other employee's.
- `ceoBudget` is the CEO's monthly budget in USD, written as the `budget` of the CEO's `org_chart.yaml` entry. It must not be negative and defaults to 100. Budgets are compared along the cumulative line, so this is the whole company's cap.
- `language` is `zh` or `en`, the working language of everything the organization writes. If omitted, it is detected from the mission.
- `GET /:orgId` returns the overview: settings, board counts, today's calendar, pending items, the all-hands channel's recent messages, `inbox` and alerts. The settings always carry the effective `language`, read from the mission when the file has none.
- `PATCH /:orgId` changes the name, mission, `status` (`active` / `paused`; pausing stops every automatic trigger), `approvalMode`, `timezone`, `language` and thresholds.
- `DELETE /:orgId` is owner only (a member gets 403). It moves the organization's directory to the Project's trash, `organizations/.trash/<orgId>-<time>/`, and moving it back restores it. With `?deleteAgents=1&agentIds=a,b`, where `agentIds` are the agents the caller's confirmation listed for deletion, each listed employee's agent, the CEO's included, is then deleted for good, exactly as `DELETE /api/projects/:projectId/agents/:agentId` deletes one. `deleteAgents=1` without `agentIds` is 400 and deletes nothing. The answer is 200 `{orgId, deletedAgents: [{agentId, deletion}], keptAgents: [{agentId, reason}], failedAgents: [{agentId, code, message}]}`. Every employee not deleted is kept with its `reason`: `builtin`; `employed_elsewhere` when another organization of the Project also employs it; `employment_unknown` for every employee while another organization's `org_chart.yaml` cannot be read, with those organizations named in the answer's `unreadableCharts` (`GET /agents` carries the same field beside its list); `not_confirmed` when it is not in `agentIds`, such as one hired after the confirmation was shown. A listed id that is no employee of this organization is ignored. An agent whose delete was refused, because another program holds its folder open or it was hired meanwhile, is listed in `failedAgents` with the error, and the others are still deleted. Without the flag the three lists are empty and every employee stays an agent.

An organization's and a channel's id proposals come from the Project-level route, `POST /api/projects/:projectId/suggest-id` with `kind: org` or `kind: channel`; see [Semantic id proposals](#semantic-id-proposals).

### Employees

- `POST /:orgId/employees` takes `{agentId}` for an existing agent or `{newAgent: {agentId, name?, description?, plugins?}}` for a new one, plus `title`, `reportsTo`, `workspace?`, `budget?`, `duties?` and `model?`.
- `workspace` defaults to a subdirectory named after the employee's agent id, because the root of the shared workspace holds the shared inputs and is nobody's desk. A relative `workspace` is normalized (`./hr` → `hr`) and created under the shared workspace. An absolute one must already exist. One that climbs out with `..` returns 400 `invalid_workspace`.
- `PATCH /:orgId/employees/:agentId` changes the title, manager, workspace (created and validated as on hire), budget (`null` clears it), duties and model.
- `DELETE /:orgId/employees/:agentId` removes the employee from the organization: its subordinates move up to its manager. The CEO cannot leave.

### Calendar

`POST /:orgId/calendar` takes `{agentId, name, prompt, enabled, startAt, period?, endAt?, title?}` and answers with the stored event plus advisory `warnings`, one line each:

- another employee's recurring event on the same start minute
- a second recurring event for the same employee with the same period
- a recurring event that starts at `now`

Warnings never block the write. `PUT /:orgId/calendar/:agentId/:name` answers the same way as the create, `warnings` included.

### Tickets

- `POST /:orgId/tickets` takes `{title, goal?, acceptanceCriteria?, body?, owner?, parent?, notify?, priority?, due?, slug?}`.
- `owner` is the one principal responsible: an employee (a bare agent id or `agent:<id>`) or a Project member (`user:<id>`). It defaults to the caller. When `notify` is absent, the owner becomes the whole `notify` list, but only if the owner is an employee, so a person is not @-mentioned about a ticket they own. Who filed the ticket is the `created` entry of its `history`.
- The id's slug comes from `slug` when given, which must be lowercase English words joined by hyphens (400 otherwise). Without `slug`, it comes from the title. A title that yields fewer than two words is passed to the Project's model, and if that also fails, 400 `slug_required` asks the caller to name the slug.
- `GET /:orgId/tickets/:ticketId` returns the frontmatter fields, the prose sections, `progress` as plain sentences, `history`, the contributing sessions, child tickets and the rolled-up cost.
- `PUT /:orgId/tickets/:ticketId` takes `{title?, owner?, parent?, notify?, priority?, due?, goal?, acceptanceCriteria?, result?}`. `owner` does not accept `null`: a ticket always has an owner, who can be replaced but not removed. `parent` and `due` accept `null` to clear them.
- `POST …/progress` records who wrote the sentence, and when, as a `progress` entry appended to `history`.

`POST /:orgId/tickets/:ticketId/start` starts a ticket session for an employee and records it in the ticket's `sessions` and `history`. It is the one route whose `agentId` is not an identity claim: it names the employee the session runs as. Who may start a session depends on the caller:

- A person may start a session on any ticket. `agentId` names the employee and defaults to the owner.
- A caller writing as an employee (a desk or ticket session sending its own `sessionId`) may start one only for a ticket it owns. For anyone else's ticket, or a ticket with no employee owner, it gets 403 `not_ticket_owner`.
- An owner may still pass `agentId` to bring a colleague onto its own ticket.

### Channels

- `GET /:orgId/channels` lists every channel the caller may see: all of them for a person, and the ones it belongs to for an employee.
- `POST /:orgId/channels` takes `{channelId, name?, purpose?}` and answers 201 with a channel whose only member is its creator; 409 when the id is taken.
- `PATCH /:orgId/channels/:channelId` can set `archived` only for people, and never on `default_channel`.
- `POST …/members` lets any member invite an `agent:<id>` employee or a `user:<id>` Project member. A person may add itself; an employee may not. Adding an existing member is a no-op that returns 201.
- `DELETE …/members/:principal` lets anyone remove itself, and a person remove anyone; an employee can only remove itself. Removing a non-member is a no-op that returns 204.
- `GET …/messages` takes `?date=yyyy-mm-dd`, which defaults to today in the organization's timezone. `POST …/messages` sends `{text, refs?}`; mentions are resolved from the text and must all be channel members.

A `system` line carries a `notice` beside its English `text`: a `kind` and string `params`, so a client can render the sentence in the reader's language. Lines written before this field existed have none. `kind` is one of `employee_joined`, `employee_left`, `channel_created`, `channel_archived`, `channel_unarchived`, `channel_joined`, `channel_invited`, `channel_left`, `channel_removed`, `budget_warned` and `budget_paused`, or one of the legacy `ticket_blocked`, `ticket_done` and `ticket_rejected`. Nothing writes the legacy kinds any more; they remain so that lines already on disk still render.

Channel errors:

| Code | Status | Meaning |
| --- | --- | --- |
| `channel_not_found` | 404 | The channel does not exist; also returned for an id no channel could have |
| `channel_exists` | 409 | The channel id is taken |
| `channel_archived` | 409 | The channel is archived and takes no writes until it is unarchived |
| `not_a_member` | 403 | Reading, posting or inviting without membership, or an employee attempting a people-only action |
| `all_hands_immutable` | 400 | Archiving `default_channel` or editing its membership |
| `mention_not_member` | 400 | The message mentions principals that are not channel members; nothing is written |
| `invalid_principal` | 400 | The principal is malformed |

### Events and triggers

Company mode publishes `org_run`, `org_channel`, `org_ticket` and `org_budget` on the user event stream `GET /api/events`; see [Streaming (SSE)](#streaming-sse).

Only three things drive a desk session: a calendar event, an `@`-mention in a channel, and a person talking to it. The CEO's initialization run at creation is the one exception.

A ticket write starts no run. `move`, `block`, `unblock` and an owner change through `PUT /:orgId/tickets/:ticketId` are recorded in the ticket file and published as an `org_ticket` event, and they are queued for the employees they concern. Each employee's next calendar event lists them in its body under `## Since your last sweep`, one line per change. The queue survives a paused organization or employee and is delivered by the sweep that eventually fires. An employee that leaves takes its undelivered lines with it.

## Session Creation and Directory Browsing

The paths below omit the `/api/projects/:projectId` prefix.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/agents/:agentId/sessions` | Lists the agent's Sessions with their run state, whichever client created them, unless `excludeOrg=1` asks for the user's own rows only |
| POST | `/agents/:agentId/sessions` | Creates a Session: `{modelId?, provider?, workspace?, approvalMode?, sandbox?, noLooserThan?, messageKey?, client?, source?}` → 201 `{session}` |
| GET / POST | `/sessions/archive` | Counts / archives the `active` Sessions of one Workspace (see below) |
| GET | `/dirs?path=` | Server-side directory browser behind the Workspace picker |
| POST | `/dirs/access` | Desktop app: has the shell read a folder macOS refused, in the app's own name, so that macOS asks the user: `{path}` → `{granted, packaged}` |
| GET | `/dir-skills?path=` | The Skills a directory carries, for importing them into a new agent |
| GET | `/workspace-files?workspace=&path=` | The **Files** panel on a directory no Session addresses yet (see below) |
| GET / PUT / DELETE | `/workspace-files/content?workspace=&path=` | Reads, writes or deletes a file of that directory |
| POST | `/workspace-files/create?workspace=` / `/workspace-files/move?workspace=` | Creates a file or folder (403 `dir_write_denied` where the server may not write) / moves one |
| GET | `/workspace-files/search?workspace=&q=` | Searches that directory by entry name |
| POST | `/workspace-files/reveal?workspace=&path=` | Shows the file in the machine's own file manager |

- The Session list accepts optional query parameters. `limit` and `offset` page the list (`offset` requires `limit`). `category` (`active` or `archived`; `background` is a 400) filters it before paging, and `workspaceGroup` filters it to one Workspace. `counts=1` adds `counts` (totals per category over the whole list, whatever the page), `workspaceCounts` (the same totals per Workspace path), `workspaceLatest` (when each Workspace's newest Session was created), `workspaceLatestActive` (when an `active` Session of each Workspace was last active) and `archivedAtWork` (the user's own `archived` Sessions with a run going on, whatever the category or the page: archiving stops no work, and what they ask still waits for the user). Without paging parameters, the full list is returned.
- `order` picks the list's order: `created` (the default) is newest creation first; `activity` is most recent `lastActiveAt` first, equal stamps by `sessionId` descending, both compared by code point rather than by locale. Under `order=activity`, `before=<lastActiveAt>,<sessionId>` with `limit` pages by cursor instead of offset: it returns the rows strictly below that key, typically the last row the client already shows. A Session that becomes active between two pages moves above the cursor, so it is not served again and no other row goes missing. `before` without `order=activity`, together with `offset`, without `limit`, or not a date and a valid id split at the first comma is a 400.
- `excludeOrg=1` leaves an organization's desk, ticket and subagent Sessions out of the page and out of the `counts=1` totals together, which is what development mode's list asks for. Any other value is a 400.
- `GET /sessions/archive?workspaceGroup=` says what archiving a Workspace would archive now, across agents: `{count, running, waiting, asOf}`, where `running` counts the Sessions at work and `waiting` those that wait for an approval. `POST /sessions/archive` with `{workspaceGroup, until?}` archives them and answers `{done, kept?}`; it stops no run. With the count's `asOf` as `until`, a Session created or unarchived since then is left alone, and `kept` lists its id. Without `until`, everything `active` is archived.
- On creation, `modelId` and `provider` go together: send the complete pair to pick a model, or omit both to use the Project's default model. Sending only one is a 400.
- An explicit `workspace` must be an existing directory; it is never created. When omitted, the Workspace is a temporary one created automatically. Without `approvalMode`, the Session takes the Project's [default approval mode](/configuration#new-chat-defaults), then the default sandbox preset's while the sandbox is on, then `allow-all`. `noLooserThan` (`{approvalMode?, sandbox?: {mode?, network?}}`) says what the sender was shown: the Session starts with that or stricter, even when the defaults have become looser since. `shownApprovalMode` is the older name of `noLooserThan.approvalMode`; it is ignored beside an `approvalMode`.
- `client` is a provenance hint stored on the row: `"cli"` from the CLI, `"web"` by default. The server itself writes `"org"` on an organization's desk and ticket sessions and `"api"` on a Session an Agent API run created, and a client can send neither. `excludeOrg` reads it to drop the `org` rows, and the Agent API continues only `api` Sessions; see [Agent API](/agent-api#conversations). An `"org"` row whose Trace records no `source` (written by an older release, or not run yet) reads as a `company` Session.
- A Session's `source` says what kind of conversation it is (see [session_meta](/amsp-records#sessionmeta)), and together with the user's archive marks it decides the Session's category. A `subagent` or `company` Session is in no category, whatever its marks, so a request with `category`, `workspaceGroup` or `counts=1` leaves it out of the page and every total; only the plain list serves it. Any other Session is `archived` when the user archived it, or when its source is `api`, `schedule`, `cli` or `workbench` and the user has not unarchived it; otherwise it is `active`. Unarchiving sets a keep mark that later runs never clear, so a program's Session the user unarchived stays `active` until it is archived again. The rule is applied on every read and rewrites nothing on disk; `archived` on the Session info is its answer. A row whose Trace head has not been read yet carries no `source` and counts as `active`.
- On creation, `source` accepts only `"cli"`, which `penguin run` sends. Every other source is the server's own to write, and omitting it creates a `user` Session. The retired `"benchmark"` is still accepted, as `"cli"`.
- `GET /dirs` starts at the home directory when `path` is omitted; an explicit `path` must be absolute. It answers `{path, parent, entries, platform}`: every entry carries its `kind` (`dir` or `file`) and `mtime`, and on Windows an entry the system hides (the hidden attribute: `AppData`, `NTUSER.DAT`) carries `hidden: true`. A bare drive such as `D:` is taken as its root `D:\`. The home request with `places=1` adds what the picker's sidebar shows: `standardFolders` (Desktop, Documents, Downloads and Pictures as the machine resolves them — Windows known folders, Linux XDG user directories — omitted when they could not be read) and `locations` (Windows drives, macOS volumes, the Linux root and its mounts under `/media`, `/run/media` and `/mnt`, each with its `kind` and, when it has one, its `label`). A directory the server may not read answers `403 dir_permission_denied` rather than an empty list — on macOS that is usually a Files and Folders permission the user has not granted.
- `POST /dirs/access` is the Workspace picker's **Allow access** in the desktop app. macOS asks about Desktop, Documents and Downloads only on behalf of the app it holds responsible for the read, so the desktop shell's main process reads the absolute `path` once, and the answer waits for the user. `granted` says whether the read succeeded (always `true` off macOS, where nothing is read). `packaged` is `false` for a development instance started from a terminal, whose reads macOS charges to that terminal. The route returns `400` `dir_not_absolute` for a path that is not absolute, `503` `shell_unreachable` when the server has no desktop shell to ask, and `504` `timeout` when the shell has not answered within 120 seconds. Only the desktop app's own window may call it; any other session gets `403` `desktop_shell_only`.
- `GET /dir-skills` reads only `<path>/.agents/skills` and `<path>/.claude/skills` of an absolute `path`, and answers `{path, skills}`. A directory without Skills answers with an empty list. See `POST /agents` under [Agents](#agents).
- `/workspace-files` runs the operations of [Workspace files](#workspace-files) on a directory named by its absolute path in `workspace`, for the pages that have no Session yet: the new-chat page's chosen folder, and a sidebar Workspace group's **Browse files**. The answers are the Session routes' own. The caller needs access to the Project, the same access that lets it create a Session in that directory, and `workspace` must be an existing directory, as when a Session is created there (400 `workspace_not_found` otherwise). Every `path` is confined to it as for a Session. There is no preview redirect, because preview tokens name a Session: HTML from a directory previews with `preview=1` in the same-origin sandbox. A directory on another machine is reached through that machine's `/server/<machineId>` proxy.

## Usage and Traces (Agent Level)

The paths below omit the `/api/projects/:projectId` prefix.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/usage` | Usage statistics |
| GET | `/usage/model-totals` | Lifetime Token total per model; takes no filters |
| GET | `/usage/errors` | One page of the error detail table, newest first: → `{items, total, rows}` |
| DELETE | `/usage/errors` | Empties the error table for the current filter: → `{deleted}` (Project owner only) |
| GET | `/agents/:agentId/traces` | Trace files as a date → Session drill-down |
| GET | `/agents/:agentId/traces/:sessionId/:index` | Reads Trace events (`offset` / `limit` pagination, served from a per-file line index) |
| GET | `/agents/:agentId/traces/:sessionId/:index/analysis` | Trace performance analysis |
| GET | `/agents/:agentId/traces/:sessionId/:index/download` | Downloads the raw Trace file (JSONL attachment) |
| POST | `/agents/:agentId/traces/import` | Imports a Trace file as a Session on the Project's approval mode: `{dataBase64}` → `{sessionId, index, date}` |

`GET /usage` takes these query parameters:

| Parameter | Description |
| --- | --- |
| `from`, `to` | Date range, as `yyyy-mm-dd` |
| `fromTs`, `toTs` | ISO timestamps bounding a trailing window. Given together; required for `minute` |
| `groupBy` | `date`, `agent`, `model` or `session`; default `date` |
| `granularity` | Time-series precision: `minute`, `hour`, `day`, `week` or `month`; default `day`. Combinations of range and precision that would be too large are rejected |
| `agentId`, `provider`, `modelId` | Filters |

- `GET /usage/errors` takes `offset`, `limit`, the same `from` / `to` / `fromTs` / `toTs` / `agentId` filter, and an optional `kind` (`unexpected` or `expected`).
- The error table folds the records of one day that share a source, code, kind and message into one row, with its `count`, its latest time `ts` and its first time `firstTs`. `offset`, `limit` and `rows` count those rows; `total` and the dashboard's summary figures count records. `GET /usage` and `GET /usage/errors` take an optional `utcOffsetMinutes`, the reader's offset east of UTC (−840 to 840), which decides the day; without it the day is the server's own.
- `DELETE /usage/errors` takes the same filter as the reads, `from` / `to` / `fromTs` / `toTs` / `agentId`, but no `kind`, because the panel offers no such control. `from` and `to` are both required here (400 otherwise), because an open bound would clear the whole history rather than a filtered part. The clear reaches exactly what the caller's reads reach: an admin's clear also removes the unattributed rows that only an admin's read shows, and a member's clear never does.
- `GET /agents/:agentId/traces` also accepts `limit` and `offset` for paging, and `category` (which requires `limit`) to list one category of Sessions. The paged listing uses the same two categories as the Session list and leaves out `subagent` and `company` Sessions, which are in no category; the full drill-down without `limit` lists every Trace.
- Any member can download a Trace. Import is owner only, like overwriting an agent from a package, and capped at 14MB. The imported file must be valid Trace JSONL whose first record is a `session_meta` with a filename-safe `session_id`. A session id the agent already has is rejected (409 `trace_session_exists`), so an imported file always becomes index 001 of a new Session, stored in the local date directory of its first record's timestamp.

## Session-Level Endpoints

The paths below omit the `/api/sessions/:sessionId` prefix. For the storage model behind Sessions and Traces, see [Sessions and Traces](/sessions-and-traces).

Two conventions apply to every route here. A Session the caller cannot access returns `404` `session_not_found`, so its existence is never revealed — except to an admin, who is answered `403` `session_forbidden`: a hub reads its machines as their admin and must not take a refusal for a deletion. And only one Task or compaction runs in a Session at a time: a conflicting request returns 409 (`task_in_progress` / `compacting`).

### Session and history

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | Session info |
| PATCH | `/` | Updates the Session: `{approvalMode?, sandbox?, thinkingLevel?, archived?, title?}` |
| DELETE | `/` | Deletes the Session, with its Traces, scratch files and subagent Sessions |
| GET | `/messages` | The record history, in full or as a window of Tasks |
| GET | `/trace-image?file=&ordinal=[&i=]` or `?name=` | One image of a Trace record, as a windowed `/messages` page references it; or, by `name`, a user image the Session saved to its scratchpad |
| GET | `/stream-image/:digest` | One image a record on `/stream` links to, named by the SHA-256 of its data URL |
| GET | `/history-lines` | The machine leg of a history stream: a window's envelope and layout, then the Trace lines the caller lacks |
| GET | `/trace-body?ref=` | One value a history window folded, whole (stream) |
| POST | `/fork` | Forks an idle Session after a completed assistant reply: `{position: {fileIndex, ordinal}, atMs?}` → `{session}` |
| GET | `/stream` | The SSE event stream; see [Streaming (SSE)](#streaming-sse) |
| GET | `/amsp` | The Session's AMSP stream: its records and `ping`, without the server events `/stream` adds |
| GET | `/approvals[?wait=]` | The tool calls waiting for a decision: `{approvals: [{tool_call, origin?}]}` |
| GET | `/context` | What the current model context is made of, and where compaction will start |
| GET | `/goal` | The Session's most recent goal run |

- `GET /` returns the Session's info. Unlike the list rows, the single-Session response also carries `tracePath`, the absolute path of the latest Trace file. `orgId` marks a Session that company mode's caches own (a desk session, or a session contributing to one of that organization's tickets); it is absent on every ordinary Session, and the list route sets it too.
- `PATCH /` checks every field before it writes any, the `sandbox` pick (`{mode?, network?}`) included: a non-admin's pick wider than the server's sandbox settings is `403` `sandbox_forbidden`, a level no backend here can enforce `400` `sandbox_unsupported`, and a refused request stores nothing — not its `approvalMode` or `title` either. The Session's `sandbox` view marks each row of its `presets` that is wider than the server's settings with `aboveCeiling: true` (response-only), by the same comparison: a non-admin's pick of such a row is refused. A subagent's Session answers with the mode it runs under, which is never looser than its parent's: an `approvalMode` looser than that is `409` `approval_follows_parent`, and the mode is changed on the parent instead.
- `PATCH /` with `title` sets a manual title, which the auto-generated title never replaces. Runs of whitespace, newlines and tabs included, are stored as one space, and the result must be 1–120 characters. A control character or a bidirectional embedding, override or isolate (U+202A–U+202E, U+2066–U+2069) in it is `400` `invalid_title`.
- `PATCH /` with `thinkingLevel` pins the level on this Session durably, from its very next LLM request. The thinking level is soft-limited: it can change mid-context, at the cost of the provider's cached context, which is why the level picker advises compacting first. The pinned level comes back as `SessionInfo.thinkingLevel`; when that is absent, no level was ever pinned and the agent config applies.
- `PATCH /` with `archived: true` archives the Session, and `archived: false` unarchives it and keeps it in the sidebar: a Session a program opened then lists as `active` through its later runs, until it is archived again. Either is announced as `session_archived`. A `subagent` or `company` Session is in no list, so `archived` on one is `409` `session_not_listed`. Running, resuming, scheduling into or messaging an archived Session works as usual and leaves it archived.
- `DELETE /` aborts a running Task first, then removes the Session's Trace files, scratch files, index row and messaging binding. The subagent Sessions it spawned, found from the `subagent` records in its Trace, are deleted the same way. Each deleted Session is announced as `session_deleted`.
- `GET /messages` without parameters returns the full record history. `tailLimit=n` reads the newest n Task-aligned units instead, and `before=<cursor>&limit=n` reads the n units before a cursor. The two forms are exclusive, `n` is between 1 and 1000, and `limit` defaults to 200. A window also stays within 4 MiB of serialized messages, the subagent records it expands included: it stops before the unit that would pass that, so it can hold fewer units than asked for and still carry a `before` cursor. A unit that passes 4 MiB on its own is cut between steps, at a `request_begin` that carries the previous request's tool outputs, so a call and its output never part; the window then starts partway into that Task and carries `taskStartedAt`, when the Task began. A subagent pointer is expanded only when the child's whole subtree still fits; otherwise the `subagent` record stays and the child's tokens count in `prior.subagentTokens`. The parameterless full read stops at 256 MiB and answers `413` `history_too_large`, as the `history` stream does in its `error` event. The bundled Web App opens a conversation on its latest 20 turns and loads 20 more each time you scroll to the top. A windowed response carries `page`, with the cursor for the next page (`before`), the number of turns before the window (`earlierTurns`), the number of Tasks it holds as it was cut (`units`: a prompt with its images is one, and a page that pages until it has N Tasks counts what `tailLimit` counts), the cumulative stats before it (`prior`), and the model of the context the window starts in (`contextModel`): a Session can switch models between contexts, and a window that starts partway into one does not hold the `session_meta` that names its model. While a Task runs, the response also carries `live`, and `live=run` asks for its run form; see [The live field on GET /messages](#the-live-field-on-get-messages).
- A windowed page serves images by reference. In each record that carries a `tracePosition`, a PNG, JPEG, GIF or WebP `data:` URL, whether a user's `image_url` or an entry of a tool output's `images`, and a user `image_url` recorded as `penguin-file:<name>` (a file in the Session scratchpad) are replaced by `/api/sessions/:sessionId/trace-image?file=<fileIndex>&ordinal=<ordinal>`, with `&i=<k>` for the k-th entry of `images`. That route answers the decoded image with its own type, `Cache-Control: private, max-age=31536000, immutable` and `X-Content-Type-Options: nosniff`. For a `penguin-file:` record it reads the file from the Session's own scratchpad and serves it only when the file stays inside that directory (no traversal, no symlink out) and its bytes are one of those four types. It returns 404 `trace_image_not_found` when the record holds no such image or the file is gone, and 400 for a missing or malformed parameter. Subagent messages, other image types and the full read keep their values as recorded. `trace-image?name=<file name>` serves a user image the Session saved to its scratchpad by its file name, with the same containment and types, `Cache-Control: private, no-cache`, 404 for a name that is not a bare file name or names nothing servable, and 400 when `file`, `ordinal` or `i` come with it. The Agent API gives this form wherever it hands out such an image without a Trace position: its full read, `live`, and its stream frames (the `GET /amsp` stream here included).
- `GET /stream-image/:digest` answers an image that `/stream` wrote as a link (see [Wire Format](#wire-format)), with the same type, cache and `nosniff` headers as `trace-image`. The digest is the lowercase hex SHA-256 of the image's `data:` URL. The Session's channel holds up to 16 MiB of these images and answers from memory; for an image it has let go, the route reads the record's Trace, found by the record's timestamp. A digest the channel never linked answers 404 `stream_image_not_found`, as does an image whose Trace keeps no inline copy (a user's input image, which the Trace records as a `penguin-file:` reference to the Session scratchpad; the chat draws it from its `[attached image: …]` line instead). The links last as long as the channel: once it is reclaimed (idle, no subscriber, 30 minutes) or the server restarts, they answer 404, and a stream resumed from before then is told `resync_required`.
- `GET /history-lines` is what a hub reads a Session on a connected machine through (it calls it over its API socket; any server answers it for its own Sessions). It takes exactly one of `tailLimit=n`, `before=<cursor>&limit=n`, `full=1`, `body=<ref>` or `fill=only[&file=<key>]`, plus `budget=<bytes>` (the window's byte budget, measured with images by reference, bodies folded and the subagent records the window expands counted), `fill=1` (after the window, send every other line of the Session) and `have=` (base64url JSON: per Trace file its inode and device as decimal strings, its birth time, every range `[lo, hi)` the caller holds with the hashes of its edges, and a line held in part). The stream begins and beats before anything is read. It sends `window` (the envelope `/messages` answers beside the records, the Session's and its subagents' Trace files, the window's layout over them, heavy records as stubs, the totals of each phase) — or, when that is larger than one frame, `window-part` pieces whose texts join to it — then `lines` and `part` (whole lines only, newest segment first, a line longer than a frame in parts that name their line's first byte), `ready`, the rest of any line held in part (before `ready` only when it is a light line of the window), the heavy lines and the fill, then `done`. No event carries more than 32 KiB of text. A file is the one the caller copied while its inode is the same and, where both sides know one, its birth time (the device is never compared, and a birth time equal to the change time counts as unknown); a file that is not, or whose size, range edges, ordinals or anchors do not match, is marked `reset` and sent again from scratch; a held partial line that does not match is just sent whole. A stream that cannot be served once begun — a `body` ref into no line of this Session — ends with an `error` event. A server older than this route answers it over the socket with `421` `not_on_socket`. An admin without access to the Session — the identity a hub reads its machines as — is answered `403` `session_forbidden` here and on `trace-body`, so a refusal never reads as a deletion; anyone else without access gets `404` `session_not_found`, as on every Session route.
- `GET /trace-body?ref=` streams one value a history window folded (a tool output, an image, a long tool-call argument or a thinking block over 16 KiB, named by an `elided` entry's `ref`) as `progress`, `part` (`{windowId, offset, text, last}`) and `done`. A ref authorises nothing by itself: it is answered only when its Agent and Session are ids, and its Session is this Session or one of the subagent Sessions this Session's history expands; the line is read from the file this Session's own index leads to. Anything else is 404 `trace_body_not_found`.
- `GET /context` returns the parts the current model context is made of, plus `compactionThreshold`: the context size, in tokens, at which the Session's next request starts compaction. That threshold is the agent's `compaction.max_context_length`, capped by the room the model's context window leaves. It is `null` when compaction is disabled, when the agent's config cannot be read, or when the threshold is not below the window. The route reads the newest Trace file on every call, so the figures are a snapshot rather than a live counter.
- `GET /goal` returns `{goal}`, which is `null` if the Session never ran a goal, or otherwise `{objective, status, budget, used, rounds}`. `status` is `active`, `complete`, `blocked`, `budget_limited` or `aborted`, and a `budget` of -1 means unlimited. A goal lives only inside its run, so a goal that still reads as active while the Session is not running is reported as `aborted`. See [Goal mode](/goal-mode).
- `GET /amsp` serves the Agent API's Session stream, the same handler as `GET /api/amsp/v1/sessions/:sessionId/stream`, to a signed-in reader or the local API token: each record with its `id:`, and `event: ping` at once and every 20 seconds. A `Last-Event-ID` (or `lastEventId`) that has left the buffer is answered `409` `resync_required` before any stream opens. It writes no `server_event`, no initial `task_state` snapshot and no replayed `approval_request`. See [The Session stream](/amsp#the-session-stream).
- `GET /approvals` is the Agent API's approvals resource, the same handler as `GET /api/amsp/v1/sessions/:sessionId/approvals`: each call's `tool_call` payload, with `origin` for a subagent's call and `outside` for paths that lead outside the workspace. With `wait=<seconds>`, clamped to 1–60, an empty answer is held until a call waits or the time runs out; a `wait` that is not a whole number is 400. Answer through `POST /approvals/:toolCallId`. See [Approvals](/amsp#approvals).

### The `live` field on GET /messages

The Trace stores only complete messages, and streaming `partial_*` messages never reach disk, so history alone cannot show a message that is still streaming. While the Session is running or compacting, the messages response therefore also carries the in-progress stream tail:

```ts
interface MessagesResponse {
  messages: (AmspRecord & { tracePosition?: { fileIndex: number; ordinal: number } })[];
  live?: {
    // The Session channel's most recently assigned SSE event id (`<epoch>-<seq>`):
    // every event published up to and including this id is already reflected in `fragments`.
    cursor: string;
    // One synthetic `partial_* start` AmspRecord per open streaming fragment, whose
    // payload carries the full accumulated content so far (text/thinking prefix,
    // tool-call name + accumulated arguments, tool-output prefix + images), with the
    // original `origin` chain preserved (subagent fragments included).
    fragments: AmspRecord[];
  };
}
```

`cursor` and `fragments` are captured together, atomically, before the Trace read starts. A client that connects to the stream first (see [Recommended Client Pattern](#recommended-client-pattern)) applies them after the history: when the cursor's epoch matches the epoch of the SSE events it has buffered, it drops every buffered partial event with a seq at or below the cursor, since `fragments` already contains that content. It then feeds `fragments` through its normal reducer and replays the rest of the buffer. The cursor never drops buffered complete messages; the usual overlap deduplication decides those. `live` is omitted while the Session is idle.

#### The run form: `live=run`

A client that shows a run under way the way it was streamed, such as the CLI's `chat`, adds `live=run` to a full or tail read. `live` is then attached whether or not the Session is running, with two more fields captured in the same tick as `cursor`:

```ts
interface RunFormLive {
  cursor: string;
  fragments: AmspRecord[];
  // The Session's status at the cursor.
  status: "idle" | "running" | "compacting";
  // The current run's records (one Task with the Tasks a stop hook or a goal loop continues
  // it with, or one compaction outside a Task) in publish order: each streamed fragment's
  // deltas folded into its `partial_* start`, its `stop` and complete message as published.
  // Empty while idle.
  records: AmspRecord[];
  // How many of the run's oldest records the server no longer holds (it keeps 8 MiB per run);
  // absent when none.
  omitted?: number;
}
```

`messages` then ends before the current run's first record, so the run appears once, in `records`; a window that begins inside the run holds none of it. While a run is under way, no held input is appended, since the run's records carry it. A run that begins while the read is in flight is cut at its first record as well, and its records arrive on the stream. The client subscribes first, reads second, and renders `messages`, then `records`, then the stream's events. Within the cursor's epoch it drops every record event and `task_state` with a seq at or below the cursor, because `messages`, `records` and `status` hold their content, and handles every other server event, approval requests included, as usual. No overlap deduplication is needed. A `before` page ignores `live=run`, and a server that predates the run form answers without `status`.

### Forks

`tracePosition` is metadata of the history response, not part of the persisted record envelope. The Web App sends the immutable position of the reply's final assistant record to `/fork`, and the server checks that this record closes a completed Task. `atMs`, the record's `timestamp` in milliseconds, makes sure that it is still the same record: another one is refused as `invalid_fork_position`, and the Web App then looks the reply up in the history.

A fork clones the retained Trace files and snapshots the source scratchpad under the new Session id, rewriting the local attachment markers the system generated, so the fork keeps working if either Session is deleted later. Forks made from any reply of the same source Session share one persistent title sequence that does not depend on the interface language (`Source title (1)`, `Source title (2)`), and deleting an older fork does not free its number. A source Session that is running or compacting returns 409.

### Tasks and steering

| Method | Path | Description |
| --- | --- | --- |
| POST | `/tasks` | Starts a Task: `{input: TaskInputPart[], queueIfBusy?, interrupt?, steerIfBusy?, goal?, promptHooks?, noLooserThan?, messageKey?}` → 202 |
| POST | `/steer` | Queues a steering message for the running Task: `{text, images?, audio?, noLooserThan?, messageKey?}` → 202 |
| DELETE | `/steer/:steerId` | Recalls a steering message that has not been delivered yet |
| GET | `/steer/:steerId` | Reads a message that no run delivered |
| DELETE | `/follow-ups/:followUpId` | Recalls a queued follow-up Task |
| POST | `/interrupt` | Sends one waiting message now: `{followUpId}` or `{steerId}` → 202 |
| POST | `/approvals/:toolCallId` | Approval decision: `{decision, id?}`, `allow` or `deny`, and the `id` of the question → 204 |
| POST | `/tool-calls/:toolCallId/background` | Moves one executing tool call to the background → 204 |
| POST | `/subagents/:childSessionId/message` | Sends a message to one subagent child: `{text, noLooserThan?, messageKey?}` → `{outcome}` |
| POST | `/subagents/:childSessionId/abort` | Stops one subagent child's current run |
| GET | `/sent/:messageKey` | Whether the message sent under a key was taken → `{taken?, keptMs}` |
| POST | `/abort` | Interrupts the current Task: 202 when triggered, 204 when idle |
| POST | `/retry-now` | Skips the reconnect countdown: → 200 `{skipped}` |
| POST | `/retry` | Retries a failed run by resending the failed turn's input: 202 |
| POST | `/compact` | Starts context compaction: 202 |
| POST | `/switch-model` | Switches this Session's model in place: 202, or 200 with the updated Session when the Session never ran |

- `POST /tasks` answers `{sessionId, queued?, steered?}`. With `queueIfBusy`, a busy Session holds the input as a follow-up (`queued: true`) and starts it as an ordinary next Task once the Session is idle; `task_state` events report the number queued. `file` input parts are written to the Session scratchpad and handed to the model as `[attached file: <path>]` lines (see [Request bodies](#request-bodies)).
- `POST /tasks` with `interrupt: true` stops a busy Session's run and sends the input right after the turn it cut. The input goes to the head of the follow-up queue (behind earlier interrupts; the queue's cap still applies), the run is aborted as `POST /abort` aborts it, and the input starts first once the run settles (`queued: true`); follow-ups queued before it start after it. Whatever the cut turn had produced is sent ahead of it, so the committed history is unchanged. Steering not yet delivered is handed back as it is on `POST /abort` (`returnedSteering`). Until it starts, the entry is listed in `pendingFollowUps` with `interrupt: true` and can be recalled. An idle Session just starts the Task. Combining it with `queueIfBusy` or `goal` returns 400.
- `POST /tasks` with `steerIfBusy: true` is one request whatever the Session is doing, decided under the Session lock. An idle Session starts the Task. A running Task takes the input as steering, as `POST /steer` gives it, with the same mirror, recall and hand-back, and `file` parts riding as `[attached file: <path>]` lines; the answer is `{sessionId, queued: false, steered: true}`. A compaction, which has no Task to steer, or a run already settling queues the input as `queueIfBusy` does (`queued: true`). Combining it with `interrupt` or `goal` returns 400; `queueIfBusy` alongside it changes nothing.
- `POST /tasks` with `goal: {budget?}` starts a goal loop instead. It returns 409 `goal_plugin_not_installed` unless the `goal` plugin is installed on the agent. If the plugin's start hook fails (its script errors or times out, or the sandbox refuses to run it), it returns 409 `goal_start_failed` with the reason, and no task is started. The objective is the input's text, with any leading marker blocks removed, so the input must carry non-empty text (400 otherwise): an image alone states no objective. Images and `audio` parts are sent in round 1 as ordinary input, and later rounds re-inject only the objective text. `file` parts are refused with 400, because nothing carries them into the objective that every round re-injects. See [Goal mode](/goal-mode).
- `POST /tasks` with `promptHooks: [name, …]` carries the composer's switches. For each named hook package, in order, the Server runs its `"trigger": "host"` `user_prompt` command on the user's words and sends the context right behind the message, stamped `sender: "harness"`. The commands run when the request is accepted, so a queued or interrupting input waits with its contexts, while its queue line and recall stay the user's own; an input that becomes steering runs none. A package the agent does not have, or that declares no such command, returns 409 `prompt_hook_not_installed`; a command that fails returns 409 `prompt_hook_failed` with the reason. Neither starts or queues anything. Combining it with `goal` returns 400.
- `noLooserThan` (`{approvalMode?, sandbox?: {mode?, network?}}`) on `POST /tasks`, `POST /steer` and a subagent's message says what the sender was shown of the Session's permission. The Session is made as strict as that before the message reaches a run, and stays so; it is never loosened. For a subagent's message, that is the Session in the path, which the child runs under. A level this server cannot enforce returns 400 `sandbox_unsupported`, and the message goes nowhere.
- `messageKey` on the same three requests names the message, with 1 to 128 letters, digits, `.`, `_` or `-` that the sender chooses. The server takes a message once: when the same user sends it again under its key, to this Session or another, nothing starts and the first answer comes back. A refused message frees its key. On `POST /agents/:agentId/sessions` it names the first message the Session is made for: the same request again returns that Session, as long as it exists.
- `GET /sent/:messageKey` is for a sender whose request got no answer. `taken` is what the message was answered with, and one that is still being taken in is waited for. Without `taken`, no message came under that key in the last `keptMs` milliseconds. Keys are kept in memory, so they end with the server process, except that a message no run has recorded yet is still found after a restart. It does not cover messages to subagents.
- `POST /steer` delivers the message between turns as a standalone `[user_steering]` user message, with its images and audio clips right after it. `audio` is a list of data URLs under the same rules as an `audio` input part (see [Request bodies](#request-bodies)). Any field can carry the message on its own, but a request with none returns 400. It returns 409 `not_running` when no Task is in progress.
- `DELETE /steer/:steerId` takes an id from `pendingSteering` in `task_state` and withdraws that message from the queue. It answers 200 with the original content, `{text, images, audio?, files}`, so the composer can restore it for editing: audio clips come back as their data URLs, files are read back from the scratchpad as data URLs, and their copies on disk are deleted. Once the message was delivered to the model, it returns 409 `not_pending`. An id from `returnedSteering` works the same way.
- `GET /steer/:steerId` takes an id from `returnedSteering`, which names to each reader the messages they sent themselves, answers with the same content and leaves the message where it is. The message box reads a message this way first, and has it deleted once it holds it, so a page that closes in between loses nothing. `DELETE /steer/:steerId?read=1` answers 204 without the content. A page gives a name with `?page=<name>`, one for all windows of a browser. For three minutes after it read the message, a request under any other name gets 409 `being_taken`, so a conversation that is open on two devices has the message in one box only.
- `DELETE /follow-ups/:followUpId` takes an id from `pendingFollowUps` in `task_state` and removes that follow-up before it starts. It answers 200 with the original content, `{text, images, audio?, files}`, which every queued follow-up carries however it was queued. It returns 409 `follow_up_started` once the follow-up has started or when the id is unknown.
- `POST /interrupt` does what `interrupt: true` does for one message already waiting: the queued follow-up `followUpId` names, which keeps its id, or the undelivered steering message `steerId` names. The body names exactly one of them (400 otherwise). It returns 409 `follow_up_started` when the follow-up has already started, and 409 `not_pending` when the steering message already reached the model.
- `POST /tool-calls/:toolCallId/background` hands one executing tool call back as a background task, so the turn can close and the conversation can continue. The call ends as `completed` with its `process_id` or `subagent_id`, nothing is killed, and the result arrives later as the usual background-task notice. It returns 404 `tool_call_not_found` when nothing with that id is executing (the id is unknown, the call already finished, or the runtime is gone), and 409 `tool_not_detachable` when the call is running but its tool has no background form. Only `exec_command` and `run_subagent` have one.
- `POST /subagents/:childSessionId/message` delivers the text as user input to the child, whatever its state. `outcome` is `steered` when the child was running and the message was queued as steering, `started` when the idle child began a follow-up run, and `resumed` when a released child was revived and began its next round. The child runs at its own context's thinking level, which you can pin with `PATCH` on the child Session. An empty `text` returns 400, 404 `subagent_gone` means the child's record does not exist or cannot be revived, and 409 `subagent_busy` means the child cannot take a message right now.
- `POST /subagents/:childSessionId/abort` stops only the child's current run; the child Session stays available for steering and follow-ups. It returns 202 when a run was stopped, and 204 when the child is already idle or unknown.
- `POST /retry-now` backs the **Retry now** button on the reconnect countdown. It skips the backoff wait in progress and fires the next retry immediately, without changing the attempt counter. `skipped: false` means no wait was in progress; it is not an error.
- `POST /retry` backs the **Retry** button on a run that ended in an error or that the user stopped. When a run ends `fatal`, gives up reconnecting or is stopped, the unfinished turn's input is held for the next run, together with whatever the model had already produced, and a Session resumed after a server restart rebuilds it from its Trace. This route starts a Task with empty input, so that input is sent again on its own: no new user message is published or recorded, and no `user_prompt` hook runs. It answers 202 `{sessionId, queued: false}`, and returns 409 `task_in_progress` / `compacting` while the Session is busy, or `nothing_to_retry` when nothing is held, for instance because a later message already resent the input.
- `POST /compact` returns 409 when there is nothing to compact, with the reason in the code: `compaction_not_configured` (the agent has no compaction configured), `nothing_to_compact` (the context has no completed conversation turn yet) or `already_compacted` (nothing new was said since the last compaction). A Session resumed after a server restart works this out from its Trace, so an existing conversation can be compacted without running a Task first.
- `POST /switch-model` takes `{provider, modelId}`, the complete pair (one half alone is 400). It compacts the context on the current model, always in summarize mode, then opens the next context on the target. It answers 202 and streams like `/compact`, with the Session status `compacting`: an ordinary manual `compaction_begin` / `compaction_end` pair when the context had completed turns to summarize (none otherwise: just compacted, or its first request never finished), then the new context's opener records and a `session_update`, whose `provider` / `model_id` name the model the Session now runs on; `GET /` returns the new pair from that record on. The new context's `session_meta` streams with the next message, when its Trace file opens. When the summary cannot be had, the switch still completes by Trace handoff: right after the `session_update` comes a user text that is one whole `[model_switch_from]` block whose `session` is this Session, naming the Trace file of the context it left. That happens when the compaction ends other than `completed` or `aborted`, and when the current model is no longer configured or has no credential, in which case no pair streams and the model is sent nothing. Only an `aborted` compaction means no switch: no `session_update` follows and the Session keeps its model. A Session that never ran has nothing to compact, so the switch completes inside the request, which answers 200 with the updated `{session}` and streams nothing. Refusals are 409 with a code per reason: `task_in_progress` / `compacting` (busy), `same_model`, `model_not_configured` (the target is not in the Project's model table), and `model_unavailable` (the target cannot be constructed, e.g. no credential). Both codes are about the target: a Session whose own model is no longer configured or has no credential is loaded for the switch anyway and hands its history over. The switch's compaction request is metered against the previous model, the Tasks after it against the new one.

### Request bodies

```ts
// POST /api/sessions/:sessionId/tasks — start a Task
interface TaskCreateRequest {
  input: TaskInputPart[];
  // The thinking level is not a task parameter: it belongs to the model context — pin it on
  // the Session with PATCH, and each context the Session opens runs at the pinned level
}
type TaskInputPart =
  | { type: "text"; text: string }
  | { type: "image_url"; imageUrl: string }    // pasted images arrive as data URLs, ≤20MB (413 image_too_large)
  // Audio clip: data:audio/wav or data:audio/mpeg base64 (audio/x-wav, audio/wave,
  // audio/vnd.wave and audio/mp3 are accepted as aliases), ≤20MB (413 audio_too_large),
  // counted toward the per-message total. Saved to the Session scratchpad and named by an
  // `[attached file: <path>]` line; a model with audio input also hears it.
  | { type: "audio"; dataUrl: string }
  // File attachment: base64 data: URL, by default ≤100MB each (413 file_too_large beyond that),
  // at most 20 per request and 120MB of decoded bytes in total (413 too_many_files /
  // payload_too_large; all three are checked before anything is written). The two sizes are
  // admin-settable (PUT /api/admin/settings) and reported by GET /api/me. The server writes it into the Session
  // scratchpad and appends an `[attached file: <path>]` line to the message text — the model
  // opens the file by path. `fileName` carries no path separators; on disk it keeps its own
  // words (`报告 2026.pdf` → `报告-2026.pdf`: non-ASCII survives, shell-hostile ASCII becomes
  // `-`), so a name is readable in the message and safe to paste into a command.
  | { type: "file"; fileName: string; dataUrl: string };

// POST /api/sessions/:sessionId/approvals/:toolCallId
interface ApprovalDecisionRequest {
  decision: "allow" | "deny";
  // The question that is answered: the id of its approval_request. Omitted: taken while only one
  // question was ever asked under this toolCallId, else 409 approval_ambiguous
  id?: string;
}
```

There are two ways to change model. The in-session switch is `POST /switch-model` above: the same Session compacts (or hands over its Trace path) and continues on another model, keeping its id and its history. The Web App's `/model` handoff instead opens a new conversation on another model and has no dedicated endpoint. Like the `/agent` handoff, it combines ordinary routes:

1. Session creation opens a new Session for the same agent, with the chosen model and the source Workspace carried over.
2. `POST /tasks` sends a first message that opens with a `[model_switch_from]` source block, naming the source session id, its `tracePath`, the Workspace and the previous model pair.
3. The model reads that Trace file itself when it needs the earlier history. The source Session is left as it was.

### Background processes

| Method | Path | Description |
| --- | --- | --- |
| GET | `/processes` | The background processes the conversation started |
| POST | `/processes/:processId/kill` | Stops one background process |
| DELETE | `/processes/:processId` | Removes one exited process from the list |

- `GET /processes` lists the `exec_command` calls that moved to the background past their yield window. The list comes from the active runtime only, so a Session that was unloaded or never loaded correctly reports an empty list. A row carries `serviceUrl` when the server detected an address the process serves: the last local URL the output printed, or else a listening port found by probing the process group, refreshed on each request.
- `POST /processes/:processId/kill` sends SIGTERM to the whole process group, then SIGKILL after a grace period, and the entry leaves the list. It returns 404 `process_not_found` when the process is already gone.
- `DELETE /processes/:processId` returns 409 `process_running` while the process still runs (stop it instead) and 404 `process_not_found` when the entry is already gone. The entry leaves the runtime registry together with the output captured from it, so a later `input_command` on that `process_id` fails.

### Workspace files

| Method | Path | Description |
| --- | --- | --- |
| GET | `/files?path=` | Browses a Workspace directory |
| GET | `/files/content?path=&download=&preview=` | Reads a Workspace file (see [Workspace file responses](#workspace-file-responses)) |
| GET | `/files/preview-redirect?path=` | Opens an HTML file on the separate preview origin: mints a signed token and redirects with 302 |
| POST | `/files/stat` | Checks whether files exist: `{paths}` |
| PUT | `/files/content?path=` | Writes a file whole: `{dataBase64, ifVersion?}`, up to 14MB → 204, with the version written in `ETag` |
| POST | `/files/create` | Creates an empty text file or a folder: `{path, kind}` (`file` or `dir`) → 204 |
| POST | `/files/move` | Moves or renames one file or folder: `{from, to, ifVersion?}` → 204 |
| DELETE | `/files/content?path=&ifVersion=` | Deletes one file → 204 |
| POST | `/files/reveal?path=` | Shows the file in the machine's own file manager → 204 |
| GET | `/files/search?q=` | Searches the whole Workspace by entry name |
| GET | `/scratchpad/:fileName` | Reads a scratch file of the Session, such as an input image, audio clip or file attachment |

- `GET /files/preview-redirect` backs **Open in new tab** and the rendered HTML view of the **Files** panel; see [Preview on a separate origin](#preview-on-a-separate-origin).
- `PUT /files/content` answers with the version it wrote in `ETag`: the marker the next conditional write of the same file carries, so the **Files** panel's editor keeps editing after a save.
- `POST /files/create` creates one empty text file or one folder, making missing parent directories as a write does. Anything already at `path`, a link included (it is not followed), returns 409 `target_exists` with nothing written. A folder the account running the server may not write in, or a read-only volume, returns 403 `dir_write_denied`, also with nothing written.
- `POST /files/move` moves a file or a folder. Missing parent directories of `to` are created. It returns 404 `path_not_found` when `from` is gone, and for a file, 409 `file_changed` when `ifVersion` no longer matches (a source that disappeared while a marker was given counts as changed). A folder has no single version marker, so it moves whole without one: a folder sent with `ifVersion` returns 400, and so does a folder moved into itself. It returns 409 `target_exists` when something is already at `to`, because the destination was never read and so is refused rather than overwritten, and 400 for a move onto the entry's own path.
- `DELETE /files/content` also works on files only (400 for a directory). It returns 404 `path_not_found` when the file is gone, and 409 `file_changed` when `ifVersion` no longer matches. The marker is optional, and without it the delete is unconditional, but the **Files** panel always sends the marker its read returned.
- `POST /files/reveal` selects the file on macOS and Windows, and opens its directory on a Linux desktop. Only the desktop app's own window may call it, whoever started the server. Any other session gets 403 `desktop_shell_only`: a browser session cannot be told apart from a remote one, and a folder opening on the server's machine helps nobody there. The path is confined the same way as for a read (400 out of bounds, 404 `path_not_found`), and 502 `reveal_failed` means the file manager would not start.
- `GET /files/search` matches entry names only (a case-insensitive substring; the path is not matched) and answers `{hits: [{path, kind, sizeBytes, mtime}], truncated}`, each hit carrying what a directory listing entry carries. The search walks breadth-first from the root, so hits come shallowest first, and a capped result keeps the most relevant hits rather than whatever the first directory held. `truncated` means a cap stopped the walk: 200 hits, or 20000 directory entries visited. An empty `q`, or one longer than 100 characters, returns 400.

### Workspace file responses

Workspace files may be generated by an agent, so `GET /files/content` treats them as untrusted. Every response carries `X-Content-Type-Options: nosniff`, and the other headers depend on the two flags, where `download=1` wins over `preview=1`:

| Query | Content-Type | Content-Disposition | Content-Security-Policy |
| --- | --- | --- | --- |
| neither | `text/plain; charset=utf-8` for `.html` / `.htm` / `.svg`, the real type otherwise | `inline` | — |
| `preview=1` | the real type (`text/html`, `image/svg+xml`, …) | `inline` | `sandbox allow-scripts allow-popups allow-modals allow-forms`, sent only for `.html` / `.htm` / `.svg` |
| `download=1` | the real type | `attachment` | — |

The file name is always sent as `filename*=UTF-8''` with percent-encoding.

`preview=1` is where the preview redirect falls back when no separate preview origin is available. The document keeps its real type and does render and run, but the sandbox deliberately omits `allow-same-origin`. The document therefore lands in an opaque origin and can reach neither this origin's cookies nor the API, which is also why `localStorage`, `document.cookie` and third-party embeds do not work there.

`GET /scratchpad/:fileName` serves the same kind of untrusted bytes (uploads and temporary files an agent wrote) and is locked down the same way, without the flags:

- `X-Content-Type-Options: nosniff` is always sent.
- A fixed allowlist of five inert image types (`.png` / `.jpg` / `.jpeg` / `.gif` / `.webp`) and eight audio types (`.wav` / `.mp3` / `.m4a` / `.aac` / `.ogg` / `.oga` / `.flac` / `.webm`, with audio MIME types) is served inline, for the conversation's `<img>` tags and the play buttons on audio file tiles.
- Everything else is served as `application/octet-stream` with `Content-Disposition: attachment`, so nothing except those images and audio can render as a document on the app's origin.

### Preview on a separate origin

The **Files** panel's rendered HTML view (an iframe) and **Open in new tab** both go through `GET /files/preview-redirect?path=`. This route authenticates the caller, mints a short-lived HMAC token, and redirects with 302 to a **different origin**:

```text
GET  /api/sessions/:sessionId/files/preview-redirect?path=index.html
302  Location: http://localhost:7364/preview/<token>/index.html
GET  /preview/<token>/<relative path>          (unauthenticated; the token is the credential)
```

- Why a separate origin: the page needs a real origin for storage, cookies and third-party embeds to work, but it must not be the app's origin, or HTML an agent wrote would run with the session cookie. Locally, the app is canonicalized onto `localhost` and previews are served from `127.0.0.1`. Cookies are keyed by host and ignore the port, so those two hosts get separate cookie jars, which a second port would not. Otherwise `PENGUIN_PREVIEW_ORIGIN` applies. With neither (a wildcard or non-loopback bind, or the variable unset), the redirect falls back to the same-origin sandbox described above, and `previewIsolated` on `GET /api/me` reports `false` so the UI can tell the user first.
- In-app rendering uses the same URL: the **Files** panel embeds the redirect URL in an iframe sandboxed with `allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads`. Here `allow-same-origin` grants the preview origin's identity, not the app's, so this stays strictly tighter than the new tab, which has no sandbox. Without a separate preview origin, the panel falls back to inline `srcdoc` rendering (`allow-scripts` only, plus an in-memory storage shim), where relative subresources cannot load. Some browsers partition or block storage inside a cross-site iframe, so a page may behave slightly differently in the panel than in a top-level tab.
- The preview host serves only `/preview/*`. It is the same process as the app, so it answers `/api` with `401` and redirects every other route with `302` to the canonical app host. A session cookie is therefore never set or accepted on the preview host, and agent HTML there cannot reach the API from the same origin. For a deployed `PENGUIN_PREVIEW_ORIGIN`, the reverse proxy must enforce the same thing: route only `/preview/*` to the app on that origin.
- The token sits in the path, not in a query parameter, so a page's relative subresources (`app.js`, `style.css`, images) resolve against the document and load under the same token.
- The token binds the Session, the preview host and an expiry time. The host binding matters: the same process also answers on the app origin, so `/preview/...` refuses to serve there, which would otherwise be a same-origin XSS. Access is read-only and limited to that Session's Workspace, and the server resolves the path again, so `..` and symlink escapes are rejected as for any read.
- Responses carry `Referrer-Policy: no-referrer`. Otherwise the URL, with its token, would leak through `Referer` to every third party the page embeds, a risk that exists precisely because embeds now work.
- A bad token, an expired token, the wrong host and a path out of bounds all return a bare 404: the endpoint is unauthenticated and must not confirm what exists.

### Traces

| Method | Path | Description |
| --- | --- | --- |
| GET | `/traces` | Lists this Session's Trace files |
| GET | `/traces/:index` | Reads Trace events (paginated, served from a per-file line index) |
| GET | `/traces/:index/analysis` | Trace performance analysis |

## Messaging Bindings (Feishu, Telegram, QQ, WeChat)

A Session can be connected to a messaging bot. The channels today are Feishu, Telegram, QQ and WeChat, each under `/messaging/<channel>`. The paths below omit the `/api/sessions/:sessionId` prefix, like the Session-level tables.

- A Session keeps at most one saved config per channel, and all its channels may be saved side by side. At most one of them is enabled, and the enabled channel holds the live connection.
- Enabling binds the bot account to the Session, and disabling releases it. The same app or bot can therefore be saved on any number of Sessions; only enabling is exclusive.
- Saving and connecting are separate: PUT only stores the credentials, and the `state` route owns the connection. New configs start disabled, and at startup the server connects only the enabled ones.
- Messages sent to the bot start Tasks on the Session as ordinary user input, exactly as if typed into the web composer: no marker is added, and they queue as follow-ups while the Session is busy. Completed replies are relayed back to the chat, split into chunks of at most 4000 characters, which stays under Telegram's hard cap of 4096.
- Feishu listens over the SDK's WebSocket long connection, Telegram long-polls `getUpdates`, QQ holds the platform's WebSocket gateway with the `GROUP_AND_C2C_EVENT` intent, and WeChat long-polls `ilink/bot/getupdates`. None of them needs a public callback URL.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/messaging` | Every saved channel config of the Session |
| GET | `/messaging/feishu` | The Feishu config, as `{binding, status}` (`null` when not saved) |
| PUT | `/messaging/feishu` | Saves the Feishu credentials: `{appId, appSecret?, baseDomain?, clearAppSecret?, linePerMessage?, finalReplyOnly?, renderMarkdown?}` |
| POST | `/messaging/feishu/state` | Turns the connection on or off: `{enabled}` |
| DELETE | `/messaging/feishu` | Removes the Feishu config entirely, App Secret included |
| POST | `/messaging/feishu/test` | Tests the credentials: → `{ok, latencyMs?, error?}` |
| POST | `/messaging/feishu/test-message` | Sends a short fixed text to the last known chat |
| GET | `/messaging/telegram` | The Telegram config in the same envelope (`botId`, `botTokenMasked`) |
| PUT | `/messaging/telegram` | Saves the Telegram credential: `{botToken?, clearBotToken?, linePerMessage?, finalReplyOnly?, renderMarkdown?}` |
| POST | `/messaging/telegram/state` | Turns the connection on or off: `{enabled}` |
| DELETE | `/messaging/telegram` | Removes the Telegram config entirely, Bot Token included |
| POST | `/messaging/telegram/test` | Tests the token with `getMe`: → `{ok, latencyMs?, botUsername?, groupPrivacy?, error?}` |
| POST | `/messaging/telegram/test-message` | Sends a short fixed text to the last known chat |
| GET | `/messaging/qq` | The QQ config in the same envelope (`appId`, `appSecretMasked`) |
| PUT | `/messaging/qq` | Saves the QQ credential pair: `{appId, appSecret?, clearAppSecret?, linePerMessage?, finalReplyOnly?, renderMarkdown?}` |
| POST | `/messaging/qq/state` | Turns the connection on or off: `{enabled}` |
| DELETE | `/messaging/qq` | Removes the QQ config entirely, App Secret included |
| POST | `/messaging/qq/test` | Tests the credentials with the app-access-token exchange: → `{ok, latencyMs?, error?}` |
| POST | `/messaging/qq/scan` | Starts scan-to-connect: → `{taskId, qrUrl, pollMs}` |
| POST | `/messaging/qq/scan/poll` | Polls a scan: `{taskId}` → `{status, appId?, binding?}` |
| POST | `/messaging/qq/scan/cancel` | Drops a scan: `{taskId}` |
| POST | `/messaging/qq/test-message` | Sends a short fixed text to the last known chat |
| GET | `/messaging/wechat` | The WeChat config in the same envelope (`botId`, `botTokenMasked`) |
| PUT | `/messaging/wechat` | Saves the delivery preferences only: `{clearBotToken?, linePerMessage?, finalReplyOnly?, renderMarkdown?}` |
| POST | `/messaging/wechat/state` | Turns the connection on or off: `{enabled}` |
| DELETE | `/messaging/wechat` | Removes the WeChat config entirely, bot token included |
| POST | `/messaging/wechat/test` | Tests the stored binding with `ilink/bot/getconfig`: → `{ok, latencyMs?, error?}` |
| POST | `/messaging/wechat/scan` | Starts scan-to-connect, the only way to bind WeChat: → `{taskId, qrUrl, pollMs}` |
| POST | `/messaging/wechat/scan/poll` | Polls a scan: `{taskId}` → `{status, botId?, binding?}` |
| POST | `/messaging/wechat/scan/verify` | Records the pairing code shown on the phone: `{taskId, verifyCode}` → 204 |
| POST | `/messaging/wechat/scan/cancel` | Drops a scan: `{taskId}` |
| POST | `/messaging/wechat/test-message` | Sends a short fixed text to the last known chat |

### Configs and permissions

- `GET /messaging` is the channel-agnostic read that the binding editor loads. Each row carries the `channel` discriminant, masked secrets, the `enabled` intent, `linePerMessage`, `finalReplyOnly`, `renderMarkdown`, the runtime status and `lastChatKnown`.
- Masked secrets are omitted from responses when no secret is stored (a cleared config), and a config without a secret cannot be enabled. Secrets never go back to the client.
- Reads and the two test routes are open to any Project member. PUT, the `state` toggle and DELETE are owner only, with the same semantics as the vault, because these writes carry or act on the secret. Every scan route is owner only too (see [Scan-to-connect](#scan-to-connect)).
- DELETE removes one channel's config entirely and leaves the other channels untouched. It exists for API completeness; the Web App removes a secret with the clear flag instead. Deleting the Session removes all its configs.
- The only rule across Sessions is per bot account per channel, and it applies to the connection only: one account has one event stream, so at most one Session may have it enabled. Feishu identifies the account by its `app_id`, Telegram by the numeric bot id before the token's colon (which survives token rotation), QQ by the App ID, and WeChat by the bot id the scan returns.

### Saving and connecting

- A PUT with an omitted or blank secret keeps the stored one. The clear flag (`clearAppSecret` or `clearBotToken`) drops the stored secret, but a secret typed in the same request wins. While the channel is enabled, clearing returns 409 `messaging_disable_before_clear`. A cleared config keeps its row and its non-secret fields, including a Telegram or WeChat bot's identity.
- A PUT has no effect on the connection, with one exception: when the binding is enabled, its connector restarts with the new credentials, so the stored config and the live connection never diverge. A save therefore never conflicts across Sessions, except when it points an enabled binding at an account that another Session has enabled. That returns 409 `account_enabled_elsewhere`, because the restart would otherwise bring a second live connection onto the account without passing the enable check.
- `POST …/state` with `{enabled: true}` connects with the stored credentials, and `{enabled: false}` disconnects. It returns 409 `another_channel_enabled` while another channel of this Session is enabled, and 409 `account_enabled_elsewhere` while another Session has the same account enabled. Both mean: turn that one off first. The second names nothing about the holder, which may be in a Project the caller cannot see. Without a stored secret, the toggle returns 400 `feishu_secret_required`, `telegram_token_required`, `qq_secret_required` or `wechat_token_required`.
- The Feishu, Telegram and QQ test routes probe with the draft values in the request, each falling back to the stored config; the WeChat test takes no body (see below). A rejected credential is `ok: false`, not an HTTP error.
- The test-message routes return 409 `feishu_no_chat`, `telegram_no_chat`, `qq_no_chat` or `wechat_no_chat` until someone has messaged the bot once in that app. On WeChat the route also returns 409 `wechat_needs_recent_message` when WeChat will not take a bot message until the user messages the bot again. The test message is never held.

### Bot accounts across servers

A binding belongs to the server that runs its Session. A Session on a machine keeps its configs in that machine's database and connects from that machine, and it keeps relaying while this server is away; the Web App edits it through `/server/<machineId>/api/sessions/:sessionId/messaging…`. The per-account rule above holds within one server. These two routes extend it to a server and the machines it connects, so that a bot is enabled on one server at a time.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/messaging/accounts` | Admin only: every bot account this server has enabled, across Projects → `{accounts: [{channel, accountId}]}` |
| GET | `/api/projects/:projectId/messaging/account-holders?channel=&accountId=` | Which servers have that account enabled → `{holders: [{machineId, alias}], unreachable: [{machineId, alias, reason}]}` |

- `accounts` carries no Session ids and no secrets. A binding whose Session no longer exists does not count, as in the `state` route's check.
- In `holders`, `machineId: null` with `alias: null` is this server; a machine is listed when it answers that it has the account enabled. No Session is named.
- `unreachable` lists the Project's machines that could not be asked: `not_connected` (no connection is held to it), `older_build` (it answered 404, a build from before this route; the next connect upgrades it) or `failed` (any other failed answer).
- Any Project member may ask (404 `project_not_found` otherwise). Machines are asked for an admin only; anyone else is answered for this server alone. A missing or unknown `channel`, or an empty `accountId`, returns 400.
- A client asks before `POST …/state` with `{enabled: true}` and does not turn the bot on while another server holds it. The server that holds it still applies its own `account_enabled_elsewhere` check.

### Per-channel details

- Feishu: `baseDomain` defaults to `https://open.feishu.cn`.
- Telegram: the whole credential is the one `<bot id>:<secret>` token that @BotFather issues. A token whose numeric id cannot be read returns 400 `telegram_token_invalid`. A successful test names the bot the token signs in as (`botUsername`) and reports `groupPrivacy: true` when @BotFather's Group Privacy is on, which it is by default. With Group Privacy on, the bot receives no ordinary messages in any group it does not administer.
- QQ: the credentials are the App ID and App Secret from the development settings of the QQ open platform. There is no domain field, because API v2 has a single host. The test reports no account name, because the platform has no call that identifies the bot. The test message also returns 502 `qq_send_failed` when there is no recent QQ message to reply to; see [QQ](#qq).
- WeChat: its PUT is the only one without a credential. A WeChat bot token exists only where a scan put it, and there is no console to copy one from, so the PUT requires an existing binding and returns 400 `wechat_token_required` before one exists. A cleared WeChat config can connect again only after a fresh scan. The test route is the only one that takes no body: nothing on this channel is typed in, so the stored binding is all there is to probe (400 `wechat_token_required` without one). The test names neither the bot nor the person who scanned.

### QQ

QQ is a reply-only channel, and that changes what delivery means. The platform offers no push this product may use: every outbound message is a passive reply that carries the `msg_id` of an inbound message, is valid for a few minutes, and is limited to 4 replies per message in a single chat (5 in a group). Three consequences show through this API:

- A run that completes more assistant messages than the reply budget has them combined: the first `budget - 1` go out as they complete, and the rest arrive together in one final message, so nothing is dropped.
- `linePerMessage` is limited to that budget rather than to the usual cap of 20 messages, and a `renderMarkdown` send the platform refuses uses a second reply for its plain-text retry. `finalReplyOnly` cuts both ways here. It uses the least budget a run can, one reply, but the passive-reply window is only a few minutes long. Holding the reply until the run ends spends that window on the run, so a run that outlasts the window delivers nothing, where relaying every message would have sent whatever completed inside it.
- A send with nothing to reply to, such as a turn started in the Web App or any reply after the window closed, is refused rather than pushed. It shows up as 502 `qq_send_failed` on the test endpoint, and as one `messaging_send_failed` error record for a relayed reply.

Outbound files are refused on QQ, because the platform's rich-media path requires a publicly reachable URL for the file.

### WeChat

WeChat carries direct chats only, and the most media of the four channels. The bot channel has no group inbound at all: a message addressed to the bot in a group never reaches this API, so a binding that works in a direct chat stays silent in a group by design, not because of a misconfiguration.

In exchange, it is the only channel here that carries text, images and files in both directions. The images and attachments of a reply are uploaded to the platform's CDN (AES-128-ECB, with a key per file) and arrive as real images and files instead of being refused. Two inbound kinds are converted: a voice message arrives as WeChat's own transcription of it, and a video arrives as a file. A recording the platform could not transcribe gets the shared "not supported" notice in the chat.

### Scan-to-connect

Scan-to-connect never shows the secret to the browser. Everything that makes the flow safe stays on the server: the AES key that decrypts QQ's App Secret, and the platform poll handle that collects WeChat's bot token. The server generates, holds, uses and discards them, and the client only receives a task handle, a URL to draw and a status.

- `POST …/scan` returns `{taskId, qrUrl, pollMs}`. Render `qrUrl` as a QR code: the QQ or WeChat app opens it, and nothing fetches it. For WeChat, `taskId` is a handle this server mints in place of the platform's poll handle. While the channel's connection is enabled, scan returns 409 `messaging_disable_before_scan`, because a scan replaces the whole credential under a live connector. When the platform refuses, it returns 502 `qq_scan_failed` or `wechat_scan_failed`.
- QQ's `scan/poll` status `completed` means the server has decrypted the App Secret and saved the binding; `expired` means start a new task.
- WeChat's `scan/poll` status is one of `pending`, `scanned`, `need_verify_code`, `blocked`, `expired`, `already_bound` and `completed`. `completed` means the server has saved the binding. `already_bound` is not a failure: the bot is already bound, and nothing new was issued. It does not say where, because the scan gives the platform no list of tokens, so it cannot tell a binding on this server from one anywhere else.
- In both channels, saving a binding does not enable it; enabling stays a separate step.
- `scan/verify` records the pairing code WeChat showed on the phone. The platform takes the code as a parameter of its status call, so the code rides along with the next poll instead of a request of its own. A wrong code shows up as the next poll reporting `need_verify_code` again.
- `scan/cancel` drops a scan the user walked away from, so its key or handle is forgotten at once instead of at the next cleanup.
- Tasks live in memory and belong to the Session that started them. Each Session has its own limit, so one caller's scans cannot push out another's. The poll that resolves a task claims it, so replaying that poll returns 404 (`qq_scan_task_unknown` or `wechat_scan_task_unknown`, also returned for an unknown task or another Session's task) rather than binding twice. A second concurrent poll of the same task also returns 404 on QQ, but `pending` on WeChat, because the upstream call there is a long poll that spans several client intervals.

Every scan route is owner only, because the flow ends in a stored credential however little of it the caller types.

### Delivery settings

`linePerMessage`, `finalReplyOnly` and `renderMarkdown` are the three saved fields that are not credentials. On a PUT, an omitted value keeps the stored one. None of them applies to notices or to the test message; in particular, the approval reminder is not a reply and arrives immediately whatever `finalReplyOnly` says.

- `linePerMessage` (default false) sends every non-blank line of a relayed assistant reply as its own message. Blank lines are dropped, each line is still split under the size cap, and past the cap of 20 messages per reply the remaining lines are combined into one last message. The messages go out 1 second apart.
- `finalReplyOnly` (default false) relays only the last completed assistant message of a run, when the run ends, instead of relaying each message as it completes. The working notes a run writes between tool calls stay in the Web App. The files that follow the reply are then read from that final message alone, since it is the only text the chat received. With both settings on, the final reply is the one split into lines.
- `renderMarkdown` (default true) renders the Markdown of a relayed reply in the channel's own markup instead of sending the characters as written. Chunking follows the setting: it cuts at block boundaries and re-opens a code block that spans messages, so no message opens a construct it does not close. If the channel refuses a formatted send, the same message is sent again as plain text, so the setting can cost formatting but never a reply.

Each channel renders what it can and degrades the rest deliberately, rather than showing Markdown source:

| Channel | How a reply is rendered |
| --- | --- |
| Telegram | `parse_mode: "HTML"`. No headings, lists or tables: a heading becomes a bold line, list markers stay as literal text, and a table becomes a `<pre>` block |
| Feishu | An interactive card carrying the JSON 2.0 rich-text component, which renders everything. Over-long tables become code blocks, so no row is silently dropped |
| QQ | `msg_type: 2` markdown. No code formatting and no tables: a fenced block becomes plain escaped lines, and a table becomes its rows |
| WeChat | WeChat reads Markdown itself, so rendering removes rather than translates: what the client will not show keeps its words and loses its markers (headings deeper than the fourth level, emphasis around CJK text, and inline images, which become links) |

### Inbound messages

Inbound messages can carry text, images and files.

- An image becomes an ordinary `image_url` input part. Each image is capped at the server's per-image limit, and each binding has a rolling budget of image bytes: 40MB per 10 minutes, twice the per-image cap. The budget exists because every image is written to the Session scratchpad and sent to the model, and unlike the composer, this path has no authentication in front of it.
- A file takes the composer's other attachment shape: it is written into the Session scratchpad and handed to the model as an `[attached file: <path>]` line, so its bytes never enter the conversation. It is subject to the same admin-configurable per-file and per-message caps as an authenticated upload, narrowed by any tighter limit of the channel itself: Telegram serves a bot no file over 20MB.
- Feishu delivers files sent as the `file` message type, and Telegram files in the `document` field: a file the sender chose to send as a file, which is also the only Telegram media field that carries the sender's own file name.
- On Feishu and Telegram, video, audio and voice are deliberately not delivered: nothing downstream decodes or transcribes them, and anything a sender wants the agent to have arrives as soon as they attach it as a file. WeChat is the exception, only because the platform does the work itself (see [WeChat](#wechat)).
- The caption of a message whose attachment is delivered (a photo or a document) is that message's text. A caption on any other kind of media is not, because the media never arrives, and running the model on the caption alone would make it answer about a file it never received.
- An image over the per-image limit, an image past the budget, and an image the channel refuses each get a different bilingual notice, as do a file over a cap, a batch over the per-message total, and a file the channel refuses. None of them runs half a message. When the bot's own permissions caused the refusal, the notice names the permission scopes to grant and links to the channel's console. On Feishu this is the usual case, because receiving messages and downloading their attachments are separate scopes.
- Every other message type gets the bilingual "not supported" reply.

### Outbound files

After a run finishes, its reply is followed by the files the reply mentioned and the run produced: path-like tokens anywhere in the reply that resolve inside the Workspace, exist, and were written at or after the start of the run. The mention picks which output was the point. The modification time keeps a reply, which anyone in the chat can steer, from becoming a way to read files, since a reply that declines to paste a file still names it.

- Images are sent as images and everything else as attachments, classified by the file actually read rather than by the name the reply wrote.
- A run sends at most 5 files, at most 10MB per image and 30MB per file (the tighter of each channel's own limits).
- A mentioned file that fails to arrive is never reported in the chat. It is filed under the Project as an error record instead, which the Cost Center's errors table shows: one record per reply for each cause, naming every file it covers, the channel and the reason.
  - `messaging_file_too_large` covers the files over a cap, `messaging_files_skipped` those past the count cap. Both are `expected`.
  - `messaging_file_send_failed` covers the uploads the channel refused, grouped by cause: uploads the channel can never carry (any file on QQ), a missing permission, and any other refusal. The permission record lists the scopes to grant and the console link once, in place of each file's own reason. Uploads the channel can never carry are `expected`; a missing permission and any other refusal are `unexpected`.
  - A name that matches no file in the Workspace, and a file the run did not write, are skipped silently and only logged, because a reply that names a file it read or merely described is the ordinary case.

### Connection status

When it connects, Telegram first drains the backlog, skipping messages sent while no connection existed. That matches Feishu, where missed events are simply gone.

Besides its state, a binding's runtime status reports what the live connection has actually seen:

- `lastInboundAt`: when a message last arrived; absent while none has arrived since this connection opened.
- `lastDeliveryError`: `{at, stage, detail}`, where `stage` is `inbound` when a message arrived but its Task never started, or `send` when a reply never reached the chat. A later success does not clear it.
- `lastConnectionError`: `{at, detail}` for the last connection failure, kept after the connection recovers. By contrast, `lastError` belongs to the `error` state and disappears as soon as the state leaves it.

All three live in the server process and reset on every connect or reconnect, and re-enabling the channel or saving credentials opens a new connection. An absent `lastInboundAt` therefore means "nothing since this connection opened", never "nothing ever". These fields exist because a channel that withholds messages still shows `connected` with no error.

On WeChat, `heldReplySince` reports since when text replies have been waiting for the user's next WeChat message, and is absent when none are waiting. WeChat takes a bot message only with a recent session token from that user, and about 10 messages per token; a reply it will not take yet is held and sent first when the user's next message arrives. Held replies are stored with the conversation, so they survive a restart, and they are not a delivery failure: they never set `lastDeliveryError`.

A connection failure is also filed as an error record, `messaging_connect_failed`, once per outage, and a reply that never reached the chat as `messaging_send_failed`. On Telegram, QQ and WeChat both are `expected` when the next attempt clears them by itself: a request that never completed, a timeout, HTTP 408, 429 or 5xx, a QQ gateway that stopped answering heartbeats or asked to reconnect, or WeChat's session timeout. They are `unexpected` when they repeat until someone acts, such as a rejected credential, a missing permission, or a webhook or a second poller on a Telegram bot. When an outage starts with an `expected` failure, the first `unexpected` one after it is filed too.

## Terminals

Interactive shells on the server host. The Web App's terminals use these routes, and so can any client that needs to run a command and read the screen. Each terminal belongs to the user who opened it, and the other routes only find the caller's own terminals.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/terminals` | Lists the caller's terminals: `{terminals}` |
| POST | `/api/terminals` | Opens a terminal: `{cwd?, name?, shell?, cols?, rows?, sessionId?}` → 201 with the terminal's info |
| GET | `/api/terminals/:id` | One terminal's info |
| PATCH | `/api/terminals/:id` | Files the terminal under another conversation: `{sessionId}` → the terminal's info |
| DELETE | `/api/terminals/:id` | Kills the terminal; 204 |
| GET | `/api/terminals/:id/capture?start=&end=` | The screen contents as plain text |
| POST | `/api/terminals/:id/keys` | Sends input: `{keys, literal?}` → `{ok: true}` |

- `cwd` defaults to the home directory, and `shell` to the user's login shell.
- `sessionId` names the conversation the terminal is opened for. Every terminal's info carries it, `null` for one opened without it; the Web App lists a conversation's own terminals only. It is a label within the caller's own terminals, not a permission, and a value that is not a non-empty string or `null` returns `400`. `PATCH` requires it (`null` files the terminal under no conversation).
- `keys` is literal text or a key token: `Enter`, `Tab`, `Escape`, `Backspace`, `Space`, `Up`, `Down`, `Left`, `Right`, `Home`, `End`, `PageUp`, `PageDown`, `Delete`, or a control chord such as `C-c`. With `literal: true`, the text is sent exactly as given. A terminal whose shell has exited returns `409` `terminal_exited`.
- The byte stream does not use these routes: it is a WebSocket at `GET /api/terminals/:id/stream` (an Upgrade request).
- A request without a valid session or token returns `401` `unauthorized`.

## Agent Browser

The browser agents drive with `penguin browser`, under `/api/builtin-browser`. It has two backends: `builtin`, the desktop app's built-in browser, hosted by the desktop shell that spawned this server; and `chrome`, a user's own Chrome, connected through the PenguinHarness Browser extension. Each user has one backend in effect: the one they chose with `PUT /backend`, else `builtin` for an administrator under the desktop shell and `chrome` everywhere else. A server outside the desktop shell offers only `chrome`. A call never falls back from one backend to the other. See [Built-in Browser](/builtin-browser).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/status` | The caller's backend: `{available, reason?, backend, backends, tabs, activeTabId, metrics?}`. Never `503` |
| GET | `/backend` | `{backend, choices}`: the backend in effect and the ones the caller may choose |
| PUT | `/backend` | Chooses one: `{backend}` → `{backend, choices}` |
| GET | `/tabs` | The tabs and the active one: `{tabs, activeTabId}` |
| POST | `/tabs` | Opens a tab: `{url?, activate?, sessionId?}` → `{tab}`. Without `url`, the homepage or a blank page |
| POST | `/tabs/claim` | Built-in: a window names the tab it created for an open request: `{requestId, tabId}` |
| POST | `/tabs/on-screen` | Built-in: the tab a window shows now, or `null` |
| POST | `/tabs/:tab/activate` | Makes a tab the active one; on `chrome`, Chrome shows it too |
| POST | `/tabs/:tab/control` | Takes control of a tab from the agent whose turn holds it, or hands it back: `{to: "user" \| "agent"}` → `{lease}` |
| GET / PUT | `/user-input` | The caller's "Let me use the browser while the Agent drives": `{allowWhileDriving}`, off by default |
| DELETE | `/tabs/:tab` | Closes a tab; `204` |
| POST | `/tabs/:tab/navigate`, `scan`, `exec`, `click`, `type`, `screenshot`, `cdp` | The agent's actions; see [penguin browser](/cli#penguin-browser) |
| GET | `/import/sources` | Built-in: the system browser profiles that can be imported, then the caller's connected Chrome extension (`chrome-extension`, cookies only) → `{sources, extension?}`, `extension` saying why it is not listed |
| POST | `/import` | Built-in: imports cookies and history: `{sourceId, cookies?, history?, domains?}` → `{sourceId, browserName, cookies?: {found, imported, skipped, failed, skips}, history?, notes}`; skip reasons and notes are codes with counts. Through the extension, after the user allows it in Chrome (403 `import_declined` otherwise) |
| GET / PUT | `/settings` | The homepage: `{homepage}`. Administrators only |
| GET / DELETE | `/history?q=&limit=` | Built-in: searches or clears the history |
| POST | `/clear-data` | Built-in: `{storages}`, any of `cookies`, `cache` and `storage` |
| POST | `/extension/pairings` | A one-time pairing code for the signed-in user: `{code, expiresAt, origin}` |
| GET | `/extension` | The caller's paired Chromes: `{paired, connected?, enabled}` |
| DELETE | `/extension/:id` | Revokes one; `204`. Its connection is closed with `4003` |
| POST | `/extension/pair` | The extension trades a code for its token: `{code, name, version}` → `{extensionId, token, installId, user, serverVersion}` |
| GET | `/extension/ws` | The extension's WebSocket (an Upgrade request) |

`:tab` is a tab id or `active`.

### Who may call what

- Every route takes any signed-in user. The built-in browser and what only it has (import, history, clearing data, `/tabs/claim`, the homepage) are for administrators: a member gets `403` `admin_required`. Asked of the `chrome` backend, import, history and clearing data return `405` `not_supported`.
- `PUT /backend`, `PUT /user-input`, `POST /tabs/:tab/control` and `POST /extension/pairings` are the signed-in person's own: the local API token gets `403` `human_required`. `POST /tabs/:tab/control` on a tab no agent's turn holds, or `to: "user"` while the holder's user lets themselves act anyway, returns `409` `not_driven`. A backend the caller may not choose returns `405` `not_supported` (or `403` `admin_required` for a member asking for `builtin`), and a switch while an agent acts in the browser returns `409` `action_in_flight`. Switching closes no tabs.
- An agent's calls use the local API token, which acts as the administrator. When such a call carries a `sessionId` (in the body, or in the query of a `GET` or `DELETE`), the server acts for the person driving that session instead: the one who started its current run, or the creator of a scheduled task, else the Project's owner. That is whose Chrome the agent drives; another user's Chrome is never used.
- `GET /extension` and `DELETE /extension/:id` see only the caller's own pairings. A pairing code works once, for 10 minutes, and five wrong attempts end it; a new code replaces the caller's previous one.
- The `origin` a pairing code comes with is the address the extension pairs with: the browser's [public origin](/security#network-surface), not the request's `Origin` header.

An agent's first browser command in a turn starts a lease on the browser for its Session, renewed by each command: it covers every tab the Session uses, keeps `active` on the Session's tab, and ends when the turn ends, the Session stops, or 30 seconds pass without a command. While the user holds control, idleness does not end it. `status` with a `sessionId` lists that Session's lease under `leases` (`{sessionId, tabIds, control, allowWhileDriving}`), and the `builtin_browser_control` event carries each change (`lease: null` when it ends). While the user holds control, the Session's tab actions, `open`, `activate` and `close` return `409` `user_in_control`. Unless `allowWhileDriving` is on, the user's input to a leased page is blocked meanwhile.

When the backend cannot be driven, an action returns `503` `browser_unavailable` with a `reason` beside the code. Built-in: `not_desktop` (no desktop shell), `shell_unsupported` (a shell too old for the browser) or `no_window` (no window took a new tab). Chrome: `extension_not_paired`, `extension_disconnected` or `extension_disabled`. Without a reason, the message says why, such as the user having paused the extension. On `chrome`, a tab the user took back answers `409` `tab_released`, and raw CDP that reaches outside the tab answers `403` `cdp_refused`. On both backends `Input.setIgnoreInputEvents` is refused too, since the server sets it around the agent's input. On `chrome` the refused methods are the `Target`, `Browser`, `Storage`, `Fetch`, `Extensions`, `Tethering` and `Security` domains, the `Network` methods that read or change cookies, clear the cache or intercept requests, `Network.loadNetworkResource`, `DOM.setFileInputFiles`, `Input.dispatchDragEvent` with files and `Page.setDownloadBehavior`. No `Network` or `Audits` event reaches the server from the user's Chrome.

### The extension's pairing and WebSocket

- `POST /extension/pair` is mounted outside the session gate: the code is the credential, and no cookie is read. It answers CORS, including Chrome's Private Network Access preflight, for the extension's own origin alone; another `Origin` gets `403` `forbidden_origin`, and a request with none is let through. A bad or expired code returns `401` `invalid_code`.
- The WebSocket at `/api/builtin-browser/extension/ws` authenticates with the extension's token, carried in the subprotocol list (`Sec-WebSocket-Protocol: penguin-browser.1, token.<token>`), never in the address; the server selects `penguin-browser.1`. The `Origin` must be the extension's (`chrome-extension://dodgfhpcbmkjfcbgnoidablfgjjhhmgp`, or any extension on a server with the dev profile), and cookies are not read. A foreign `Origin` gets `403` and a missing or unknown token `401`, before the upgrade.
- Messages are JSON text frames in the desktop shell's envelopes (`desktop-browser-command`, `-reply`, `-event`), extended with the `open-tab`, `close-tab`, `activate-tab` and `ping` commands and the `tab-released` event. The server sends `hello` first and pings every 20 seconds.
- Close codes: `4001` another Chrome of the same user connected (the last one wins); `4003` the pairing was revoked; `4005` a subprotocol or `hello` version the server does not speak; `4008` the pings went unanswered; `4009` the administrator's switch is off; `1012` the server is restarting.
- The token is 32 random bytes, shown once, and stored only as its SHA-256. A reverse proxy must forward `Upgrade` for this path, as for the terminal stream.

### Events

The user channel carries the browser's events: `builtin_browser_tabs` (`{tabs, activeTabId, backend}`, the whole list of one backend), `builtin_browser_open` and `builtin_browser_close` (built-in), `builtin_browser_activity` (an agent starts or ends an action in a tab), `builtin_browser_metrics` (built-in), `builtin_browser_backend` (`{backend}`, the user switched) and `builtin_browser_extension` (`{state, extension?}`, the user's Chrome `connected`, `disconnected`, was `replaced` by another or `revoked`). The built-in browser's go to every administrator; a Chrome's go to its user.

## Desktop Shell, Hot Update and Web Contributions

Routes that serve the desktop shell, hot updates and the Web App's own module system rather than general clients.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/desktop/link` | The desktop link: the WebSocket the desktop app opens to the server on its data root |
| GET | `/api/desktop/work` | What shutting the server down would cut off right now: `chats` still working, `messages` waiting to be sent, `commands` running in the background and `terminals` with a program running, whose names are in `programs` |
| POST | `/api/desktop/shutdown` | Shuts the server down gracefully, at the desktop app's request; 202 |
| GET | `/api/desktop/update` | The desktop app updater's status: `{status}` |
| POST | `/api/desktop/update/check`, `/api/desktop/update/download`, `/api/desktop/update/install` | Relays the command to the desktop shell; 202 |
| GET / PUT | `/api/desktop/tray` | Reads the tray-icon preference: `{status}` / relays a change: `{showTrayIcon?, locale?}` → 202 |
| POST | `/api/desktop/privacy-settings` | Has the shell open a macOS Privacy & Security pane: `{pane}` (`files` or `fullDisk`) → 202 |
| POST | `/api/desktop/window` | Has the shell open another window of the desktop app on the App → 202 |
| POST | `/api/hmr/assets/probe` | Hot update: reports which blobs the store lacks |
| PUT | `/api/hmr/blobs/:sha` | Hot update: uploads one blob under its sha256 |
| POST | `/api/hmr/upgrade` | Hot update: moves the platform, CLI and web bundles to a new version together. A build that cannot fully run every installed plugin is refused with `409` `plugins_unsatisfied`, and `error.plugins` lists each as `{specifier, disabled, reason}`; sent again with the header `x-penguin-unsatisfied-plugins: leave-out`, the push goes through and its outcome carries the same list as `unsatisfiedPlugins` |
| GET | `/api/contributions` | The pages and tabs that server modules and plugins contribute to the Web App, as data, and the start page's contributed counts (`startMetrics`) |

- Every server serves these routes, whoever started it. What they check is the caller: a session the desktop app minted into the data root (`sessionVia: "desktop"`), which no sign-in form issues.
- `GET /api/desktop/link` is a WebSocket upgrade for that session only (`401` without a session, `403` for any other). The app pushes its updater and tray state over it and receives the commands the routes below relay, one JSON message per frame. One app is linked at a time: a new link replaces the previous one, which is closed with code `4001`.
- `POST /api/desktop/shutdown` needs an admin `desktop` session (`403` `desktop_shell_only` otherwise). It answers first and starts the graceful shutdown right after. The app uses it to stop the server it started when it quits, and to stop a server of its own installation before an update. `GET /api/desktop/work` needs the same session; the app reads it first and asks the user when any count is not zero.
- The update, tray, privacy-settings and window routes answer only the desktop app's own window: any other session gets `403` `desktop_shell_only`. While no app is linked, they return `503` `shell_unreachable`. `PUT /api/desktop/tray` returns `400` `invalid_show_tray_icon` for a non-boolean `showTrayIcon`, `400` `invalid_locale` for a `locale` other than `zh` or `en`, and `400` `empty_tray_patch` when neither field is given. The PUT only acknowledges the change; read the result back with GET.
- `POST /api/desktop/privacy-settings` returns `400` `invalid_privacy_pane` for a `pane` other than `files` (Files and Folders) or `fullDisk` (Full Disk Access). The shell opens the pane on macOS only.
- The `/api/hmr` routes are admin only (`403` `forbidden`). On a non-loopback bind they also require HTTPS and otherwise return `403` `hmr_disabled`. `X-Forwarded-Proto` counts only when `PENGUIN_TRUST_PROXY=1`, and only as the single value `https`. A completed upgrade sends `web_updated` to every connected client, so they reload.

## Streaming (SSE)

Real-time delivery uses Server-Sent Events, not WebSocket, on two kinds of channel. For the ordering semantics of what the channels carry, see [Message Flow & Ordering](/message-flow).

| Channel | Path | Contents |
| --- | --- | --- |
| Per Session | `GET /api/sessions/:sessionId/stream` | The Session's message stream and run events, including `session_created` for its subagent Sessions and the goal-mode events |
| Per Session, as AMSP | `GET /api/sessions/:sessionId/amsp` | The Session's records and `ping` only, as the Agent API serves them; see [The Session stream](/amsp#the-session-stream) |
| Per user | `GET /api/events` | The `hello` handshake and notifications across Sessions: `session_created`, `session_archived`, `session_deleted`, `session_state`, `session_background`, `session_approvals`, `session_unsaved`, `session_title`, `schedule_fired`, `schedule_queued`, `web_updated`, `themes_changed`, company mode's `org_*` events, and for admins `machines_changed` |
| Per Project's machines | `GET /api/projects/:projectId/machines/events` | Every connected machine's own events, each tagged with the machine it came from, merged from the hub's one subscription per machine (**One event stream per machine within the socket hub**) |

### Wire Format

Default (unnamed) SSE events carry raw AMSP records as single-line JSON: the same records the SDK yields and the Trace stores (see [AMSP Records](/amsp-records)), with one difference on `/stream`: a PNG, JPEG, GIF or WebP `data:` URL in a user's `image_url` or in the `images` of a tool output (streamed or complete) is written as a link, `/api/sessions/:sessionId/stream-image/<sha256>`, so a Session's photos and screenshots do not ride the stream at full size (see `GET /stream-image/:digest` above). The `/amsp` stream and the Agent API keep the `data:` URLs. Events named `ping` are the heartbeat (see [Delivery Guarantees](#delivery-guarantees)). Events named `server_event` carry the `ServerEvent` union:

```ts
export type ServerEvent =
  | { type: "approval_request"; id: string; toolCall: AmspRecord<ToolCallPayload>; origin?: string[] }
  | { type: "approval_closed"; id: string; toolCallId: string; origin?: string[] }
  | {
      type: "task_state";
      state: "idle" | "running" | "compacting";
      queued?: number;
      pendingSteering?: PendingSteeringInfo[];
      returnedSteering?: PendingSteeringInfo[];
      pendingFollowUps?: PendingFollowUpInfo[];
      subagents?: SubagentRuntimeInfo[];
      quiescent?: boolean;
    }
  | { type: "session_title"; sessionId: string; title: string }
  | { type: "session_state"; sessionId: string; projectId: string; state: "idle" | "running" | "compacting"; lastActiveAt: string; hasTrace: boolean }
  | { type: "session_background"; sessionId: string; processes: number; subagents: number }
  | { type: "session_approvals"; sessionId: string; count: number }
  | { type: "session_unsaved"; sessionId: string; unsaved: SessionUnsaved | null }
  | { type: "resync_required"; filled?: true }
  | { type: "credentials_updated" }
  | { type: "hello" }
  | { type: "heartbeat" }
  | { type: "web_updated"; rev: string }
  | { type: "themes_changed" }
  | { type: "machines_changed" }
  | { type: "machine_event"; machineId: string; event: ServerEvent }
  | { type: "session_created"; projectId: string; agentId: string; sessionId: string; source: SessionSource }
  | { type: "session_archived"; sessionId: string; projectId: string; agentId: string; archived: boolean }
  | { type: "session_deleted"; sessionId: string; projectId: string }
  | { type: "schedule_fired"; projectId: string; agentId: string; name: string; sessionId: string }
  | { type: "schedule_queued"; projectId: string; agentId: string; name: string; sessionId: string }
  | { type: "goal_started"; sessionId: string; objective: string; budget: number }
  | { type: "goal_round"; sessionId: string; round: number; used: number; budget: number }
  | { type: "goal_finished"; sessionId: string; outcome: "complete" | "blocked" | "budget_limited" | "aborted"; rounds: number; used: number }
  | { type: "org_run"; projectId: string; orgId: string; agentId: string; sessionId: string; kind: OrgTriggerKind }
  | { type: "org_channel"; projectId: string; orgId: string; channelId: string; message: OrgChannelMessage }
  | { type: "org_ticket"; projectId: string; orgId: string; ticketId: string; change: string }
  | { type: "org_budget"; projectId: string; orgId: string; agentId: string; state: "warned" | "paused" | "resumed"; ratio: number };
```

| Event | Fired when |
| --- | --- |
| `approval_request` | A tool call needs human approval |
| `approval_closed` | A tool call no longer needs the approval it asked for, because its run was stopped |
| `task_state` | The Session's run state changes (`idle` / `running` / `compacting`) |
| `session_title` | The model-generated title is saved after the first turn |
| `session_state` | A Session's run state changes; the user-channel counterpart of `task_state` |
| `session_background` | A Session's background-task counts change |
| `session_approvals` | A Session's count of tool calls waiting for approval changes |
| `session_unsaved` | The disk begins to refuse part of a Session's Trace, or has all of it again |
| `resync_required` | The `Last-Event-ID` was evicted from the buffer; the client must refetch history. With `filled`, missing records were written, maybe far back: the client must refetch all of it |
| `credentials_updated` | The Project's model credentials changed |
| `hello` | Handshake on the user channel |
| `heartbeat` | The stream's own beat, every 20 s: on `/api/events` and on the machines' aggregate, so a reader can tell a live stream from a silent one |
| `web_updated` | A hot update replaced the served web assets; clients reload |
| `themes_changed` | A theme pack was imported, replaced or removed; clients read `GET /api/themes` again |
| `session_created` | A Session now exists: created by the Web App, the CLI, a schedule, or an agent spawning a child |
| `session_archived` | A Session was archived or unarchived |
| `session_deleted` | A Session was deleted |
| `schedule_fired` | A scheduled task fired and its prompt was delivered |
| `schedule_queued` | The target Session is running, so this firing was queued |
| `goal_started` | A goal run began, before its first round |
| `goal_round` | A goal round is starting |
| `goal_finished` | The goal reached a terminal state |
| `org_run` | An organization's work run (desk session) or ticket session started |
| `org_channel` | A new channel message was posted |
| `org_ticket` | A ticket's status, owner, blocked state or contributing sessions changed |
| `org_budget` | An employee's budget was warned, paused or resumed |

- `approval_request` covers every call under `always-ask`, and calls with `rw` or unknown permission under `read-only`. Pending approvals are sent again on reconnect.
- `approval_closed` ends an `approval_request` that got no answer: the run that asked was stopped. A changed approval mode does not answer an open question. An answered one ends with its `approval_decision` record instead. For a subagent's call both are also sent on the subagent's own stream, without its `origin`.
- `task_state` also carries the number of queued follow-ups (`queued`), the steering messages still waiting for delivery (`pendingSteering`), messages no run is going to deliver any more (`returnedSteering`, oldest first), the queued follow-ups themselves (`pendingFollowUps`) and the live subagent children (`subagents`). An absent field means none.
- An `idle` `task_state` also carries `quiescent`: `true` when the Session owes no background report, `false` while a command or subagent the agent started in the background will still report. With `false`, the report starts the Session's next Task; if the last owed work settles without a report instead, a fresh `idle` `task_state` with `quiescent: true` follows. `penguin run` and `penguin session input` exit at an idle with `quiescent: true`. A subagent child's `task_state` and servers before this field omit it; a client then treats the first idle as the end.
- A message a person sends to a conversation, whether it starts a Task, steers one or waits as a follow-up, is written to the database before the request is answered, and stays there until a run has recorded it. `returnedSteering` holds steering that the run ended without delivering, a message whose run failed before recording it (its picture could not be saved, for example) and, after the server has stopped, every message that no run had recorded: none of them is started. A message a run was given just before the stop is looked up in the Trace first, and it is returned only when the Trace does not hold it. While the Trace can't be read, the message is not in `returnedSteering`, and reading or deleting it answers 503 `not_settled`. A returned message is there for the person who sent it: reading or deleting it answers anybody else with 409 `not_pending`. One sent with the local API token has no such person and is offered to every member who opens the conversation. Messages to a subagent that runs inside its parent Session, and inputs the server sends for itself, such as a schedule's, are not kept.
- `session_title` is sent on the Session's channel and on the user channels of the Project's owner and members.
- `session_state` names the Session by `sessionId` and its Project by `projectId`, so every row of a Session list stays live, not only the conversation a client has open, and a list can tell a Session of its own Project that it holds no row for, which it can then fetch by id; the Web App's sidebar shows that row only if the Session is active. It carries the row fields needed to redraw the row without refetching: `lastActiveAt` as just stamped, and `hasTrace`, which is true whenever the state is `running` or `compacting`, because a running Session has by definition started a Task. It is sent to the user channels of the Project's owner and members.
- `session_background` fires when a command moves to the background past its yield window or starts with `run_in_background`, when a process exits or is stopped, and when a background subagent starts, settles or is released. It carries `SessionInfo.backgroundTasks` as it now stands (`processes` = background command sessions still running, `subagents` = subagent Sessions moved to the background and mid-round), zeros included, so a list can clear its mark without refetching. The list rows and the single-Session GET omit the field when both counts are zero. Its audience is the same as for `session_state`.
- `session_approvals` fires when a tool call is escalated to a person (every call under `always-ask`, read-write or unknown-permission calls under `read-only`), when one is answered, and when an interrupt denies the waiting ones (one event for all of them). `count` is the Session's `pendingApprovalCount` as it now stands, zeros included. The calls themselves arrive on the Session's own stream as `approval_request` and are replayed on subscribe. Its audience is the same as for `session_state`.
- `session_unsaved` fires when the disk refuses part of a Session's Trace, when the reason changes, and when all of it is written again (`unsaved` is `null`). `unsaved` is `SessionInfo.unsaved` as it now stands: `reason` is `disk_full`, `no_permission` or `other`, and `since` is the time of the first refused write. List rows and the single-Session GET carry the field only while records wait. It covers the subagents the Session runs or ran. Whenever some of the missing records are written, the Session's own stream also gets `resync_required` with `filled: true`: a history read before lacks them, and on a disk that was nearly full the positions behind them have moved. A `record_unsaved` event in a history stands for a record that is still missing. Its audience is the same as for `session_state`.
- `credentials_updated` follows `PUT /models` or a completed key-minting flow. Cached runtimes were invalidated, so the client clears any composer state disabled by an auth failure.
- `heartbeat` is written by the endpoint's own SSE writer every 20 seconds — on `/api/events` and on a machine's aggregate stream (**One event stream per machine within the socket hub**). It is what a reader times its own silence by: the socket's ping and the SSE comment line are invisible to a stream consumer, so a stream that stops while the socket stays healthy would otherwise look alive forever.
- `web_updated` carries the new web revision as `rev` and is sent to every user channel.
- `session_created` is sent for every creation to the user channels of the Project's owner and members, and for a subagent also on the parent Session's channel. `source` is what the new Session's `session_meta` records. A title set through `PATCH /api/sessions/:id` is announced as `session_title` the same way.
- `session_archived` is sent when a Session is archived or unarchived: by `PATCH /api/sessions/:id` with `archived`, or by the archive page's batch unarchive, one event per Session. `archived` is the new state, so a list drops an archived row and fetches an unarchived one by id. It goes to the user channels of the Project's owner and members.
- `session_deleted` is sent for every deleted Session: by `DELETE /api/sessions/:id`, for the subagent Sessions deleted with it, and by the archive page's batch delete, one event per Session, so every client drops the row. Its audience is the same as for `session_archived`.
- `schedule_fired` names in `sessionId` the Session that received the prompt, which in new-Session mode is a new Session. A queued firing is sent once the Session is idle.
- `goal_round` carries `used`, the tokens counted so far.
- The `org_*` events are sent to the user channels of the Project's members. `org_channel` includes the message's mentions, so a client can tell whether it is addressed. These events are best effort; the organization routes carry the durable state.

### Delivery Guarantees

- Event ids increase monotonically per channel and have the form `<epoch>-<seq>`.
- Each channel keeps a bounded replay buffer: the most recent 10,000 events or 8MB.
- On reconnect with `Last-Event-ID`, the server replays the gap if the id is still in the buffer. Otherwise it first sends `resync_required`, and the client refetches `/messages` before continuing. A client that opens a new connection itself can pass the id as the `lastEventId` query parameter instead, since an `EventSource` cannot set headers. When both are present, the header wins.
- A `ping` event (`data: {}`, no `id:` line) is sent right after the initial events and then every 20 seconds. A browser hands it to the page, unlike a comment line, so a client that has received one can treat a long silence as a dead connection. Without an id it moves neither the client's `Last-Event-ID` nor the replay position. The same beat re-checks the session behind the connection and ends the stream when that session is gone or has expired, so a client whose sign-in was revoked stops streaming instead of waiting for its next request to fail. Revoking sessions directly — an admin resetting a password or deleting an account — ends that user's open streams at once; the heartbeat is the catch-all. A stream authenticated by the local API token has no session row and is left alone.
- A stream whose socket sends nothing for 40 seconds (up to 80 while a write is pending) is closed. With a `ping` every 20 seconds, only a peer that stopped reading, as behind a half-open connection or a stuck proxy, lets a stream go that quiet. A client that is still there finds the stream ended, reconnects and resumes from its last event id.
- Event order: on a reconnect that carries `Last-Event-ID` (or `lastEventId`), the replayed gap (or `resync_required`) arrives first, then the initial events (the authoritative `task_state` snapshot and any still-pending `approval_request`s), then a `ping`, then the live stream. A fresh connection without either skips the replay, so its first event is the `task_state` snapshot.
- User and machine-aggregate streams also carry a `heartbeat` server event every 20 seconds for their per-stream watchdog.

### Recommended Client Pattern

The bundled Web App connects in this order:

1. Connect to `/stream` first and buffer the incoming events.
2. GET `/messages` for the history.
3. If the response carries `live` (a Task is running), drop the buffered partial events the cursor already covers and apply `live.fragments` on top of the history. The in-progress message reappears with its streamed prefix intact.
4. Replay the buffer, removing the overlap.
5. Continue with the live stream.
6. Once the stream has sent a `ping`, treat 50 seconds without any event as a dead connection: close it and reconnect with `?lastEventId=` set to the last id received. Check at once when the page becomes visible, since background timers run late. A stream that never sends `ping` comes from a server older than the heartbeat event; leave it to the browser's own reconnection.

## The API socket (WebSocket)

The API socket is a second transport of the same API, for the bundled Web App (PRFC-0011): one socket per tab, every frame a call to an existing endpoint, every long-lived stream a call that does not end. Nothing above is specific to it — HTTP and the socket enter the same routes, so a call is authorized, validated and answered exactly as its HTTP twin.

It has its own upgrade route: `GET /api/socket` (Upgrade; `apiSocketPath()` in `@prismshadow/penguin-server/api` spells it). The handshake is the terminal stream's — the session cookie, a same-origin `Origin` (or none), and `Sec-Fetch-Site: same-origin` when the browser sends that header — and the socket then serves calls as the user that cookie names, each addressed to the [public origin](/security#network-surface) the socket was opened on, as an HTTP request would be. No terminal is created, listed or touched and no terminal id is involved, so there is nothing to forge. The runtime-owned prefixes (`/api/auth`, `/api/hmr`, `/api/desktop`) answer `421 not_on_socket`; a client makes those over HTTP.

Frames are JSON text frames, ids are the client's and unique for the socket's life:

```jsonc
// client -> server
{ "id": 1, "call": { "method": "GET", "path": "/api/projects" } }
{ "id": 2, "call": { "method": "GET", "path": "/api/sessions/session-…/stream", "headers": { "last-event-id": "3-41" } } }
{ "id": 3, "call": { "method": "GET", "path": "/server/<machineId>/api/events" } }   // a machine's endpoint, as the proxy names it
{ "id": 4, "call": { "method": "GET", "path": "/api/projects/<projectId>/machines/events" } }   // every machine's events, one stream
{ "id": 2, "cancel": true }                                                          // end a streaming call
{ "id": 5, "ack": 262144 }                                                           // credit: event data handled so far

// server -> client
{ "id": 1, "status": 200, "headers": { "date": "…" }, "body": { "projects": [] } }   // one-shot: one frame
{ "id": 2, "status": 200, "stream": true, "headers": { "content-type": "text/event-stream" } }
{ "id": 2, "event": "server_event", "eventId": "3-42", "data": "{\"type\":\"task_state\"}" }   // SSE's event / id / data
{ "id": 2, "end": true, "reason": "closed" }                                        // "lagging": re-issue with last-event-id
```

Only `last-event-id`, `accept`, `content-type` and `x-flow` are honoured in `call.headers`; credentials come from the handshake. A JSON body is sent as `application/json`; multipart bodies and binary responses (downloads) do not ride the socket — the latter answer `415 unsupported_transport`, and the client fetches instead. The server pings on the SSE heartbeat's cadence and terminates a peer silent for two beats; a client lagging past the send watermark has its stream ended with `reason: "lagging"` — the delivery guarantees above then apply to the re-issued call exactly as to a reconnect.

A stream call with `x-flow: credit` is paced by the client. The server echoes the header in the stream's start frame, and only after seeing it does the client send `{id, ack}`, with the summed `data` length of every event frame of that call it has handled, `ping` aside — a server older than acks closes the socket on a frame it does not know. The server keeps no more unacknowledged data in flight than the call's window — two seconds of the rate the acks show, between 32 KiB and 1 MiB, starting at 64 KiB — so one bulk transfer cannot queue minutes of bytes ahead of every other call on the socket; the beat's `ping` takes none of it. A call without the header is never held back. A one-shot call released while its answer is still being read (a cancel, the socket closing) gets no answer frame. The socket compresses its frames with permessage-deflate, without context takeover (each frame on its own, so no frame's size depends on another's content), when the handshake has no `Origin` (another server, such as a hub dialling its machine) or comes from a browser on another computer; a browser on this computer is answered without it.

Explicit Project aggregate and socket proxy readers use socket-only upstream transport. For a single-machine socket proxy stream, when no socket to that machine can carry the stream, the proxy answers `502`/`504` with the reason **Connected machine API** spells out, never by an HTTP forward, and that proxy reader re-issues on its own backoff. The Project aggregate handles a watched machine's dial/open failure differently: its aggregate stream stays open while the hub retries that machine in the background; the reader does not reopen the aggregate for that machine's failure. The reader reopens the aggregate only when the aggregate itself ends, goes silent or is ended by backpressure. An explicit aggregate reader opens ONE call — `GET /api/projects/<projectId>/machines/events` — instead of one proxy call per machine, and the hub fans its one-subscription-per-machine into it, tagging each event with the machine it came from (**One event stream per machine within the socket hub**). That aggregate reader's stream count is constant whatever the machine count; the socket hub holds one upstream stream per machine, not one per reader per machine. This describes the explicit aggregate/proxy paths, and the default Web App too: it reads the aggregate like any explicit reader, so the one-subscription-per-machine guarantee covers it as well.

## Type Imports

All DTO types can be imported, type-only, from the server package's `@prismshadow/penguin-server/api` subpath:

```ts
import type { ServerEvent, SessionInfo } from "@prismshadow/penguin-server/api";
```
