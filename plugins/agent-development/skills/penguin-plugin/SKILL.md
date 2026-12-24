---
name: penguin-plugin
description: Use whenever the user wants an app, tool, page or other UI inside PenguinHarness, the web-design Skill's Workbench answer included — by default built as a plugin package with a workbench (the tabs and pages beside the chat, with server code behind them), installed on an Agent and shown on the App Center — and to change it, show it as the whole app, restore an earlier version, or remove it when the user wants it gone. Also covers what a plugin package is and how to build, test, share and submit one, and a bare workbench kept in one Agent's State when the user asks for only that.
version: 2026.12.25.3
---

# Penguin Plugins

Inside PenguinHarness an app is a *plugin package with a workbench*: an npm package whose `workbenches/<id>/` holds a small module tree written in TypeScript, pages under `ui/` and a handler behind them. Installed on an Agent, the workbench is copied into that Agent's State, where the server boots it as a module tree, shows it as a tab beside the chat and as a tile on the App Center, reloads it on every change, and versions it so any change can be undone. This is the same module mechanism the server itself is built from — manifests as data, everything checked before any code runs — so a workbench that does not type-check, that was written against an interface version this server no longer fits, or whose manifests do not hold together fails to load with the problem named, while the previous version keeps serving.

The package is the source and the Agent's copy is its installation: you edit the package, and one run of the check helper brings the edit onto the Agent. A workbench can also live in one Agent's State alone, with no package, when the user asks for only that (*Just a workbench on one Agent*). The same skill covers plugin packages of every other kind — Skills, hooks, MCP servers, server modules — and how to test and share one. A workbench is not a program that reaches an agent from outside, so it takes neither of the penguin-sdk skill's two ways, and that skill's question does not apply to it.

## References

