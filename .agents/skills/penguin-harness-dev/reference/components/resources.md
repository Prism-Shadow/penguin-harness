# Resources

Shows what PenguinHarness uses of a machine and helps give it back: the Task Manager (what runs now), Storage (what the data root holds) and Backup & move. Three preinstalled plugins, each with server, web and, for two, CLI halves. Tokens and prices come from the cost component.

## Where it lives

| Path | What |
| --- | --- |
| `plugins/task-manager/src/server/routes.ts`, `tree.ts` | `/api/me/tasks`: reads the host once, then assembles the tree without touching anything |
| `plugins/task-manager/src/server/proc*.ts` | CPU and memory per platform |
| `plugins/storage/src/server/layout.ts` | The category of every path, and `CACHE_LOCATIONS`, the list of what may be cleaned |
| `plugins/storage/src/server/measure.ts`, `cleanup.ts` | Measuring in the background, review and removal |
| `plugins/backup/src/parts/`, `src/format/` | What each part of a backup holds, and the file format |
| `plugins/backup/src/restore-driver.ts` | The restore, replayed by the client. Page and CLI share it |
| `plugins/<name>/src/types.ts`, `src/web/strings.ts` | Wire types and the plugin's own zh and en words |
| `<root>/projects/<project>/agents/.deleting/` | Folders moved aside, waiting to be removed |

## Rules

- These plugins reach the host only through `@prismshadow/penguin-server/plugin` and core's plugin subpath. Something missing there is added to the face, never imported around it.
- Paths inside a Project come from `DataLayout`, never from a joined folder name.
- Every measured byte falls in exactly one category. A folder nobody names is `other`.
- Offer for cleaning only what can be made again or what nothing refers to, and tick only the second kind. A Workspace a chat still has is never offered.
- Judge an item again at removal, and move it aside in the same synchronous step: a Task starting in between must find either the whole folder or none.
- Deleting chats goes through the archive's own batch, never by removing Trace files.
- Cleaning and every backup route take a person's sign-in. The API token Agents hold is refused, downloads included: a backup holds every Project's conversations.
- A backup carries no key, no account and no working folder. A new secret in a config must be taken out in `strip-config.ts` before it ships.
- The server keeps no upload and no restore state: the client sends item by item, a failed item is recorded and the rest goes on. Existing things are kept unless `--replace`.
- CPU and memory are sampled only while an administrator's setting is on, only when someone looks, and never with elevated rights. Not measured is `null`, not 0.
- The task tree is capped by idle Sessions, never by running ones. Do not add a read per idle Session: a server can have thousands.

## Change together

- A new folder in the data root: `DataLayout`, the category in `layout.ts`, `CACHE_LOCATIONS` if it can be made again, whether a backup or an Agent export carries it, docs `configuration`.
- The task answer: `types.ts`, `tree.ts`, the page, the `task-manager` Skill (it prints the shape), the gallery's mock.
- The backup format: writer, reader and the version both check, so that an older server refuses a newer file. Old files must stay readable.
- `penguin storage` or `penguin backup`: both languages in the plugin's CLI messages, docs `cli` and `settings`, the `storage` Skill.

## Prove it

```sh
pnpm --filter @penguinharness/task-manager test
pnpm --filter @penguinharness/storage test
pnpm --filter @penguinharness/backup test
pnpm --filter @prismshadow/penguin-server exec vitest run test/storage test/backup
pnpm --filter @prismshadow/penguin-web exec vitest run test/task-manager-cost.test.ts test/task-manager-rows.test.ts
```

Each plugin needs its `build` before a live server sees a change.

## Read more

Docs `settings` (Storage), `cli` and `server-api` (Backup & move); `rfcs/PRFC-0003-plugin.md` for how the modules load.
