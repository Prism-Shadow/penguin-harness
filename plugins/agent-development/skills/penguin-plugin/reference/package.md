# A package and its workbench in full

## What the check does, by hand

`check.mjs --sync` builds the package, puts it on the server, installs it on the Agent and prints each workbench's load result and tile. The same in single commands:

1. **Build it**: `penguin plugin build <Workspace>/<name>`. It writes `ifaces.json` with this PenguinHarness's own generator, needing neither npm nor the network, and prints what the package carries; a warning names a part the library will not install, and why.
2. **Put it on the server**: `penguin plugin link <Workspace>/<name>`. The directory stays where it is and the server's library reads it in place, so moving or deleting it takes the plugin out of the library (installed copies keep running). A server without npm (the desktop app, unless Node.js is installed) cannot link: `penguin plugin install <Workspace>/<name>` uploads a copy instead.
3. **Install it on the target**: `penguin agent plugin add <name> --agent-id <target_agent_id>` copies each workbench into `<App Data Dir>/agents/<target_agent_id>/agent_state/workbenches/<workbench_id>/`, which the server loads, versions and puts on the App Center. The copy's `.plugin.json` records the package's npm `version` it came from.

- Success means exit 0, not merely files on disk: `error: null`, your tab present, no hints, and the tile there unless the manifest turns it off.
- The helper uses only this Session's injected server URL, token and Project and `penguin`, registers Agents created through file tools, and bypasses shell HTTP proxies. Never print tokens, scan ports, read project credentials, or use another running Penguin instance. If the injected variables are missing, ask the user to open the target Agent's new conversation once.
- An edit needs no new version. Raise the workbench's `penguin.version` when you hand a change over, which is how other Agents' copies learn they are behind, and the npm `version` when you share the package.
- In the installed copy, `.harness/plugin.d.ts` has the exact types of the host, `.harness/README.md` the running server's contract and `.build/status.json` what the compiler said. Fix the package, never the installed copy: the next sync overwrites it.

## Layout

A **plugin package** is an npm package. For an app it carries a card and one workbench:

```
package.json            npm's own fields only: "name", "version", "description", "type": "module", "files": ["icon.svg", "workbenches", "ifaces.json"] (plus "skills" or "hooks" when it carries them)
tsconfig.json           what the build compiles: { "compilerOptions": { "target": "ES2022", "module": "NodeNext", "strict": true, "noEmit": true }, "include": ["src"] }
src/index.ts            @Component({ contributes: { "PluginLibraryModule.cards": […], "PluginLibraryModule.workbenches": […], … } }) and export default { modules: […] } satisfies Plugin
ifaces.json             written by penguin plugin build; what the server reads without running the package
icon.svg                the plugin's icon (the card's icon: a monochrome mark, plain SVG, ≤ 256 KB); a full-colour one beside it is the card's colorIcon, also listed in "files"
workbenches/<id>/       one workbench's source, laid out as below, with a YYYY.MM.DD.N penguin.version in its own package.json
skills/<name>/SKILL.md  optional Skills, each with its own YYYY.MM.DD.N version
hooks/*.mjs             optional hook scripts
test/*.test.ts          optional unit and e2e tests (see testing.md)
```

`src/index.ts` of an app:

```ts
import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

@Component({
  contributes: {
    "PluginLibraryModule.cards": [
      { id: "tickets.card", title: "Tickets", titleZh: "工单", shortDescription: "Answer support tickets.", shortDescriptionZh: "处理支持工单。", category: "utilities", icon: "icon.svg" },
    ],
    "PluginLibraryModule.workbenches": [
      { id: "tickets.workbench.tickets", name: "tickets", path: "workbenches/tickets" },
    ],
  },
})
export class TicketsPlugin {}

export default { modules: [TicketsPlugin] } satisfies Plugin;
```

The build reads the decorator's literal without running it, so the package needs no `node_modules` and the import may stay unresolved; write every value under `contributes` out in full (no constants, spreads or shorthand).

