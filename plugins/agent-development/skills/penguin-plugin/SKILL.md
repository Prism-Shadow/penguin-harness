---
name: penguin-plugin
description: Use whenever the user wants an app, tool, page or other UI inside PenguinHarness, the web-design Skill's Workbench answer included — by default built as a plugin package with a workbench (the tabs and pages beside the chat, with server code behind them), installed on an Agent and shown on the App Center — and to change it, show it as the whole app, restore an earlier version, or remove it when the user wants it gone. Also covers what a plugin package is and how to build, test, share and submit one, and a bare workbench kept in one Agent's State when the user asks for only that.
version: 2026.12.25.2
---

# Penguin Plugins

Inside PenguinHarness an app is a *plugin package with a workbench*: an npm package whose `workbenches/<id>/` holds a small module tree written in TypeScript, pages under `ui/` and a handler behind them. Installed on an Agent, the workbench is copied into that Agent's State, where the server boots it as a module tree, shows it as a tab beside the chat and as a tile on the App Center, reloads it on every change, and versions it so any change can be undone. This is the same module mechanism the server itself is built from — manifests as data, everything checked before any code runs — so a workbench that does not type-check, that was written against an interface version this server no longer fits, or whose manifests do not hold together fails to load with the problem named, while the previous version keeps serving.

The package is the source and the Agent's copy is its installation: you edit the package, and one run of the check helper brings the edit onto the Agent. A workbench can also live in one Agent's State alone, with no package, when the user asks for only that (*Just a workbench on one Agent*). The same skill covers plugin packages of every other kind — Skills, hooks, MCP servers, server modules — and how to test and share one. A workbench is not a program that reaches an agent from outside, so it takes neither of the penguin-sdk skill's two ways, and that skill's question does not apply to it.

## References