- [You meet this, read that](#you-meet-this-read-that)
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
  - [Pages](#pages)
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
- [Sharing a plugin](#sharing-a-plugin)

## You meet this, read that

A page is made of the app's own component library, `@prismshadow/penguin-kit`. Before you write one, read the files of the lines you meet: `kit/<name>.md` in this skill's directory for each part, `kit/flows/<flow>.md` for how it behaves; `starts/<start>/` is a whole app to copy (*Pages*).

<!-- generated:kit-index -->
**A whole page**

- a list people add to, change, search: **start `list`**; page-header, item, search-input, empty; flow `search-and-filter`
- figures at a glance, a report: **start `dashboard`**; stat, chart, card, table
- many things, one of them in full: **start `detail`**; item, description-list, section, timeline
- a sheet to fill in, print or save as PDF: **start `document`**; card, table, field
- settings: settings-hero, inset-group, switch; flow `forms`

**Things people enter**

- any form: labels, hints, errors: field, input, textarea, label; flow `forms`
- a number, an amount, a count: number-input
- a day, a span of days, a time: date-picker, calendar
- one of 2 to 5, in sight: segmented, radio-group
- one of many: select, combobox, native-select
- yes or no: switch, checkbox
- several labels or tags: tag-input, toggle-group
- a value on a scale, stars, a color: slider, rating, color-picker
- a file or a picture to take in: file-upload, attachment
- a password, a code, a key press: password-input, input-otp, hotkey-input
- a field with an icon, a unit or a button in it: input-group
- several steps in a row: stepper; flow `forms`
- a control that is off: info-popover; flow `disabled-and-read-only`

**Things people see**

- rows with a title and a line under it: item, motion-list, glide-highlight
- columns of data: table
- many rows to sort, filter and page through: data-table, pagination; flow `search-and-filter`
- label and value pairs, short facts: description-list, meta-line
- one figure with its change: stat, animated-number
- figures over time or parts of a whole: chart, usage-bar
- one subject in a box: card, entity-card
- what happened, in order: timeline
- folders, files, things inside things: tree, file-icon
- a state such as running, done, failed: status, badge; flow `status`
- a picture, several pictures, a film: image, carousel, video, aspect-ratio
- a person, an app, an icon: avatar, app-icon, icon
- text from a model or a file: markdown, typography, math-formula, mermaid
- code, a change to it, a log: code-block, code-editor, diff, log-view
- HTML to preview, a QR code: html-preview, qr-code
- long text or names: clamped-text, truncate, scroll-area; flow `long-content`
- text changed where it stands: editable-text, emoji-picker

**Things that happen**

- a press: button, link, copy: button, button-group, link, copy-button, toggle
- deleting something: alert-dialog, toast; flow `destructive-actions`
- more actions on one thing: dropdown-menu, context-menu; flow `choosing-a-surface`
- a short task over the page: dialog, sheet, drawer, popover; flow `choosing-a-surface`
- loading, a long wait: spinner, skeleton, progress, staged-progress, elapsed-time; flow `loading`
- nothing there yet, no hit: empty; flow `empty-states`
- something failed, a part is down: alert, empty; flow `degraded-service`
- telling that something worked or did not: toast, alert; flow `notification-hierarchy`
- a hint, an explanation: tooltip, info-popover, hover-card; flow `onboarding`
- shortcuts, a list of commands: kbd, command, menubar; flow `keyboard-shortcuts`
- putting things in order by hand: sortable-list
- finding a word on the page: find-bar

**Finding one's way**

- the page's title, its main action: page-header
- parts of one page: section, separator, toc
- two or more views of one thing: tabs, tab-bar
- details that open on demand: fold, collapsible, accordion
- a list beside the page, panes to drag: sidebar, resizable
- a way back, places to go: breadcrumb, navigation-menu, destination-grid
- a frame for a whole app of ours: app-shell, title-bar, dock, floating-panel, floating-ball, direction

**Working with an Agent**

- a chat: messages, the box to write in: message-scroller, message, bubble, prompt-input, marker, chat-header; flow `streaming-output`
- first ideas what to ask: suggestions; flow `onboarding`
- the Agent asks something: questionnaire; flow `asking-the-user`
- the Agent wants permission: confirmation, permission-rule; flow `tool-approval`
- how much it may do alone: permission-rule; flow `permission-modes`
- what the Agent does right now: tool, trace; flow `tool-calls`
- what a tool gave back: tool, changes; flow `tool-results`
- how it thinks, its plan: reasoning, plan; flow `plan-preview`
- thinking that is shown: reasoning; flow `reasoning`
- stopping, trying again: button; flow `interrupting`
- work that goes on in the background: status, progress; flow `background-tasks`
- what it changed, taking it back: changes, diff; flow `review-and-undo`
- whether it checked its work: status; flow `verification`
- who wrote what: marker; flow `agent-provenance`
- sources of an answer: citation; flow `citations`
- rating an answer: message; flow `response-feedback`
- other Agents at work for it: subagent-chip, subagent-tree; flow `subagents`
- the model, its cost: model-selector, usage-bar; flow `cost-and-usage`
- how full its memory is: context, compaction; flow `context-window`
<!-- /generated:kit-index -->

## Before you start

If the user's message only invokes this skill (e.g. "use penguin-plugin skill") without saying what the app is for, ask the user what they want it to do. Once the request is concrete, do **not** ask follow-up questions: build it end to end and list the assumptions you made in your final reply. Unless the user asks for something else, an app, tool or UI inside PenguinHarness is built as the next section says: a plugin package with a workbench, installed on the Agent the request names (the current Agent when it names none), its App Center tile on. A request for just a workbench on one Agent, or for no App Center tile, is honoured as asked. A request to undo, revert or remove the UI is the exception to building at once: work out which of the four in *Undoing, reverting, removing* is meant first.

**A workbench that uses a Skill for the user's task must open as an AI assistant.**
This applies to both packaged and single-Agent workbenches, including redesigns. Read the
task's Skill and [design the interaction](#design-the-interaction-before-writing-the-ui)
before scaffolding the page. An unrelated Skill in the same package has no bearing on the UI.

### Build an app: a plugin package with a workbench

For an app inside PenguinHarness, the Plugin host already runs the Agent; do not ask the user to choose SDK/API architecture or enable Agent API keys. The target is the Agent the request names, else the current one (the Environment's Agent ID). If the request says **new Agent**, create it first with `agent-initialization`: list existing agent ids, choose an unused id (letters, digits and underscores), and write its role. Give a contract reviewer domain instructions, not app-building skills. Inherit the current runtime unless the user specified another. Keep the resolved target id for the whole task.

1. **Write the package** in the Workspace, at `<Workspace>/<name>/`, where `<name>` is the plugin's name and its npm `name`, unscoped (letters, digits, `-` and `_`, and not the name of a plugin that ships with PenguinHarness): `package.json`, `tsconfig.json`, `src/index.ts`, `icon.svg` (*Layout*) and `workbenches/<workbench_id>/`, a copy of the nearest start (*Pages*). Every visible app needs a `WebModule.sessionTabs` contribution. Keep only source under `workbenches/<id>/`: no `state.json`, dot files or `node_modules`, which the library refuses.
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

1. Under `<App Data Dir>/agents/<target_agent_id>/agent_state/workbenches/<workbench_id>/`, put a copy of the nearest start (*Pages*).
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

To show an answer while the Agent writes it, and to learn the moment a turn ends, a page follows the Session over AMSP with the page SDK. Read [reference/follow-the-agent.md](reference/follow-the-agent.md) before you write that part.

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
ui/             the workbench's pages, TSX (see Pages), and their assets; which of them are tabs is what the manifest contributes; the App Center's `colorIcon` is a file here when the manifest names one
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
- Keep the code small, page and handler apart. Use real empty, loading and error states;
  never leave blank alert boxes or display internal errors as a successful answer.

For an assistant, [try a real request and revision](reference/editors-and-chat.md#try-it-in-the-app).
For a list, open two independent items and follow up in one. If it uses a dialog, dismiss it
with the backdrop and Escape in separate trials. Reopen each item and reload. Check that
answers stay separate, drafts survive dismissal and a long reply leaves the list usable.

### TypeScript, checked by the server

A workbench's code has no build step of yours, no `tsconfig.json` (the package's covers `src/` only) and nothing to `npm install`: the server builds one program from `index.ts` (and the `.ts` files it imports, with `.js` in the import specifier as NodeNext asks) under options it fixes itself — `strict` among them — refuses the load on any diagnostic, reporting file, line and reason, and otherwise emits into `.build/<revision>/` and imports that. `satisfies WorkbenchPackage` is what types `use.host` and `req`; without it `strict` refuses the untyped parameters. A folder holding `index.js` or `index.mjs` instead is refused outright. When `ui/` holds a `.tsx` file, the pages are a second program, checked and emitted the same way (*Pages in TSX*); a diagnostic in either refuses the whole load. Pages in plain JS are served as written and never checked.

### Types come from the harness that runs you

One machine can run several harnesses — a release, a checkout, a platform someone pushed with interfaces of its own — and none of them is a version on npm, so `@prismshadow/penguin-server/plugin` is not a package here: the first time the server loads the folder it writes `.harness/plugin.d.ts`, rendered from ITS OWN interface table, and that is what the import resolves to. Create `package.json` and a minimal `index.ts`, let the server load it once, then read `.harness/plugin.d.ts` for the exact `WorkbenchHost` this harness offers. The server then leaves `.harness/` alone: it is the record of what the workbench was written against, and a later generation of the platform is COMPARED with it, by the TypeScript compiler, both for what the workbench requires and what it provides — a host method you rely on that has since gone is a load error naming it, not a failure on the first call. To move a workbench onto the harness that runs it now, delete `.harness/` and fix what the compiler then reports. In a copy installed from a plugin, every install deletes `.harness/` and the server writes it again, so a synced copy is always checked against the harness that runs it: read the installed copy's `.harness/plugin.d.ts`, and never put a `.harness/` in the package.

### Pages

A new page is TSX with `@prismshadow/penguin-kit`, the components the app itself is made of. There is no other way for a new page: no plain JS, no `@prismshadow/penguin-ui`, no page copied from an app that is installed already, whichever way that one is built.

1. **Copy a start**, a whole app with page and handler that loads as it is: `cp -R "<this skill directory>/starts/<start>/." <Workspace>/<name>/workbenches/<workbench_id>/`. `list` for things people add to, change and search; `dashboard` for figures; `detail` for many things and one of them in full; `document` for a sheet to fill in and print. Take the one nearest to the task, then change its names, data and words. Set `name`, the tab's `id` and its titles in `package.json`, and `lang` in `ui/index.html` to the language of the page's words.
2. **For anything the start lacks**, find the line in *You meet this, read that* and read those files before you write: `kit/<part>.md`, `kit/flows/<flow>.md`.
3. **Use each part as it is.** Its look comes from `variant` and `size`. Write no `<button>`, `<input>`, `<select>`, `<dialog>` or `<table>` of your own, no box with a border and round corners where a `Card` or an `Item` belongs, and reach into no part (`[&_svg]:…`, `!`). Where a part is missing, put it together from smaller ones.
4. **Lay out with classes, without a stylesheet.** Tailwind classes work on your own elements: `flex gap-4`, `grid md:grid-cols-3`, `text-sm text-muted-foreground`. Colors come only from the theme's names: `bg-background`, `bg-muted`, `text-foreground`, `text-muted-foreground`, `border-border`, `text-destructive`; in a chart `var(--chart-1)`. Write each class out whole in the source; a name put together while the page runs does nothing.

- **The server sets up the rest**: stylesheet, fonts, light and dark, the user's theme, tooltips and the place for `toast.add(…)`. Write none of it. `createRoot(document.getElementById("root")!).render(<App />)` is enough, and `ui/index.html` loads the emitted `app.js`, never `app.tsx`.
- **Imports.** `react`, `react-dom/client`, `@prismshadow/penguin-kit`, `lucide-react` for icons and `recharts` for charts, without a subpath, plus your own files under `ui/`, named with `.js` as NodeNext asks (`./list.js` for `list.tsx`). Anything else fails the load, naming the import: another npm package, a source file outside `ui/` (the handler's included: copy a shared type instead), a CSS import, and `x.ts` or `x.tsx` beside an `x.js` of the same name.
- **Did it load.** A page's error, a broken import rule as much as a type error, lands in `.build/status.json` like the handler's and starts with `ui/<file>:<line>:<col>`, e.g. `ui/app.tsx:14:31 TS2322 …`; the previous version, pages included, keeps serving. The options are the server's (`strict`, ES2022, NodeNext, `jsx: react-jsx`, the DOM's types), so there is no `tsconfig.json` to write.
- **Exact props** that `kit/<part>.md` lacks: after the first load, search `.harness/ui/node_modules/@prismshadow/penguin-kit/index.d.ts` instead of guessing. The server rewrites `.harness/ui/`, so never edit it.
- **The page SDK** (*Follow the Agent live*) is served, not a file under `ui/`, so a literal `import("../sdk/workbench.js")` fails the check. Import it through a variable, which the compiler leaves alone, and type what you call:

```tsx
const SDK_URL: string = "../sdk/workbench.js";
type PageSdk = { abortSession(sessionId: string): Promise<boolean> /* followSession, … */ };
// null: an older server without the page SDK; keep polling.
const loadSdk = () => import(SDK_URL).then((m) => m as PageSdk, () => null);
```

### Theme

A page that takes its colors from the kit follows the user through every theme, accent, font and light/dark change by itself. Pick a status the way the app does: `<Status status="running">`, `pending` for what waits, `success`, `warning`, `error`; color stands on the icon, not on the box around it.

**The page is see-through.** In the app a page's body paints nothing, so whatever the app shows under the chat — the theme's page colour, the Frost sheet, the user's wallpaper — shows through the page as it does under the conversation. Leave the body without a background to keep that. For a solid sheet (a drawing surface, a page that must not show an image behind it), give your outermost element `bg-background`. Cards, inputs and buttons keep their own fills.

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
- While the row shows what you said, the page's root has `data-title-row`. Put your header away with it, `in-data-title-row:hidden` on the `PageHeader`, and keep the header itself: a dock, a phone, the full page and an older app show no such row and set no attribute.
- Until your first message the row has the app's name, so use the same name as the title of the first screen.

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

A page can be shown as the whole app — no sidebar, no chat, no tab strip — at `/app/<project>/<agent>/<workbench>[/<tab key>]` (the workbench's first tab when no key is given): the tab's *Fill the app* button goes there, `penguin web --app <project>/<agent>/<workbench>[/<tab key>]` opens the browser straight onto it, and the page itself can ask with `parent.postMessage({ type: "penguin:fill-app" }, "*")`. The floating *Exit full screen* button returns to the same Agent and workbench tab. The command palette also offers *Exit full page*. Its chord is Ctrl+Alt+P (⌥⌘P on macOS) unless the user rebound it under Settings › Keyboard shortcuts. A key pressed inside the page reaches the app only when the page has not handled it, so a page must not intercept that chord.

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

- **Plugin settings.** Contribute a settings group schema to `PluginConfigProvider.groups` (`string`, `secret`, `boolean`, `number`, `enum`, `list` or `table` fields) so the **Settings › Plugins** page renders and validates it; read values and watch live edits through `PluginConfig` (`get(group)` and `watch(group, cb)`).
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

Besides the checks in *Build an app*: unit tests with vitest, tests in the packaged app with Electron, and a separate instance for a package that carries server modules. See [reference/testing.md](reference/testing.md).

## Sharing a plugin

When the user wants to give the plugin to others: [reference/sharing.md](reference/sharing.md).
