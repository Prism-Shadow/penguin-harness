# Backup

Saves what a server holds in one file and restores it here or on another computer: Settings > Server > Backup & move, and `penguin backup`. A preinstalled plugin with server, web and CLI halves. Copying one Agent is `agent` (export and import); an Agent's earlier versions are its snapshots.

## Where it lives

| Path in `plugins/backup/src/` | Holds |
| --- | --- |
| `server/routes.ts`, `requests.ts` | `/api/admin/backup`: one download for each part or `all`, a plan and three restore routes |
| `server/backup-stream.ts` | Writes manifest, parts and summary into the response as it reads them |
| `parts/projects.ts`, `plugins.ts`, `agent-state.ts`, `traces.ts` | What each part writes, plans and restores |
| `parts/strip-config.ts`, `schedules-off.ts` | Takes the keys out of a config; switches a restored Agent's tasks off |
| `format/` | Entry names, `BACKUP_FORMAT`, tar reading and writing without Node or DOM |
| `restore-driver.ts`, `restore-api.ts`, `plan-summary.ts` | The restore, replayed by the client. Page and CLI share it |
| `types.ts` | The JSON entries of the file and the wire types |
| `cli/`, `web/` | `penguin backup`, and the page with its own zh and en words |

## Rules

- Every route takes an admin and a person's sign-in, downloads included: the local API token in an Agent's shell would otherwise read every Project's conversations. Keep new routes behind the one middleware.
- No key leaves. `stripConfig` removes `api_key` at any depth and the plugin tables; the vault gives its key names only. A secret under another name in a config must be taken out there before it ships. Record where a key was, so that the restore can say what to enter.
- Accounts, messaging bots, Workspace folders and usage are left out on purpose. Name what else a part leaves out in the summary (`leftOut`); never drop it silently.
- Parts go in the order of `BACKUP_PARTS`, in the file and in the restore: a Project before its plugins, an Agent after its Project, a conversation after its Agent.
- `backup.json` comes first and `summary.json` last. A file without a summary is incomplete and is refused before anything is sent.
- Refuse a `format` newer than `BACKUP_FORMAT`, and ignore an entry name you do not know. Older files stay readable.
- The server keeps no upload and no restore state. The client reads the file twice, asks for the plan, then sends one item per request. A failed item is recorded and the rest goes on; after a stop, a second run skips what is there.
- Keep what is here unless the person chose Replace. Replacing a Project keeps the keys and the plugin tables of this server; replacing an Agent takes a snapshot first and keeps its conversations and vault. The system Agent is never written or replaced. A fresh installation already has the default Project and Agents, so a move needs Replace to bring those over.
- Restored tasks arrive switched off, so that two computers never run the same one. Restored conversations arrive archived, and one that is already here is skipped.
- Write only through the host's own doors (`Projects`, `Snapshots`, `Traces`), reached by the plugin face `@prismshadow/penguin-server/plugin`. Creating a Project and installing a plugin have no route here: the client uses the host's.
- A config goes through core's own reading before it is written. One that this build cannot read is refused, and nothing changes.

## Change together

- Something new in an Agent's State or a Project's config: decide whether it travels, whether it is a secret, and what a restore on another computer does with a path or an id of this one.
- The file: `types.ts`, `format/format.ts`, the part, the driver, and `BACKUP_FORMAT` if an older reader would misread it.
- A reason or a leftover step: `types.ts`, `cli/backup.messages.ts` and `web/strings.ts`, zh and en in both.
- `penguin backup`: docs `cli`; a route: docs `server-api`; what an Agent is told: `penguin-orchestration/reference/backup.md`.

## Prove it

```sh
pnpm --filter @penguinharness/backup test
pnpm --filter @prismshadow/penguin-server exec vitest run test/backup
```

The server's suite restores a whole backup onto a fresh installation. The plugin needs its `build` before a live server sees a change.

## Read more

Docs `cli` (penguin backup) and `server-api` (Backup & move).