- [Before you start](#before-you-start)
  - [Build an app: a plugin package with a workbench](#build-an-app-a-plugin-package-with-a-workbench)
  - [Just a workbench on one Agent](#just-a-workbench-on-one-agent)
  - [Background jobs: launch, poll, persist](#background-jobs-launch-poll-persist)
  - [Follow the Agent live (AMSP)](#follow-the-agent-live-amsp)
- [Design a plugin](#design-a-plugin)
  - [Layout](#layout)
  - [The manifest and the handler](#the-manifest-and-the-handler)
  - [Design the interaction before writing the UI](#design-the-interaction-before-writing-the-ui)
  - [TypeScript, checked by the server](#typescript-checked-by-the-server)
  - [Types come from the harness that runs you](#types-come-from-the-harness-that-runs-you)
  - [Pages in TSX](#pages-in-tsx)
  - [Theme](#theme)
  - [Tabs are contributions](#tabs-are-contributions)
- [Operate with plugin host](#operate-with-plugin-host)
  - [The host](#the-host)
  - [HTTP](#http)
  - [Undoing, reverting, removing](#undoing-reverting-removing)
  - [Filling the app](#filling-the-app)
  - [The App Center](#the-app-center)
- [Data and storage](#data-and-storage)
  - [Adding configuration](#adding-configuration)
  - [A workbench's folders](#a-workbenchs-folders)
- [Test a plugin](#test-a-plugin)
  - [Unit testing using vitest](#unit-testing-using-vitest)
  - [E2E testing using electron](#e2e-testing-using-electron)
  - [Integration testing using a separate penguin instance](#integration-testing-using-a-separate-penguin-instance)
- [Sharing a plugin](#sharing-a-plugin)

## Before you start

If the user's message only invokes this skill (e.g. "use penguin-plugin skill") without saying what the app is for, ask the user what they want it to do. Once the request is concrete, do **not** ask follow-up questions: build it end to end and list the assumptions you made in your final reply. Unless the user asks for something else, an app, tool or UI inside PenguinHarness is built as the next section says: a plugin package with a workbench, installed on the Agent the request names (the current Agent when it names none), its App Center tile on. A request for just a workbench on one Agent, or for no App Center tile, is honoured as asked. A request to undo, revert or remove the UI is the exception to building at once: work out which of the four in *Undoing, reverting, removing* is meant first.

**A workbench that uses a Skill for the user's task must open as an AI assistant.**
This applies to both packaged and single-Agent workbenches, including redesigns. Read the
task's Skill and [design the interaction](#design-the-interaction-before-writing-the-ui)
before scaffolding the page. An unrelated Skill in the same package has no bearing on the UI.

### Build an app: a plugin package with a workbench

For an app inside PenguinHarness, the Plugin host already runs the Agent; do not ask the user to choose SDK/API architecture or enable Agent API keys. The target is the Agent the request names, else the current one (the Environment's Agent ID). If the request says **new Agent**, create it first with `agent-initialization`: list existing agent ids, choose an unused id (letters, digits and underscores), and write its role. Give a contract reviewer domain instructions, not app-building skills. Inherit the current runtime unless the user specified another. Keep the resolved target id for the whole task.

1. **Write the package** in the Workspace, at `<Workspace>/<name>/`, where `<name>` is the plugin's name and its npm `name`, unscoped (letters, digits, `-` and `_`, and not the name of a plugin that ships with PenguinHarness): `package.json`, `tsconfig.json`, `src/index.ts`, `icon.svg` and `workbenches/<workbench_id>/` with the three-file scaffold (*Layout*, *The manifest and the handler*). Every visible app needs a `WebModule.sessionTabs` contribution. Keep only source under `workbenches/<id>/`: no `state.json`, dot files or `node_modules`, which the library refuses.
2. **Build it**: `penguin plugin build <Workspace>/<name>`. It writes `ifaces.json` with this PenguinHarness's own generator, needing neither npm nor the network, and prints what the package carries; a warning names a part the library will not install, and why.
3. **Put it on the server**: `penguin plugin link <Workspace>/<name>`. The directory stays where it is and the server's library reads it in place, so moving or deleting it takes the plugin out of the library (installed copies keep running). A server without npm (the desktop app, unless Node.js is installed) cannot link: `penguin plugin install <Workspace>/<name>` uploads a copy instead.
4. **Install it on the target**: `penguin agent plugin add <name> --agent-id <target_agent_id>` copies each workbench into `<App Data Dir>/agents/<target_agent_id>/agent_state/workbenches/<workbench_id>/`, which the server loads, versions and puts on the App Center. The copy's `.plugin.json` records the package's npm `version` it came from.
5. **Check it**, and after **every** edit of the package sync and check it again with one command, which repeats steps 2 to 4 as needed:
   ```bash
   node "<this skill directory>/scripts/check.mjs" --sync <Workspace>/<name> <target_agent_id>
   ```
   It builds the package; leaves a link as it is, re-uploads an uploaded copy at the same version, or, the first time, links or uploads it; installs it on the Agent again, which rewrites the Agent's copy; and prints each workbench's load result and App Center tile. Success means exit 0 — `error: null`, your tab present, no hints, and the tile there unless the manifest turns it off — not merely files on disk. The helper uses only this Session's injected server URL/token/Project and `penguin`, registers Agents created through file tools, and bypasses shell HTTP proxies. Never print tokens, scan ports, read project credentials, or use another running Penguin instance. If the injected variables are unavailable, ask the user to open the target Agent's new conversation once. An edit needs no new version; raise the workbench's `penguin.version` when you hand a change over, which is how other Agents' copies learn they are behind, and the npm `version` when you share the package.
6. Read the installed copy's `.harness/plugin.d.ts` for exact host types and `.build/status.json` for compiler feedback. `.harness/README.md` is the running server's contract. Fix named diagnostics in the package, never in the installed copy, which the next sync overwrites, then sync again.
7. Exercise a real request through your handler, wait for a terminal result, and inspect the returned answer or downloaded report. For HTTP tests use the injected URL with `curl --noproxy '*'`, bearer token only in the header. Check malformed input and empty/loading/failed states too. A compiler pass is not an end-to-end test.
8. **Look at it drawn, twice**, before you say it is done:
   ```bash
   node "<this skill directory>/scripts/look.mjs" <target_agent_id> <workbench_id> --do <fill.js> --dialog <open.js> --pictures <folder>
   ```
   It draws the page wide, narrow, low, light, dark, under the pointer, with Tab and typed into, names each fault with its element and the repair, and saves four small pictures, in about half a minute. Both scripts are yours and run in the page: `<fill.js>` first, to add records, one with a very long name; `<open.js>` last, to open the app's main form without saving it. Open the four pictures in one message, since every further round costs more than the picture in it. Then make all repairs together, sync once and run the command again, and open a picture only where you changed something. If it still names something broken or hidden, repair that and run it once more without pictures; anything that is a matter of taste goes into your reply. Take your trial records out of the app again before you hand it off. Write no browser scripts of your own.
9. Hand off with the App Center tile: name it by its title, say it is on the App Center (**Apps** in the sidebar, `/apps`), and give the full page it opens (`/app/<project>/<target_agent_id>/<workbench_id>`). Mention the tab beside the target Agent's chat (`/agents/<target_agent_id>`, New chat), which works before the user sends a message, and that the package is in `<Workspace>/<name>/` and on the Plugins page.

If `penguin plugin build` says this PenguinHarness carries no generator (a harness pushed to a machine as one file), build the package with its own toolchain instead, which needs npm and the network: `npm install --no-save @prismshadow/penguin-core typescript`, then `npx penguin-kit build --project tsconfig.json --out ifaces.json`.

### Just a workbench on one Agent

When the user asks for a workbench on one Agent only — no plugin, nothing on the Plugins page — write it straight into that Agent's State, where the folder itself is the source:

1. Under `<App Data Dir>/agents/<target_agent_id>/agent_state/workbenches/<workbench_id>/`, write the three-file scaffold below.
2. Check it, and again after every edit; the server reloads the folder on every change by itself:
   ```bash
   node "<this skill directory>/scripts/check.mjs" <target_agent_id> <workbench_id>
   ```
   The helper's rules are those of step 5 above, and so is success, without the tile check.
3. Look at it drawn, as in step 8 above.
4. Hand off through its App Center tile, or **Agents → target Agent → New chat → the named workbench tab** (`/agents/<target_agent_id>`).

Such a workbench has no `server` or `machine` data level (*A workbench's folders*) and nothing to share until it is wrapped in a package.

### Background jobs: launch, poll, persist

`await host.run(...)` resolves when a turn **starts**. `await host.sessionResult(id)` is also a **snapshot**, never a wait. Its `status` is `running`, `completed` or `failed`; `text` is the final assistant answer only on success, and `error` explains failure. `sessionStatus() === "idle"` alone does not prove success.

Use this pattern for uploads, research and support tickets:

- On POST, validate input, create a Session and persist a job containing its `sessionId` and `status: "running"` with `host.setState`. Start the turn and return the job immediately. Catch launch failures and persist `failed`.
- On GET, for each running job call `host.sessionResult(sessionId)`. Leave `running` jobs alone. Persist `completed` plus the returned text, or `failed` plus the error. Never mark a running snapshot failed because its text is empty.
- Let the page poll GET every few seconds while visible; to show the answer as it is written, follow the Session too (*Follow the Agent live*). Reopening the tab or reloading code resumes from persisted session ids. Do not keep the only job state in a detached promise or a timer that disappears on reload.
- For text reports, ask the Agent to put the complete report in its **final answer**; store that returned text and serve it with a download content type and `Content-Disposition: attachment`. Link directly to the same-origin report route with an `<a download>`; avoid fetching a Blob and clicking an object URL, which did not download in the embedded browser. Verify the saved file, not a toast saying it started. No Trace parsing or cross-workspace report-file probe is needed.
- `host.getState()` is synchronous, `unknown`, initially `null`. Serialize only the shared state update. Read the latest state, clone it, apply the change and await `host.setState`. Keep Session creation, dispatch and result polling outside this lock so a slow Session cannot block another.
- Store large upload bytes and persistent artifacts in the workbench's `dataDir` with `node:fs` (see *Data and storage*), outside the watched source folder. Keep metadata in host state. Source changes trigger reloads; runtime files in `workbenches/<id>/` trigger needless rebuilds and enter version history. `import.meta.url` points into `.build/<revision>/`, not the source root.

### Follow the Agent live (AMSP)

Polling shows a job only once it is done. To show the answer while the Agent writes it, and to learn the moment a turn ends, follow the job's Session over AMSP: the records its Trace holds plus the streamed fragments, the same ones the chat view reads. AMSP carries the Agent's conversation and nothing else. Starting a turn, follow-ups, saving results and every other side effect stay in your handler.

**The page** imports the page SDK the server serves beside your workbench, relative to the page just like `../api/…`: `../sdk/workbench.js` from a page directly under `ui/`, one more `../` for each folder deeper. This example follows a single detail view.

```js
let reader = null;

async function openItem(item) {
  if (item.status !== "running") return;
  let sdk;
  try {
    sdk = await import("../sdk/workbench.js");
  } catch {
    return startPolling(); // an older server has no page SDK: keep polling GET
  }
  let draft = "";
  reader = sdk.followSession(item.sessionId, { tailLimit: 1 });
  reader.on("event", ({ record }) => {
    if (record.origin) return; // a subagent's record, not the main conversation
    const p = record.payload;
    if (p.type === "request_begin") draft = "";
    if (p.type === "partial_text" && p.role === "assistant" && p.text)
      showDraft((draft += p.text));
    if (p.type === "tool_call") showActivity(p.name);
    if (p.type === "task_end") refresh(); // the saved answer replaces the draft
  });
  reader.on("reset", () => showDraft((draft = "")));
  stopButton.onclick = () => sdk.abortSession(item.sessionId);
}

function closeItem() {
  reader?.close();
  reader = null;
}
```

- Each reader holds a connection. Limit live readers so the browser can still send requests. Prioritize the open conversation, keep readers for other active Sessions within that limit and poll the remaining jobs. When releasing a reader, keep the latest progress and reconnect by Session ID when the user returns. Closing a reader must leave the turn running.
- `followSession(sessionId, options?)` returns the SDK's `SessionReader` on the Session's stream, taking `tailLimit` and the reader's other options: it reads the latest Tasks of the history (events with `source: "history"`), then the live tail, and reconnects on its own. On `reset`, drop what you drew; the history follows again. Records of subagents come through with an `origin`; skip them yourself.
- `task_end` is a hint, not the result: on it, refresh from your handler, whose saved answer is what stays. Keep the polling path from *Background jobs* as the fallback for a failed import, and keep the list itself on (slower) polling.
- `abortSession(sessionId)` stops the running task, for a Stop button, and resolves `true` when there was one to stop, `false` when nothing was running.
- `chooseChatModel(current?)` opens the app's own model picker over the page and resolves `{ provider, modelId, label, mark? }`, or `null` when the user closes it; `getChatModel(current?)` resolves the same for a model you name (the Project default when you pass none), or `null`. Give `mark` to `ModelSelect` with the rest: it draws the model as the app does. Hand the choice to your handler, which opens the Session with `host.createSession({ model: { provider, modelId } })`; to change the model of a Session that exists, `POST` `/sessions/<id>/switch-model` `{ provider, modelId }` through `transport`. Both reject with an error named `WorkbenchHostUnavailable` when the page is not shown in the app (opened on its own, or in an app too old to answer): fall back to the Project default.
- `workbench.js` re-exports everything `@prismshadow/amsp` does, plus `apiBase` and `transport` for other reads of the signed-in user's door. Never write an absolute `/api/…` path into a page: a workbench on a machine is served under `/server/<machine>/api/…`, a reverse proxy may add a prefix of its own, and `apiBase` already says which.

**The handler** gets the same records from `host.subscribe(sessionId, listener)`, which returns the function that stops them. It is live only: nothing from before the call, no history, so subscribe before `host.run`. A record is a `WorkbenchRecord` (`{ timestamp, type, payload: { type?, … }, origin? }`, from `@prismshadow/penguin-server/plugin`). Treat it as a trigger and keep `await host.sessionResult(sessionId)` as the authoritative snapshot:

```ts
create({ use }) {
  const host = use.host;
  const watching = new Map<string, () => void>();
  const watch = (sessionId: string) => {
    if (watching.has(sessionId)) return;
    const stop = host.subscribe(sessionId, (record) => {
      if (record.origin || record.payload.type !== "task_end") return;
      void settleWhenIdle(sessionId).then((done) => {
        if (!done) return; // a queued follow-up started: wait for its task_end
        stop();
        watching.delete(sessionId);
      });
    });
    watching.set(sessionId, stop);
  };
  // create runs again whenever the workbench loads, and a reload ends every subscription.
  for (const job of runningJobs(host.getState())) watch(job.sessionId);
  // …and call watch(sessionId) before host.run, when a job starts and on every follow-up.
}
```

- The main `task_end` arrives a moment before the Session reads idle, and until then `sessionResult` still says `running`. So `settleWhenIdle` waits a little for `host.sessionStatus(sessionId)` to read `idle`, then reads `sessionResult` and saves `completed` or `failed` with `host.setState` under the same read/modify/write lock as your routes. If the Session stays busy, a queued follow-up has started: return `false` and keep watching.
- Keep the GET-time reconcile from *Background jobs*. Nothing is replayed: subscriptions end with a reload, a rollback, removal or a server restart (and `create` runs again only when the workbench next loads), and on their own once the Session has sat idle with nothing published for a while.
- A listener that throws is logged once and keeps receiving. A Session outside this Project throws at `subscribe`.
- If `.harness/plugin.d.ts` has no `subscribe`, the workbench was written against an older harness: delete `.harness/` and let the server write it again, then fix what the compiler reports.

Never reach the Agent from a workbench through the Agent API: not `/api/amsp/v1`, not an Agent key, not the Agent's API switch or the key door. That door needs the owner to open the Agent, refuses the Sessions a workbench creates, and a key in a page is readable by everyone who opens it. The page SDK reads the signed-in user's own door, which needs nothing.

To see what a page will see, start a turn through your handler and run `node "<this skill directory>/scripts/check.mjs" --follow <sessionId>`: it prints the Session's records as they arrive, one JSON line each, until the main conversation's `task_end` or for a minute at most.

## Design a plugin

### Layout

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
test/*.test.ts          optional unit and e2e tests (see Test a plugin)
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
ui/             the workbench's pages and their assets, plain JS or TSX (see Pages in TSX); which of them are tabs is what the manifest contributes; the App Center's `colorIcon` is a file here when the manifest names one
state.json      installed copy only: the workbench's own document, kept by the server across reloads, rollbacks and syncs
.harness/       installed copy only, the server's: the types this workbench was written against (plugin.d.ts) and their interface table — read plugin.d.ts, never edit it; ui/ holds the types TSX pages compile against
.build/         installed copy only, the server's: emitted JavaScript per revision (<revision>/ui/ for TSX pages), and status.json — the result of the last load; read it, never edit it
.plugin.json    installed copy only: the install's receipt, naming the plugin that owns the copy
```

The versions are kept beside the Agent State, not in it: `<App Data Dir>/agents/<agent_id>/agent_state.git/` is a bare git repository, the server's record of workbench versions, created at the first successful load; `agent_state/` itself holds no git files. Each successful load that changed a workbench's source commits that folder as `workbenches/<id>/`, and nothing else: not its `state.json`, `.harness/`, `.build/`, `.plugin.json` or `node_modules/`, and none of the rest of the Agent State. So every sync that changed a plugin's workbench is a version of it. A workbench's revision is git's tree id of its folder. Never delete or rewrite `agent_state.git`, and do not commit to it (the server writes it without an index). Use git on it only to read — `log`, `show` — and to write one version's files back with a path-limited `checkout` (see *Undoing, reverting, removing*).

### The manifest and the handler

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

### Design the interaction before writing the UI

Choose one task people repeat. When improving an existing workbench, try that task with a real
item and note the exact step where you get stuck or lose work. See how an established app for
that task handles the step, using its official guide if needed. Adapt the interaction to the
workbench's content and Penguin's controls.

When a Skill does the work, study how a comparable AI service handles a follow-up, such as
revising a passage in Claude Artifacts or narrowing a search in ChatGPT deep research.
Follow [the assistant workflow](reference/editors-and-chat.md#workbenches-that-use-a-skill)
for every AI assistant workbench, including new chats in an existing app.

- **Start with the request.** Put a ready-to-type composer and a few task examples on
  the home screen. Choosing an example fills an editable draft and any sample inputs.
  Wait for **Send** before calling the Agent. Keep the composer beside the result for revisions.
- **Keep conversations on the left.** Put **New chat** above a persistent desktop list.
  Mark the current chat and label running turns, unread replies and errors. While a turn
  runs, let people start another chat or switch and send a request there. On narrow
  screens the list can open in a left drawer.
- **Stream the reply.** Show the assistant's answer as it arrives. Keep progress to one
  short line that updates in place. Collapse step details and keep private reasoning
  out of the conversation.

For document editors and chat, the [same guide](reference/editors-and-chat.md) covers saving,
model selection and turn progress.

**Queues and history**

- For triage queues, show a compact, centered list of titles, statuses and
  update times. Open one item's conversation in a dialog or detail panel. Keep follow-up messages
  within that item's Session. Add search or pagination when a growing list needs it; long replies
  scroll inside the detail view instead of stretching the main page.
- Derive each title from `host.sessionTitle(sessionId)` once available, with a short question
  preview while waiting. If a queue uses a new-question dialog, ask for the question only.
  Keep drafts when people dismiss and reopen the dialog. Persist the list and its Session IDs
  with `host.setState`.
- Dialogs need an obvious close button, Escape, and dismissal by clicking the surrounding blank
  backdrop. Only dismiss when the pointer starts and ends outside the dialog; dragging selected
  text out of it must not close it. Trap focus while open and restore focus to the opener on close.
  Native `<dialog>.showModal()` provides the keyboard and focus foundation, but implement and test
  backdrop dismissal yourself.
- To print, call `window.print()` in the page itself and write the paper's layout under
  `@media print`: the app prints a light copy of the page as it stands. A window the page opens
  can't print.

**Progress and recovery**

- Show progress immediately and prevent duplicate submissions. For Agent tasks, show live
  activity and the answer as it arrives (*Follow the Agent live*). Offer Stop. For long
  tasks, show elapsed time. Label any time estimate as approximate and keep showing progress
  if it runs out. Keep the request on failure and offer Retry.
- Keep the code small: separate UI, styles and handler logic. Use real empty, loading and error states;
  never leave blank alert boxes or display internal errors as a successful answer.

For an assistant, [try a real request and revision](reference/editors-and-chat.md#try-it-in-the-app).
For a list, open two independent items and follow up in one. If it uses a dialog, dismiss it
with the backdrop and Escape in separate trials. Reopen each item and reload. Check that
answers stay separate, drafts survive dismissal and a long reply leaves the list usable.

### TypeScript, checked by the server

A workbench's code has no build step of yours, no `tsconfig.json` (the package's covers `src/` only) and nothing to `npm install`: the server builds one program from `index.ts` (and the `.ts` files it imports, with `.js` in the import specifier as NodeNext asks) under options it fixes itself — `strict` among them — refuses the load on any diagnostic, reporting file, line and reason, and otherwise emits into `.build/<revision>/` and imports that. `satisfies WorkbenchPackage` is what types `use.host` and `req`; without it `strict` refuses the untyped parameters. A folder holding `index.js` or `index.mjs` instead is refused outright. When `ui/` holds a `.tsx` file, the pages are a second program, checked and emitted the same way (*Pages in TSX*); a diagnostic in either refuses the whole load. Pages in plain JS are served as written and never checked.

### Types come from the harness that runs you

One machine can run several harnesses — a release, a checkout, a platform someone pushed with interfaces of its own — and none of them is a version on npm, so `@prismshadow/penguin-server/plugin` is not a package here: the first time the server loads the folder it writes `.harness/plugin.d.ts`, rendered from ITS OWN interface table, and that is what the import resolves to. Create `package.json` and a minimal `index.ts`, let the server load it once, then read `.harness/plugin.d.ts` for the exact `WorkbenchHost` this harness offers. The server then leaves `.harness/` alone: it is the record of what the workbench was written against, and a later generation of the platform is COMPARED with it, by the TypeScript compiler, both for what the workbench requires and what it provides — a host method you rely on that has since gone is a load error naming it, not a failure on the first call. To move a workbench onto the harness that runs it now, delete `.harness/` and fix what the compiler then reports. In a copy installed from a plugin, every install deletes `.harness/` and the server writes it again, so a synced copy is always checked against the harness that runs it: read the installed copy's `.harness/plugin.d.ts`, and never put a `.harness/` in the package.

### Pages in TSX

Write a new page in TSX with the app's own components, as they are: no button, field, menu or card box of your own, and no CSS over their classes. Where one is missing, put it together from smaller ones and the `--ui-*` variables. Plain-JS pages keep working, with native controls. Before the first line, read [reference/components.md](reference/components.md) whole with `read_file` (a shell command's output is cut in the middle): every component a page usually needs with its props, the icons' names and the `--ui-*` variables. There is nothing to install and no bundler: when `ui/` holds a `.tsx` file, the server type-checks every `.ts`/`.tsx` under `ui/`, emits them into `.build/<revision>/ui/`, serves React and `@prismshadow/penguin-ui` beside the workbench, and writes their stylesheet link and an import map into the head of every HTML file under `ui/` (so write neither yourself). A page runs against the copy that checked it, offline too; a version in your `package.json` changes nothing.

`ui/index.html` loads the emitted `app.js`, never `app.tsx`:

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="app.js"></script>
  </body>
</html>
```

`ui/app.tsx`:

```tsx
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Badge, Button, EmptyState, Spinner } from "@prismshadow/penguin-ui";

type Job = { id: string; title: string; status: "running" | "completed" | "failed" };
const BADGE = {
  running: { tone: "success", label: "Running" },
  completed: { tone: "done", label: "Answered" },
  failed: { tone: "danger", label: "Failed" },
} as const;

function App() {
  const [jobs, setJobs] = useState<Job[] | "failed" | null>(null);
  const load = () =>
    fetch("../api/jobs")
      .then((r) => (r.ok ? (r.json() as Promise<{ jobs: Job[] }>) : Promise.reject(r.status)))
      .then((body) => setJobs(body.jobs), () => setJobs("failed"));
  useEffect(() => void load(), []);

  if (jobs === null) return <Spinner label="Loading" />;
  if (jobs === "failed") {
    const retry = <Button onClick={() => void load()}>Try again</Button>;
    return <EmptyState title="The questions could not be loaded" action={retry} />;
  }
  if (jobs.length === 0) return <EmptyState title="No questions yet" />;
  return (
    <ul className="jobs">
      {jobs.map((job) => (
        <li key={job.id}>
          <span>{job.title}</span>
          <Badge tone={BADGE[job.status].tone}>{BADGE[job.status].label}</Badge>
        </li>
      ))}
    </ul>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
```

`ui/style.css`, for your own elements only (*Theme*):

```css
.jobs { max-width: 40rem; margin: 2rem auto; padding: 0; list-style: none; }
.jobs li { display: flex; justify-content: space-between; gap: 1rem; padding: 0.625rem 0; border-bottom: 1px solid var(--ui-line); }
```

- **Imports.** `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client` and `@prismshadow/penguin-ui` (no subpath), plus your own files under `ui/`, named with `.js` as NodeNext asks (`./list.js` for `list.tsx`). Anything else fails the load, naming the import: another npm package, a source file outside `ui/` (the handler's included: copy a shared type instead), a CSS import (`import "./style.css"`: link it in the HTML), and `x.ts` or `x.tsx` beside an `x.js` of the same name.
- **Did it load.** A page's error, a broken import rule as much as a type error, lands in `.build/status.json` like the handler's and starts with `ui/<file>:<line>:<col>`, e.g. `ui/app.tsx:14:31 TS2322 …`; the previous version, pages included, keeps serving. The options are the server's (`strict`, ES2022, NodeNext, `jsx: react-jsx`, the DOM's types), so there is still no `tsconfig.json` to write.
- **Exact props.** On a load with a `.tsx`, the server writes the types pages compile against into `.harness/ui/`: search `.harness/ui/node_modules/@prismshadow/penguin-ui/index.d.ts` for a component or a prop that `reference/components.md` lacks, instead of guessing. The other packages there (`react-markdown`, `zustand`, …) are only what those props name: a page still cannot import them. Unlike `plugin.d.ts`, `.harness/ui/` is no record: the server rewrites it whenever the copy it serves changes, so never edit it. If a load with a `.tsx` leaves no `.harness/ui/` and no error, this harness predates TSX pages; if it fails saying this server has "no page runtime", it has none (a source checkout whose Web App was never built, say). Either way, write the page in plain JS.
- **One kind per workbench.** Once `ui/` holds a `.tsx` file, every HTML page under it gets the components' stylesheet instead of `/workbench-ui.css`, so plain pages beside it lose their `wb-*` look: convert a workbench's pages together.
- **The page SDK** (*Follow the Agent live*) is served, not a file under `ui/`, so a literal `import("../sdk/workbench.js")` fails the check. Import it through a variable, which the compiler leaves alone, and type what you call:

```tsx
const SDK_URL: string = "../sdk/workbench.js";
type PageSdk = { abortSession(sessionId: string): Promise<boolean> /* followSession, … */ };
// null: an older server without the page SDK; keep polling.
const loadSdk = () => import(SDK_URL).then((m) => m as PageSdk, () => null);
```

### Theme

A workbench page is a separate document, so it inherits nothing from the app's stylesheet by itself. The Web App stamps the app's look onto the page's root on every load and every appearance change: `light`/`dark`, `data-theme` (`modern`, `geek` or `github`), `data-accent` (only when the theme paints that accent), `data-font-latin`, `data-font-cjk` and `data-font-mono`, the root font size, every `--ui-*` token of the app's token contract resolved as an inline style, and the app's bundled fonts with the user's own. Take every colour and font from the variables below and the page follows the user through every theme, accent, font and light/dark change; hardcode them and it clashes in one theme or another. Pick a status tone the way the app does: there is no busy tone, so a running item is `success` with the word "Running", waiting or queued is `attention`, failed is `danger`, and finished is `done` or `neutral`.

**A TSX page** (*Pages in TSX*) gets the components' stylesheet from the server, and the Web App leaves `/workbench-ui.css` out of it: no `--wb-*` variables, no `wb-*` classes. The components follow the theme by themselves and take their look from props such as `variant`, `tone` and `size` (`<Badge tone="done">Resolved</Badge>`). Style your own elements in a stylesheet of your own, under class names of your own, reading the tokens the components paint with: `--ui-canvas`, `--ui-surface`, `--ui-fg`, `--ui-fg-muted`, `--ui-line`, `--ui-accent`, `--ui-accent-fg`, `--ui-radius-md`, `--ui-font-mono`, `--ui-tone-<tone>-fg`, `-bg` and `-line`, and for a focus ring the whole line, `outline: var(--ui-focus-ring)`. No Tailwind classes on your own elements: only the classes the components use are compiled, so some would work by chance and the rest silently do nothing. No rules on bare elements (`button`, `input`, `table`): yours would beat the components' own, which sit in cascade layers, and for the same reason never link `/workbench-ui.css` into a TSX page.

**A plain-JS page** gets `/workbench-ui.css` injected first in the head: a base stylesheet that styles plain HTML (headings, lists, forms, tables, code) to match the app and exposes `--wb-bg`, `--wb-surface`, `--wb-fg`, `--wb-muted`, `--wb-border`, `--wb-hover`, `--wb-accent`, `--wb-accent-fg`, `--wb-radius` (a box radius, not a pill), `--wb-font`, `--wb-mono`, the tone colours `--wb-tone-<tone>-fg`, `-bg` and `-line`, plus the classes `wb-primary` (a button), `wb-card`, `wb-rows`, `wb-row`, `wb-muted` and `wb-badge`, a status pill coloured by `data-tone` (`neutral` without one), e.g. `<span class="wb-badge" data-tone="done">Resolved</span>`. The `--wb-*` names are only ever added to, never renamed. The `--ui-*` tokens underneath are readable too, but they follow the app's token contract and can be renamed with it, and as inline styles on the root no stylesheet of yours overrides them: to restyle, redeclare `--wb-*` on `:root`. Your rules for an element or a class win over `/workbench-ui.css`, except that a `wb-primary` button keeps its colours; so any other button without a background, or with one of yours, needs its own hover. Write no `outline: none` for `:focus` without a ring of your own. Linking `/workbench-ui.css` yourself makes the page look right when opened outside the app too.

**The page is see-through.** In the app a page's body paints nothing, so whatever the app shows under the chat — the theme's page colour, the Frost sheet, the user's wallpaper — shows through the page as it does under the conversation. Leave the body without a background to keep that. For a solid sheet (a drawing surface, a page that must not show an image behind it), paint the app's opaque page colour yourself: `body { background: var(--wb-canvas); }` on a plain page, `var(--ui-canvas)` in a TSX page's stylesheet. A background your own rules set always wins. Cards, inputs and buttons keep their own fills.

**A page can put its title and buttons on the app's top row.** In the app's window every page has them there. Yours keeps its own header unless you ask for the row: set `"titleRow": true` beside `src` in the tab's `renderer.iframe`, then post the whole row when the page starts and again each time anything on it changes. The app draws it in its own style and tells you what was pressed.

```js
parent.postMessage({ type: "penguin:title-row", row: {
  title: "Harbour plan",
  status: "Saved",                                   // optional, a few words beside the title
  back: { id: "decks", label: "All decks" },         // optional, the arrow before the title
  buttons: [
    { id: "file", label: "File", menu: [[{ id: "new", label: "New…" }], [{ id: "save", label: "Save", shortcut: "⌘S" }]] },
    { id: "list", label: "History", value: "3", choices: [{ value: "3", label: "Tide tables" }] },
    { id: "rail", label: "Ask AI", icon: "panel", pressed: true },
    { id: "present", label: "Present", icon: "play", primary: true },
  ],
  disabled: false,                                   // true while a dialog of yours is open
} }, location.origin);

addEventListener("message", ({ source, origin, data }) => {
  if (source !== parent || origin !== location.origin || data?.type !== "penguin:title-row-press") return;
  press(data.id, data.value);                        // `value` only for a list of choices
});
```

- `buttons` holds buttons, menus (`menu`, groups of entries) and lists (`choices` with the `value` that holds). `icon` is `panel` or `play`; `primary` marks the one main action. Every button and entry takes `disabled`, and each `id` is used once. A text field never goes on the row: leave a search field in the page.
- A message replaces the one before it: say all of the row again, with the buttons that are there now. `row: null` takes it back.
- While the row shows what you said, the page's root has `data-title-row`. Put your header away with it, `:root[data-title-row] .page-header { display: none }`, and keep the header itself: a dock, a phone, the full page and an older app show no such row and set no attribute.
- Until your first message the row has the app's name, so use the same name as the title of the first screen.

Keep empty alerts hidden. A component rule such as `.notice { display: flex }` overrides the browser's default `[hidden]` styling; the shared stylesheet preserves `[hidden]`, and standalone custom CSS should do the same. Check both empty and populated states.

### Tabs are contributions

Each entry under `WebModule.sessionTabs` is one tab beside the chat: `key` (unique in the workbench, part of the full-page URL), `title` / `titleZh`, and a `renderer` whose `iframe.src` is a file under `ui/`. The renderer is always `iframe` — the host draws no page of its own for a workbench — and a tab naming any other fails the load, naming the contribution. Several entries make several tabs; none makes a server-only workbench. It is the same slot, written the same way, a plugin contributes to — the host opens it to workbenches and scopes the tab to this Agent. A slot the host has not opened (`WebModule.pages`, say) is refused by name.

## Operate with plugin host

### The host

`WorkbenchHost` (published as module `Host`) speaks the SDK's verbs, scoped to the workbench's Project: `listAgents()` returns the Project's Agents as `{ agentId }[]`; `createSession({ agentId?, approvalMode?, model? })` opens a Session of this Agent — or of another Agent of the same Project — and returns `{ sessionId }`; it runs on the Project's default model unless `model` (`{ provider, modelId }`, a model of the Project's catalog, such as one the user chose with the page SDK's `chooseChatModel()`) names another. Every tool call in it runs (`allow-all`) unless `approvalMode` is `"deny-all"`, which denies them all: pass it for a Session that only talks — a character, a game host, anything that hands the model the user's words or a text the user imported — and say in its prompt as well that it has no tools. No other mode is accepted: nobody is there to answer an ask. These Sessions carry source `workbench` and are automatically archived from the main chat sidebar; your list still reads and runs them through the host. `sessionTitle(sessionId)` returns the current generated title (or `null` before one exists); `run(sessionId, [{ text: "…" }])` — the SDK's `session.run`, its input items spelled out because a workbench has no package to import `userText` from — runs one turn in a Session, new or existing, and returns `{ sessionId, queued }` once it has started (a busy Session queues it as a follow-up; the Agent hears it as a message from the server, not from a person); `sessionStatus(sessionId)` says `idle` / `running` / …; `await sessionResult(sessionId)` returns a snapshot of the latest task (see *Background jobs*); `subscribe(sessionId, listener)` hands the listener the Session's AMSP records as they are written, live only, and returns the function that stops it (see *Follow the Agent live*); `getState()` / `setState(doc)` over `state.json` (`getState()` is `unknown`: narrow it); `dataPaths(level?)` returning the workbench's own folders `{ dataDir, cacheDir, stateDir }` at the `agent` (default), `server` or `machine` level, and `socketPath(name, level?)` for a local socket in that `stateDir` (see *Data and storage*); `log(text)`. More modules may be listed in `penguin.modules` and named as `children` of `Workbench`, with their own `requires` between them — the tree is checked as a whole.

### HTTP

HTTP, all under `/api/projects/:projectId/agents/:agentId/workbenches` (Project members only): `GET /` lists the workbenches with their `revision`, `uiRev`, `tabs` (each page's URL resolved) and current load `error`; `GET /:id/ui/*` serves a file of `ui/` (there is no default document — a tab names its page), or, for a `.js` with no such file, what the server emitted from the `.tsx` of that name; `GET /:id/sdk/ui/*` serves React, the components and their stylesheet to TSX pages, through the import map the server writes into them; any method on `/:id/api/*` reaches `handle` — JSON by default in both directions (`req.body` parsed, `{ status?, body? }` answered as JSON), and anything else when you say so: a non-JSON request body arrives as `req.bytes` (a `Uint8Array`; `req.headers` has its `content-type`, never the app's cookie), and a response that names a `content-type` in `headers` sends `body` as the string you wrote, or `bytes` for binary, or `stream` — an async iterable (an `async function*`) of strings or `Uint8Array`s, each chunk written to the client as you yield it, which is how server-sent events and a model's token-by-token answer get through without waiting for the end (relay an upstream stream by yielding its chunks; a `finally` in the generator runs when the client goes away — though a generator parked inside an `await` only gets there once that await settles, so give a relay its own timeout rather than trusting the disconnect) — with `location` + a 3xx status for a redirect. That is how a handler serves a page it renders, an upload, a download, or the pages of a program it runs on this machine: fetch `http://127.0.0.1:<port>/…` from the HANDLER and return what came back — never put `127.0.0.1` in a page, because the page runs in the user's browser, which may be on another machine than you are; `GET /:id/sdk/workbench.js` and `GET /:id/sdk/amsp.js` serve the page SDK (the `@prismshadow/amsp` browser build of the server answering, see *Follow the Agent live*); `POST /:id/reload`; `GET /:id/history` lists its versions, newest first and at most 50, each `{ revision, commit, savedAt }` — the commits of `agent_state.git` that changed its folder; `POST /:id/rollback { revision }` makes the source exactly that listed version (code only — `state.json` stays) and reloads, which records the restore as the newest version. `DELETE /:id` removes the folder, `state.json` included, and records the removal, so its earlier versions are no longer listed, even if the id comes back. `POST /archive { dataBase64, overwrite? }` imports one workbench's source from a zip and loads it, answering `201 { workbench }` with the load's `error` (an id that exists answers 409 `workbench_exists` unless `overwrite` is true, which replaces the source and keeps `state.json`; a zip holding `state.json`, a dot entry, `node_modules`, a link, or a name git refuses or Windows cannot hold is refused before anything is written), and `GET /:id/archive` downloads the source as a zip that imports back unchanged. From a page directly under `ui/`, call your handler with a relative `fetch("../api/…")` and import the page SDK with `import("../sdk/workbench.js")`; the Web App shows each page in its tab and reloads it when `uiRev` changes.

### Undoing, reverting, removing

When the user asks to undo the UI, revert it, clean it up or get the chat page back the way it was, they are asking you to TAKE SOMETHING AWAY — never to build something. Do not answer such a request by adding a feature (a reset button, an undo stack, a new route). Work out which of the four below they mean; if it is not obvious from what they said, ask in one line before touching anything. List the Agent's `agent_state/workbenches/` first to see what exists: a folder with a `.plugin.json` is a plugin's installed copy (its `plugin` names the package), and for it the package is the source — you change the package and sync (*Build an app*). A folder without one is a workbench made in place, and the folder is its source. Either way the server notices within a moment and the user's tabs follow without a refresh.

1. *"Get rid of it" / "back to before there was any custom UI" / 回到没定义 UI 的状态* — remove the app entirely. Say in one line first what goes and what stays, and never remove a workbench you were not asked to remove.
   - **A plugin's app**: `penguin agent plugin rm <name> --agent-id <agent_id>` uninstalls the plugin from the Agent — its tabs and tile, and the workbench with its history, its `state.json` and its cache and runtime folders, nothing else of the Agent. The workbench's data folder (its `dataDir`, `app/data/<id>` in the Agent's folder) stays: the command prints its path, and adding the plugin again finds it. Add `--delete-data` only when the user asks for that data to go too. It takes the Project owner: if it is refused, ask the user to select **Uninstall** on the Agent's Plugins tab, whose confirmation has an unticked box that deletes the data as well. Then `penguin plugin remove <name>` takes the package off the server; a link goes and the directory stays. Leave the package directory unless the user asks you to delete it.
   - **A workbench made in place**: delete its folder `agent_state/workbenches/<id>/`. Leave `agent_state.git` alone: it holds the history of every workbench, not only this one. A folder deleted by hand keeps its listed history: a workbench made again under that id shows its old versions. The user's *Remove* (in the tab's bar or the Agent's settings, two clicks) and `DELETE /:id` cut it, so a new one under that id starts clean.
2. *"Undo your last change" / "it was better before"* — go back to an earlier version of the CODE. With `git` installed: `git --git-dir=<App Data Dir>/agents/<agent_id>/agent_state.git log --oneline -- workbenches/<id>` lists the versions that loaded, newest first, and `git --git-dir=<App Data Dir>/agents/<agent_id>/agent_state.git show <commit>:workbenches/<id>/<file>` prints one file as it was.
   - **A plugin's app**: every sync that changed it is one of those versions, so they are the package's versions too. Write the chosen version's files back into the package's `workbenches/<id>/` (and delete the files it did not have), then sync. The user's *History → Restore* (in the tab's bar or the Agent's settings; `POST /:id/rollback`) restores the installed copy at once, but only the copy: the next sync brings the package's code back. So after a Restore, before you edit or sync again, copy the restored source from `agent_state/workbenches/<id>/` — everything but `state.json`, `.harness/`, `.build/` and `.plugin.json` — into the package.
   - **A workbench made in place**: ask the user to use *History → Restore*: it makes the folder exactly that version and the server reloads it; `POST /:id/rollback` with a `revision` from `GET /:id/history` does the same (see *HTTP*). Or write the version back yourself: `git --git-dir=<App Data Dir>/agents/<agent_id>/agent_state.git --work-tree=<App Data Dir>/agents/<agent_id>/agent_state checkout <commit> -- workbenches/<id>`, after which the server reloads it and records it as the newest version. Files added since that version stay, because git writes back only the files the version has: delete them yourself, or use the app's Restore, which is exact.
3. *"Remove that tab" / "I only want the first page"* — delete its entry under `WebModule.sessionTabs` in the workbench's `package.json` (and its page under `ui/` if nothing else uses it): in the package and then sync, or in the folder of a workbench made in place. With `"contributes": {}` the workbench keeps its server code and has no UI at all.
4. *"Bring back the data"* — you cannot: `state.json` is never part of a version (restoring code leaves the data as it is, and so does a sync) and it has no history of its own. Say so plainly rather than inventing a recovery.

One constraint follows from 4, and it is a constraint on you, not a task to go and do: the workbench's data is only ever changed through `host.setState` from its handler. Never edit or delete `state.json` by hand — not to reset a board, not to fix a record — because what you overwrite is gone for good.

Your handler's responses are served from the app's own origin, so anything you echo back from a request is executed there: escape what you put into HTML, and treat a value that came in over `/api/*` as untrusted even though only Project members can reach it.

### Filling the app

A page can be shown as the whole app — no sidebar, no chat, no tab strip — at `/app/<project>/<agent>/<workbench>[/<tab key>]` (the workbench's first tab when no key is given): the tab's *Fill the app* button goes there, `penguin web --app <project>/<agent>/<workbench>[/<tab key>]` opens the browser straight onto it, and the page itself can ask with `parent.postMessage({ type: "penguin:fill-app" }, "*")`. The floating *Exit full screen* button returns to the same Agent and workbench tab. The command palette also offers *Exit full page*. Its chord is Ctrl+Alt+P (⌥⌘P on macOS) unless the user rebound it under Settings › Keyboard. A key pressed inside the page reaches the app only when the page has not handled it, so a page must not intercept that chord.

### Its place in the address

A page with places of its own — a list, one item, a filter — can keep where it is in the app's address, so a reload, a link, Back and Forward come back to it. The window's address is `/apps?app=<agent>/<workbench>&at=<place>` and the full page's `/app/<project>/<agent>/<workbench>[/<tab key>]?at=<place>`: `at` is a path and query inside the page, starting with `/` (at most 2048 characters, URL-encoded in the address; its root is no `at` at all). Two messages carry it, posted between the page and `window.parent` on the app's own origin:

- `{ type: "penguin:location", at }` goes both ways. The frame's `src` carries the starting place as its fragment (`#<at>`; no fragment is the root), so read `location.hash` when the page starts. Post `parent.postMessage({ type: "penguin:location", at }, location.origin)` each time the page moves inside itself: the host replaces `at` in its address without adding a history entry, so move with `history.replaceState`, never `pushState`. When the host's own address moves (Back, Forward, a pasted address) it posts the same message to the page, which goes there without reloading. An address with no `at` (the tile, the sidebar) brings a running window back where the page already is. A workbench of several pages keeps one place: switching to another page starts that page at its root.
- `{ type: "penguin:navigate", to }` asks the host to take the user to `to`, a path of the Web App that starts with a single `/` and is not under `/api/` — a conversation, `/chat/<sessionId>`, say. The window is minimized first and keeps running, so Back returns to it. A minimized window's request is ignored.

The host takes either message only from its own frame and origin; take one only when `event.source === window.parent` and `event.origin === location.origin`. A page that posts neither is shown as before. The page's root element also carries `lang` (`zh-CN` or `en`) and `data-project-id`, kept current when the user switches language or Project, beside the theme the host writes into it.

### The App Center

The App Center (`/apps` in the sidebar) is the Project's home screen: a grid of tiles, each a workbench's icon and name, that open the workbench in a window over the grid (or full screen from the tile's menu). The user arranges the tiles and folders themselves. Every workbench with a tab is on it unless its `package.json` says otherwise; `penguin.appCenter`, beside `penguin.version` and `penguin.modules`, says how it is shown:

```json
"penguin": {
  "version": "2026.11.29.1",
  "appCenter": { "title": "Tickets", "titleZh": "工单", "icon": "ticket", "iconHue": "amber", "colorIcon": "ui/icon.svg", "tab": "main" },
  "modules": [ … ]
}
```

- `show` is optional: `false` keeps the workbench off the App Center, which is what a user who asks for no tile wants; without it, or without `appCenter`, the workbench is shown.
- `title` and `titleZh` are optional, at most 60 characters each; without them the shortcut takes the first tab's titles, then the package name.
- `icon`: set it. It is a [Lucide](https://lucide.dev/icons) icon id, the kebab-case name at the end of the icon's lucide.dev page (`receipt`, `calendar-days`, `file-search`, `square-kanban`). Every tile draws it on a tinted rounded square: 48 px in the App Center, 16 px in the sidebar and the app pickers, a pale tile with deep ink in the light theme and the reverse in the dark. The server checks only the shape (lowercase words joined by hyphens), so spell an id that exists: one Lucide lacks draws the default icon, as does no `icon` at all (a drawing and hue picked from the workbench id). An image path under `ui/` (the earlier form) still loads but no tile draws it; the tile's picture, when you want one, is `colorIcon`.
- `iconHue` is optional: one of `red`, `amber`, `green`, `teal`, `blue`, `violet`, `pink`; without it the workbench id picks one. Anything else is a declaration that does not hold up.
- Choosing the icon (the rules of the kit's App icons guide, /design/app-icons on the kit site):
  - Draw what the app does, not its name or format: an expense log is `receipt`, not `notebook`; a release calendar `calendar-days`; a citation checker `quote`. Prefer a concrete object (`file-search` over `search`).
  - Never an icon that only says "an app": `sparkles`, `box`, `package`, `app-window`, `layout-grid`, `blocks`, `puzzle`, `star`, `zap`.
  - Never a built-in app's icon: `layers` (Models), `shopping-bag` (Plugins), `server` (Machines), `coins` (Cost Center), `brain` (Memory), `activity` (Task Manager), `square-terminal` (Terminal), `globe` (Browser); take a neighbour such as `chart-line`.
  - Hue by meaning, only when one fits: `red` dates and deadlines, `amber` boards and documents, `green` money and growth, `teal` the web and reading, `blue` data, search and infrastructure, `violet` models, writing and review, `pink` images and media. Otherwise leave `iconHue` out. A hue never means a status (red is not "failed").
- `colorIcon` is optional: the app's full-colour icon, a file under `ui/` — SVG, PNG, JPEG, WebP, GIF or AVIF, at most 256 KB, served as an image (never put into the page as markup), never a monochrome SVG. The server checks its bytes, so its extension must match what it is (`.jpg` or `.jpeg` for JPEG), and an SVG must be plain (no script, animation, event handlers, links or external references). It fills the App Center tile and the sidebar's round mark edge to edge, so draw it as a full-bleed square — no rounded corners, border or drop shadow of its own; the tile rounds and shades it — whose subject still reads at 20 px. A bad `colorIcon` costs only itself: the tile draws `icon` instead and `.build/status.json` lists the fix in `hints`. Docks, launchers and the `+` menu keep drawing `icon`, so give an app both.
- `tab` is optional: the key of the tab the shortcut opens; the first tab without it.

When you build an app, give it a `title`, a `titleZh`, an `icon` and a `colorIcon` so its tile reads well, and leave `show` out unless the user asks for no tile. While the server is loading your files the tile shows a building ring and does not open; a failed load leaves it marked, and its menu shows the error from `.build/status.json`. A declaration that does not hold up does not stop the load: the workbench loads, has no shortcut, and `.build/status.json` lists the fix in `hints`. A tile installed from a plugin links to the plugin in the market. The user turns the shortcut on or off with the switch on the workbench's row in the Agent's settings, which rewrites `penguin.appCenter.show` in the installed copy and records a version: read that file before editing it again, and for a plugin's app carry the value into the package's workbench `package.json` before your next sync, or the sync turns it back. For an administrator the App Center also lists the apps of the Project's connected machines, each labelled with its machine; one out of reach keeps the tiles it last showed, which do not open until it answers again.

## Data and storage

Keep each kind of thing where it belongs:

| Kind | Where it lives | What belongs here |
| --- | --- | --- |
| Secrets | Agent Vault (`penguin config vault`) | API keys, tokens and credentials — never in config files or data folders |
| Configuration | `PluginConfig` / `PluginConfigProvider.groups` | Text key-value pairs and structured settings |
| A workbench's small state | `host.getState()` / `host.setState()` (`state.json`) | Session ids, metadata, what the page last showed |
| A workbench's files | `host.dataPaths().dataDir`, through `node:fs` | Documents the user edits and the Agent changes, uploads, media, exports — never code |
| A workbench's cache | `host.dataPaths().cacheDir` | What can be made again: thumbnails, intermediate renders |
| A workbench's runtime files | `host.dataPaths().stateDir` | Unix sockets, pipes, locks |
| What every copy of an app shares | `host.dataPaths("server")` or `("machine")` | A model's weights, a tool's binaries, a small local server — never anything one Project must not see |

### Adding configuration

Use PenguinHarness's built-in configuration mechanism rather than writing standalone config files to the filesystem, unless an external tool requires its own file format:

- **Plugin settings.** Contribute a settings group schema to `PluginConfigProvider.groups` (`string`, `secret`, `boolean`, `number`, `enum`, `list` or `table` fields) so the plugin's **Options** page (its card on the **Plugins** page opens it) renders and validates it; read values and watch live edits through `PluginConfig` (`get(group)` and `watch(group, cb)`).
- **Secrets.** Store per-agent secrets in the Agent Vault (`penguin config vault set --key <NAME> --value <value> --agent-id <id>`), which injects them into shell subprocesses as environment variables.

### A workbench's folders

`host.dataPaths(level?)` returns three folders of the workbench's own, outside its source folder and made by the time it returns. The handler runs in the server process with Node's modules typed for it, so it reads and writes them with `node:fs` like any Node program and serves what its page needs from its own routes; the host has no file API. The Agent edits the same files with its own file tools, so a document the user edits in the page and asks the Agent to change is one file on disk:

```ts
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const { dataDir } = host.dataPaths();
const deck = path.join(dataDir, "deck.json");
// A route of your own: the page PUTs the deck, written whole (a temporary name, then rename).
await writeFile(`${deck}.tmp`, JSON.stringify(body));
await rename(`${deck}.tmp`, deck);
// Asking the Agent to edit it: name the path in the run's text.
await host.run(sessionId, [{ text: `${request}\n\nDeck file: ${deck}` }]);
// Noticing the Agent's write: compare mtimeMs and size on a timer while a page is open.
const { mtimeMs, size } = await stat(deck);
```

- `dataDir`: files kept for good. `cacheDir`: what can be made again, never exported. `stateDir`: runtime-only files — Unix sockets, pipes, locks — never exported. A Unix socket path holds at most 103 bytes (macOS's limit; Linux allows 108), so listen on `host.socketPath("dev.sock", level?)`, which throws naming the limit when the path would be longer. On Windows it answers a named pipe, `\\.\pipe\penguin-…-dev.sock`, which is no file on disk: `net.createServer().listen(host.socketPath(…))` works on every platform. The state folder survives a restart, so unlink a stale socket before listening.
- **Choose the level by who shares the files.**
  - `"agent"` (the default) is this Agent's copy of the app: `<agent>/app/{data,cache}/<id>/`. The Agent edits these files with its own file tools, even in a sandbox. The Agent export carries `dataDir` only with **With their data**. Removing the workbench removes all three folders; uninstalling its plugin keeps `dataDir` unless the uninstall asks to delete the data. The user's documents go here, and nothing private goes anywhere else.
  - `"server"` is every copy of the same app on this server, across its Projects and Agents: a TTS model's weights, a local language model. It lives under the data root's `app/`.
  - `"machine"` is every PenguinHarness on this computer for this OS user (the installed app and a dev instance alike): a minimal server one computer runs once. It lives under `~/.penguin/machine/`. Other OS users never share it: anything they need is a system package an administrator installs.
  - The two shared levels are never exported and never removed with a workbench; a user clears them by hand. Only an app installed from a plugin has them, since the plugin's name is what makes two copies one app; a workbench made in place gets an error and keeps to the agent level.
  - Only the handler writes the shared levels. The Agent's sandboxed commands may read them but not write them, so a download step or a long-running process for them runs from the handler: `fetch`, or a child process it spawns. Anything written there is seen by every Project's copy of the app, so store only what is the same for everyone.
- A write in these folders reloads nothing and records no version; restoring a version or updating the plugin leaves them alone. Removing the workbench removes its agent-level folders, and so does uninstalling its plugin with its data (`--delete-data`); a plain uninstall keeps `dataDir`. Say so before a removal that would discard documents the user made.
- Under a `workspace-write` sandbox the Agent's commands can write the agent-level folders. So the handler never follows a link the Agent may have left: `lstat` a path before reading or writing through it, and refuse a link or a path that leaves the folder. The host itself refuses a link where one of the folders belongs.
- The handler names every path it gives the Agent. Never have the Agent work a path out from its `# Environment` block, and never put code in these folders.

## Test a plugin

### Unit testing using vitest

Unit tests live under `test/*.test.ts` in the plugin package and run with `vitest run` (`"test": "vitest run"` in `package.json`), without starting a server or a desktop shell.

- **Declarations and shipped files.** Rebuild `ifaces.json` first (`penguin plugin build`, or the package's own `build`), then check what the package declares: pass each skill directory under `skills/` to `validateSkillDir(dir)` from `@prismshadow/skills` (it validates `SKILL.md` frontmatter and body and returns `[]` on success), and pass the package directory to `readLibraryPackage(dir)` from `@prismshadow/penguin-core` to run the same checks the plugin library runs on load (version, `ifaces.json`, card fields, icon bytes, hook manifest and MCP declarations).
- **Module logic.** Import your module functions directly and test command arguments, profile builders, parsers and failure paths with injected probes or mocked child processes so the suite runs deterministically on any host.

### E2E testing using electron

End-to-end tests drive a real PenguinHarness desktop shell over Playwright's Electron channel (`_electron.launch`, wrapped by `@penguinharness/penguin-testing-electron`) so UI contributions and registered capabilities are verified in an actual window instead of a mock:

1. **Prepare an isolated instance.** Point `PENGUIN_HOME` and `PENGUIN_BROWSER_DATA_DIR` at a persistent path under the repository root — `<repo>/.data/penguin-testing-electron/penguin` and `<repo>/.data/penguin-testing-electron/chrome` (add `.data/` to `.gitignore`) — and seed project config and credentials from the current harness so the shell boots without interactive prompts and nothing of the user's own data root is touched.
2. **Launch the shell and take the window.** Start Electron on the desktop entry with `_electron.launch` (or `launchHarness()` from the testing driver) and await `app.firstWindow()`, which returns a standard Playwright `Page`.
3. **Install, assert, and clean up.** Link or install the plugin under test into the running instance, assert the rendered UI and behavior with Playwright locators and `expect` (or run the plugin's `@Component()` `TestUnit` declarations in the shell), then remove the plugin and close `app` in `finally` so the instance returns to a clean state. On Linux, run headless under Xvfb and skip cleanly (`describe.skipIf`) when no display is available.

### Integration testing using a separate penguin instance

An app's workbench is tested against the host it runs in (the check helper above). A plugin package you are building for others is tested the same way every deployment will see it: loaded by a real server through the plugin prefix. Run that against a **separate instance**, never against the user's own data root:

1. Start an isolated instance with its own data root, on a free port. Pick a path to keep using, not the user's data root and not a temporary directory — a `.data/` directory inside the repository you are building the plugin in, for example `.data/penguin-plugin` (add it to `.gitignore`). The install cache, the linked plugins and the instance's own state are worth keeping across rounds of testing, and a directory the system may clean loses them:
   ```bash
   PENGUIN_HOME=<repo>/.data/penguin-plugin penguin server --port 7365
   ```
   `PENGUIN_HOME` moves the whole data root (`~/.penguin/data` by default) — a fresh one has no Project, no agents and no server yet, so nothing of the user's is touched. The first boot prints the first-login link; `penguin auth login --server http://127.0.0.1:7365 --user-id admin` signs in and sets a password. Between test rounds, stop the server with `penguin server stop --root <repo>/.data/penguin-plugin` (or Ctrl+C the supervisor) and start it again on the same `PENGUIN_HOME`: the linked plugins and everything the instance recorded are still there.
2. Build the package and link it into that instance's plugin prefix — no publishing, no copying; the directory stays where you are editing it:
   ```bash
   penguin plugin build /path/to/your-plugin
   PENGUIN_HOME=<repo>/.data/penguin-plugin penguin plugin link /path/to/your-plugin
   ```
   Any kind of plugin links: server modules, or Skills, hooks, MCP servers and workbenches alone. The command reads the directory as a plugin package first (a `package.json`, a built `ifaces.json`, contributions that pass the library's checks — the same read an install goes through) and refuses in place with the reason if it is not one. A link is a symlink into `<PENGUIN_HOME>/plugins/node_modules/`; the loader follows it to the real directory, so the loaded plugin is the files you are editing. It does not run the package's install scripts; dependencies you need are yours to install in the package directory.
3. List the plugin where a Project can load it: on the Web App's **Plugins** page of that instance (install it on an agent from the library, or add it to the Project when the package carries server modules), or through `penguin plugin list --server http://127.0.0.1:7365`. A Project change re-assembles the App without a restart; the **Plugins** page row shows the version read from your directory, and a link row is marked as linked.
4. Exercise the capability for real, then edit and reload: the Skills, hooks and workbenches a package contributes install on an agent (`penguin agent plugin add <name> --agent-id <id>`) — start a chat and check the behavior; the server modules it lists load with the next App — check the row's status and the server log. After an edit, rebuild `ifaces.json` if the declaration changed (`penguin plugin build`), then add it to the agent again or re-list it so the copy is refreshed; the page reads the new version straight from the directory. `penguin plugin remove <name>` removes the link and its record and leaves your directory untouched.

## Sharing a plugin

The package is the same whatever way you share it: an npm package whose `package.json` carries npm's own fields only, whose entry declares its card, Skills, hook package, MCP servers and workbenches, whose default export may list the server modules it adds, and whose build writes that declaration into `ifaces.json` — the table every reader reads instead of running the package. Build and test it (*Test a plugin* above) before sharing. A package others build without PenguinHarness needs a build of its own: `"scripts": { "build": "penguin-kit build --project tsconfig.json --out ifaces.json" }` with `@prismshadow/penguin-core` and `typescript` in its `devDependencies`. Raise its npm `version`, and each changed workbench's `penguin.version`, before you share a change.

Where plugins come from — four sources, four rules, which are also the four places a plugin you built can go:

1. **The harness's own modules** are not yours to list or submit: they live in the main packages today and are being regrouped into per-function modules (the open pull request Prism-Shadow/penguin-harness#1550), and they will land in the repository's plugin library directory — they are part of PenguinHarness itself, not someone else's package. Yours is not one of these unless you are building the harness.
2. **Built-in plugins** ship with PenguinHarness — one npm package per plugin, most of them developed in this repository under `plugins/`, the rest published from other repositories and pinned to one release — and are listed by category in the built-in library. They are already on the computer or server, so installing one on an agent downloads nothing and works offline. A plugin built around someone else's product carries a `use-` prefix (`use-firecrawl`), and a self-evolution toolkit's name ends in `-rsi-toolkit`.
3. **Third-party plugins** are collected into the plugin index — one entry per pull request, under that repository's submission protocol (CONTRIBUTING.md is the authority; the steps are below). The server merges the index with its built-in list on the **Plugins** page; an entry is for discovery only, and the package still installs from the channel the entry names.
4. **Your own or unlisted plugins** need no index at all: link a local directory into the server's plugin prefix with `penguin plugin link` — the directory stays where it is, referenced in place, loaded through the same path as an installed plugin (see *Integration testing using a separate penguin instance* above for the mechanics) — or upload a copy with `penguin plugin install <directory>`, as an app's package is (*Build an app*); for a published package, install it by npm name.

**Listing in the index** (for anyone besides you) — the protocol's authority is the index repository's [CONTRIBUTING.md](https://github.com/Prism-Shadow/penguin-harness-plugins/blob/main/CONTRIBUTING.md); these steps drive it and do not restate its rules, and when they disagree, it wins:

1. **Check one channel exists.** The entry needs at least one source the harness can fetch the tarball from: npm, or a `[[channels]]` table pointing at a GitHub release (or any tarball URL), per the index repository's `docs/manifest.md`. CI fetches each URL and checks the bytes hash to the entry's `integrity`; publish exactly those bytes. Entry-side facts (ESM, a loadable entry with an `activate` export, a license) are CI's to check — you fix what CI reports.
2. **Let the tooling write the entry.** In a checkout of the index repository, run `pnpm install && pnpm new-entry <name>@<version>` for an npm channel. For a channels-only entry, write the `manifest.toml` yourself following `docs/manifest.md` (no `package-lock.json`). Never edit `integrity`.
3. **Fill in `categories`** (1–3, from the index repository's `docs/categories.md`) **and `owners`** — the GitHub handles allowed to change this entry later, including yours. Everything else the tooling wrote; leave it.
4. **Run `pnpm validate && pnpm check-npm`** and fix what they report. Nothing here executes a submission's code.
5. **Open one pull request with exactly one entry** and stop there — review is human, CI decides the mechanical questions.

Later: a new version is a new entry beside the old ones; moving is not possible — the path is its name, version and content; yanking and ownership transfers are in CONTRIBUTING.md. Changing this skill's sharing sections means keeping them in step with CONTRIBUTING.md — one change carries both.

**The other three ways** need no pull request: add it to the repository's `plugins/` tree if it should ship with PenguinHarness (a proposal and a review, like any change to the repository); or leave it local and `penguin plugin link` it on the machines that need it; publish to npm (any name, your own scope included) for an installable-by-name release.
