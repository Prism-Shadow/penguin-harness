# Machines

Installs this server's build on other computers over ssh, holds one connection to each, and serves their API under this server's address. It does not schedule work across them: a Session is created on one machine, runs there and stays there.

## Where it lives

| Path | Holds |
| --- | --- |
| `library/machine/src/service.ts` | Jobs, the kept connections, reconnecting |
| `library/machine/src/routes.ts`, `contract.ts` | Admin routes and their wire types |
| `library/machine/src/machine.ts` | What is stored: tables `machine` and `machines` in `web.db` |
| `library/machine/src/transport/`, `commands.ts`, `layout.ts` | The ssh session, its argument lists, paths and ports over there |
| `library/machine/src/install-server.ts`, `upgrade.ts`, `diagnose.ts` | Install, update, the connection check |
| `library/machine/src/proxy.ts`, `session-forward.ts`, `session-index.ts` | `/server/<machineId>/api/…`, and a Session found by its id alone |
| `library/machine/src/socket-relay.ts`, `event-hub.ts`, `terminal-relay.ts` | Streams, events, terminals |
| `library/machine/src/models-sync.ts`, `settings-sync.ts`, `plugins-sync.ts` | What a connected machine is handed |
| `library/machine/src/history-sync.ts`, `trace-cache.ts`, `answer-cache.ts` | Reading while a machine is away |
| `packages/server/src/machines/service.ts` | Binds it to the server |
| `library/machine/src/web/`, `packages/web/src/state/machines.tsx` | The page; the state every other page reads |
| `<root>/machines/` | Install images, cached history, ssh passwords |

## Rules

- Every route is for an admin who is a member of the Project: ssh runs with the server account's keys.
- Hold one ssh session per machine. Commands go over its stdin, TCP through its SOCKS port. Never open a second one for convenience; count handshakes in a test.
- Address a machine by its own `machineId` in URLs and stored references. The ssh alias is a line in one file and may be renamed.
- Run one job per machine at a time. Jobs live in memory, so every step must be safe to repeat; what a job achieved goes to `web.db`.
- Forward only `/api/`. The caller's cookies and token never travel, the machine's cookies never come back; the request over there runs with a session minted over ssh.
- Never pass on a machine's 401 on an unprefixed path: the client would sign the user out. It becomes 502 `machine_refused`, and a machine out of reach is 503 with its name.
- Relay a stream only over the API socket. Over HTTP each would hold a channel for ever.
- Hold one event subscription per machine, whatever the number of tabs.
- Give every wait a deadline and every row a state. `GET` on the list never probes; a probe is a `POST`, because it spends ssh round trips.
- Both sides must run the same build. Do not hand config to a machine that runs another.
- Merge models: entries only the machine has stay, sent back without their key. Plugins are strict: what this Project does not list is removed there. A value from this server's environment does not travel; say so.
- Never run a prompt over ssh: `BatchMode`, and options on the command line win over the user's file.
- Append to `~/.ssh/config`, and rewrite only blocks this app wrote.
- Keep an ssh password in its 0600 file only: never in config, database, log, API answer or command line.
- Kill nothing by a stored pid: it records intent, and pids are reused.
- A stop is remembered: do not reconnect a machine the user stopped.
- Release drops the membership and leaves the install. Uninstall removes the program; `removeData` also deletes the data root.
- Release and development installs have their own paths and ports over there; go through `layout.ts`.
- When a machine is away, show what was last read under its cover. Never report its Sessions as deleted.

## Change together

- A wire type: `contract.ts`, the page, `server-api#machines-admin-only`, and an older build on the far side.
- A new kind of Project config: decide whether it syncs, and add it to one of the three sync files.
- A new stream or upgrade path: the relay and the terminal relay.
- A state of a machine: `packages/web/src/lib/machine-*.ts`, the board in `packages/ui`, both dictionaries.

## Prove it

- Service and ssh: `library/machine/test/machines.test.ts`, `ssh.test.ts`, `machines-transport-*.test.ts`
- Proxy, forward, streams: `library/machine/test/machines-proxy.test.ts`, `machines-socket-relay.test.ts`, `packages/server/test/machines-session-forward.test.ts`
- Sync: `library/machine/test/machines-models-sync.test.ts`, `plugins-sync.test.ts`
- Routes and update: `packages/server/test/machines-api.test.ts`, `machines-upgrade.test.ts`
- Page: `library/machine/src/web/test/`

Fakes stop at the transport. A change to `transport/` or the installer also needs a real host.

## Read more

- `packages/docs/content/server-api.en.md` (Machines), `security.en.md` (Manage remote machines over ssh), `updates.en.md` (Update remote machines)