A **workbench's folder** is `workbenches/<id>/` in the package, and the installed copy the server runs is `<App Data Dir>/agents/<agent_id>/agent_state/workbenches/<id>/` (inside the Agent State); a workbench made in place is only the latter:

```
package.json    "type": "module" and "penguin": { "version": "YYYY.MM.DD.N", "modules": [ …manifests ] } — no dependency to install
index.ts        default export { modules: { <Name>: { create(ctx) } } } satisfies WorkbenchPackage — TypeScript only
ui/             the workbench's pages, TSX (SKILL.md, *The page*), and their assets; which of them are tabs is what the manifest contributes; the App Center's `colorIcon` is a file here when the manifest names one
state.json      installed copy only: the workbench's own document, kept by the server across reloads, rollbacks and syncs
.harness/       installed copy only, the server's: the types this workbench was written against (plugin.d.ts) and their interface table — read plugin.d.ts, never edit it; ui/ holds the types TSX pages compile against
.build/         installed copy only, the server's: emitted JavaScript per revision (<revision>/ui/ for TSX pages), and status.json — the result of the last load; read it, never edit it
.plugin.json    installed copy only: the install's receipt, naming the plugin that owns the copy
```

The versions are kept beside the Agent State, not in it: `<App Data Dir>/agents/<agent_id>/agent_state.git/` is a bare git repository, the server's record of workbench versions, created at the first successful load; `agent_state/` itself holds no git files. Each successful load that changed a workbench's source commits that folder as `workbenches/<id>/`, and nothing else: not its `state.json`, `.harness/`, `.build/`, `.plugin.json` or `node_modules/`, and none of the rest of the Agent State. So every sync that changed a plugin's workbench is a version of it. A workbench's revision is git's tree id of its folder. Never delete or rewrite `agent_state.git`, and do not commit to it (the server writes it without an index). Use git on it only to read — `log`, `show` — and to write one version's files back with a path-limited `checkout` (see [undo-and-remove.md](undo-and-remove.md)).


## The manifest and the handler

The root manifest is named `Workbench`; it requires the host, provides the handler, and contributes its tabs:

```json
{
  "name": "demo",
  "version": "0.1.0",
  "type": "module",
  "penguin": {
    "modules": [
      {
        "name": "Workbench",
        "requires": { "host": { "iface": "penguin#WorkbenchHost", "from": "Host" } },
        "provides": { "main": "penguin#WorkbenchMain" },
        "contributes": {
          "WebModule.sessionTabs": [
            { "id": "demo.main", "key": "main", "title": "Demo", "titleZh": "演示", "renderer": { "iframe": { "src": "ui/index.html" } } }
          ]
        }
      }
    ]
  }
}
```

```ts
import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                // req = { method, path, query, body }; path is below the workbench's api/ mount
                if (req.path === "/ask" && req.method === "POST") {
                  const { question } = req.body as { question: string };
                  // The SDK's two verbs: open a Session, run a turn in it.
                  const { sessionId } = await host.createSession();
                  await host.run(sessionId, [{ text: question }]);
                  return { body: { sessionId } };
                }
                return { status: 404, body: { error: "no such route" } };
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
```


## Tabs are contributions

Each entry under `WebModule.sessionTabs` is one tab beside the chat: `key` (unique in the workbench, part of the full-page URL), `title` / `titleZh`, and a `renderer` whose `iframe.src` is a file under `ui/`. The renderer is always `iframe` — the host draws no page of its own for a workbench — and a tab naming any other fails the load, naming the contribution. Several entries make several tabs; none makes a server-only workbench. It is the same slot, written the same way, a plugin contributes to — the host opens it to workbenches and scopes the tab to this Agent. A slot the host has not opened (`WebModule.pages`, say) is refused by name.


## TypeScript, checked by the server

