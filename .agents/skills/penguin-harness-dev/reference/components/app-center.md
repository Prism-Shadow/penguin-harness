# App Center

Runs the apps Agents carry (workbenches) and shows every app of a Project: the grid, the windows over it, the full pages, and the versions behind each app. Bringing an app in as a plugin is the plugins component's. Writing one is the `penguin-plugin` Skill.

## Where it lives

| Path | What |
| --- | --- |
| `library/workbench/src/service.ts` | Loads each workbench as a module tree, watches its folder, keeps the last good instance |
| `library/workbench/src/compile.ts`, `compile-ui.ts`, `harness-types.ts` | Type check and build, in the server |
| `library/workbench/src/store.ts`, `data-dirs.ts` | Source folder, its marker files, an app's own folders |
| `library/workbench/src/repo.ts`, `engines.ts` | Versions, written through an engine a plugin contributes (`plugins/agent-state-gix`, `-gitcl`) |
| `library/workbench/src/app-center.ts`, `app-center-layout.ts` | The Project's list, and one viewer's arrangement |
| `library/workbench/src/web/app-center/`, `web/workbenches/` | Page, windows, frame, full page |
| `packages/web/src/lib/system-apps.ts` | Which pages count as system apps |
| `library/workbench/src/web/app-window-address.ts`, `frame-*.ts` | Address of a window, messages between a page and the app |
| `<agent>/agent_state/workbenches/<id>/` | Source, plus `state.json` (data) and dot entries (the server's) |
| `<agent>/agent_state.git/` | Versions of every workbench |
| `<agent>/app/{data,cache}/<id>/` | The app's files. `<root>/app/` holds what all copies on the server share |

## Rules

- Listing never loads. The App Center and the sidebar are read from manifests and `.build/status.json`; opening the page compiles nothing. Keep it so for any field you add to a shortcut.
- A failed load keeps the previous instance serving, with the error named. A bad App Center declaration is a hint, not a load error.
- A workbench is shown unless its `package.json` says `penguin.appCenter.show: false`. Switched off is another thing: the `.disabled` marker, after which every serving route answers 409 `workbench_disabled`.
- `state.json` is data: no part of a version, untouched by a rollback, changed only through `host.setState`.
- A revision is the git tree id of the source. The emitted folder is named after it, so an edit is a new import URL. Never load from a path that stays the same across edits.
- The server fixes the compiler options and types. A workbench cannot loosen its own check.
- A handler runs inside the server process and a page inside an iframe on the app's own origin. Take a message only from your own frame and origin, and never put an icon's markup into the page: the browser fetches it from its route, which checks it again.
- Refuse a link where one of an app's folders belongs: the Agent can write there.
- The arrangement is the viewer's, stored in `ui_prefs`, and changed only through `PUT …/app-center/layout`. Unknown keys drop out when drawn, never when stored.
- Apps live in a layer over the pages, so they keep running while the user is elsewhere. Only Close ends one.
- A system app is a page contribution with `app`; nothing lists them by name. It can be moved, never removed.
- Remote machines are asked only when their folder is opened. A machine that is down is a quiet line, not an error.
- Do not reach a git program directly: ask the contributed engine, and say why when there is none.

## Change together

- A field of a shortcut or of `penguin.appCenter`: `app-center.ts`, `api-types.ts`, the tile, the gallery's mock, the `penguin-plugin` Skill, docs pages `web-app` and `skills`.
- `WorkbenchHost` or a page message: `harness-types.ts` ships the types into every workbench, so this is a public interface. Add, do not change. Then the page SDK, the Skill, and docs `plugins` and `skills`.
- A new folder an app may use: `data-dirs.ts` (in `library/http`), removal, export, the Storage plugin's categories, docs `agents`.
- A tile's look: `packages/ui` (`AppRow`, `AppIconShape`, `app-window`) with its gallery board, never the page alone.

## Prove it

```sh
pnpm --filter @prismshadow/penguin-library-workbench exec vitest run
pnpm --filter @prismshadow/penguin-server exec vitest run test/workbenches.test.ts test/app-center.test.ts test/workbench-switches.test.ts test/workbench-ui.test.ts
pnpm --filter @prismshadow/penguin-web exec vitest run library/workbench test/app-center-page.test.ts test/app-center-system-apps.test.ts test/workbench-window-location.test.ts
```

The Web App's suite runs the page's tests, after `pnpm --filter @prismshadow/penguin-web gen:ifaces`.

An engine: `library/workbench/test/agent-state-engines.test.ts` and that plugin's own tests. Import and export: server `workbench-archive.test.ts`. Seeing it: the `penguin-harness-manual-test` Skill.

## Read more

`rfcs/PRFC-0020-agent-workbench.md`; docs `plugins` (system apps, addresses, page messages); `.agents/skills/penguin-harness-frontend/reference/product-layout.md` before touching the page.