A workbench's code has no build step of yours, no `tsconfig.json` (the package's covers `src/` only) and nothing to `npm install`: the server builds one program from `index.ts` (and the `.ts` files it imports, with `.js` in the import specifier as NodeNext asks) under options it fixes itself — `strict` among them — refuses the load on any diagnostic, reporting file, line and reason, and otherwise emits into `.build/<revision>/` and imports that. `satisfies WorkbenchPackage` is what types `use.host` and `req`; without it `strict` refuses the untyped parameters. A folder holding `index.js` or `index.mjs` instead is refused outright. When `ui/` holds a `.tsx` file, the pages are a second program, checked and emitted the same way (SKILL.md, *The page*); a diagnostic in either refuses the whole load. Pages in plain JS are served as written and never checked.


## A page's errors and types

- **Did it load.** A page's error, a broken import rule as much as a type error, lands in `.build/status.json` like the handler's and starts with `ui/<file>:<line>:<col>`, e.g. `ui/app.tsx:14:31 TS2322 …`; the previous version, pages included, keeps serving. The options are the server's (`strict`, ES2022, NodeNext, `jsx: react-jsx`, the DOM's types), so there is no `tsconfig.json` to write.
- **Imports that fail the load**: another npm package, a subpath of an allowed one, a source file outside `ui/` (the handler's included: copy a shared type instead), a CSS import, and `x.ts` or `x.tsx` beside an `x.js` of the same name. `ui/index.html` loads the emitted `app.js`, never `app.tsx`.
- **Exact props** that `kit/<part>.md` lacks: after the first load, search `.harness/ui/node_modules/@prismshadow/penguin-kit/index.d.ts` of the installed copy instead of guessing. The server rewrites `.harness/ui/`, so never edit it.

## Types come from the harness that runs you

One machine can run several harnesses — a release, a checkout, a platform someone pushed with interfaces of its own — and none of them is a version on npm, so `@prismshadow/penguin-server/plugin` is not a package here: the first time the server loads the folder it writes `.harness/plugin.d.ts`, rendered from ITS OWN interface table, and that is what the import resolves to. Create `package.json` and a minimal `index.ts`, let the server load it once, then read `.harness/plugin.d.ts` for the exact `WorkbenchHost` this harness offers. The server then leaves `.harness/` alone: it is the record of what the workbench was written against, and a later generation of the platform is COMPARED with it, by the TypeScript compiler, both for what the workbench requires and what it provides — a host method you rely on that has since gone is a load error naming it, not a failure on the first call. To move a workbench onto the harness that runs it now, delete `.harness/` and fix what the compiler then reports. In a copy installed from a plugin, every install deletes `.harness/` and the server writes it again, so a synced copy is always checked against the harness that runs it: read the installed copy's `.harness/plugin.d.ts`, and never put a `.harness/` in the package.


## A workbench without a package

When the user asks for a workbench on one Agent only — no plugin, nothing on the Plugins page — write it straight into that Agent's State, where the folder itself is the source:

1. Under `<App Data Dir>/agents/<target_agent_id>/agent_state/workbenches/<workbench_id>/`, make it from the nearest start: `node "<this skill directory>/scripts/new.mjs" <that folder> <start> "<title>" "<标题>" --only-workbench`.
2. Check it, and again after every edit; the server reloads the folder on every change by itself:
   ```bash
   node "<this skill directory>/scripts/check.mjs" <target_agent_id> <workbench_id>
   ```
   Success is the same as for a package, without the tile check.
3. Look at it drawn (SKILL.md, *Build an app*, step 5).
4. Hand off through its App Center tile, or **Agents → target Agent → New chat → the named workbench tab** (`/agents/<target_agent_id>`).

Such a workbench has no `server` or `machine` data level (*A workbench's folders* in [data.md](data.md)) and nothing to share until it is wrapped in a package.


## Without a generator

If `penguin plugin build` says this PenguinHarness carries no generator (a harness pushed to a machine as one file), build the package with its own toolchain instead, which needs npm and the network: `npm install --no-save @prismshadow/penguin-core typescript`, then `npx penguin-kit build --project tsconfig.json --out ifaces.json`.
