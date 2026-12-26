---
name: penguin-plugin
description: Use whenever the user wants an app, tool, page or other UI inside PenguinHarness, the web-design Skill's Workbench answer included — by default built as a plugin package with a workbench (the tabs and pages beside the chat, with server code behind them), installed on an Agent and shown on the App Center — and to change it, show it as the whole app, restore an earlier version, or remove it when the user wants it gone. Also covers what a plugin package is and how to build, test, share and submit one, and a bare workbench kept in one Agent's State when the user asks for only that.
version: 2026.12.26.4
---

# Penguin Plugins

An app inside PenguinHarness is a *plugin package with a workbench*: a page and the handler behind it, in TypeScript. Installed on an Agent, it is a tab beside the chat and a tile on the App Center. The server compiles it on every change; a version that doesn't compile is refused with its errors, and the one before keeps running.

This page is all you need before you write the first file. Everything else stands behind a line of *You meet this, read that*: read a file when you meet its case, not before.

## Before you start

- If the user only names this Skill, ask what the app is for. Otherwise ask nothing: build it to the end, and list what you assumed in your answer.
- The app goes on the Agent the request names, else on the current one. For a **new Agent**, create it first with `agent-initialization`: its role describes the work, not how to build apps.
- To undo, revert or remove an app, read [undo-and-remove.md](reference/undo-and-remove.md) first and build nothing.
- **An app that does its work with a Skill opens as an assistant**: read that Skill and [agent-work.md](reference/agent-work.md) before you plan the page.

## Build an app

`<skill>` is this Skill's directory. `<name>` holds letters, digits, `-` and `_`, and isn't the name of a plugin that is there already. The app already runs inside PenguinHarness: it needs no `penguin-sdk`, and the user isn't asked about an SDK, an API or keys.

1. **Make it from a start**, a finished app that loads as it is, and take the nearest one: `list`, `dashboard`, `detail`, `document`, `board`, `chat` or `settings`. What each is for stands under **A whole page** below.
   ```bash
   node "<skill>/scripts/new.mjs" "<Workspace>/<name>" <start> "<title>" "<标题>"
   ```
2. **Read the page and the handler it made**, then change them to the task: `workbenches/<name>/ui/app.tsx` and `workbenches/<name>/index.ts`. Set the app's `icon` in `workbenches/<name>/package.json`, a [Lucide](https://lucide.dev/icons) name that shows what the app does (`receipt`, `calendar-days`), and the two short descriptions in `src/index.ts`. Edit the package, never the copy on the Agent.
3. **Install and check it**, now and after every edit:
   ```bash
   node "<skill>/scripts/check.mjs" --sync "<Workspace>/<name>" <agent_id>
   ```
   It succeeds with exit 0: `error: null`, your tab and no hints. An error names file, line and reason.
4. **Try it through its handler** with a real request, wrong input and nothing in it. A question to an Agent counts when its answer has arrived. Use the injected URL with `curl --noproxy '*'` and keep the token in the header; print no tokens.
5. **Look at it drawn, twice**, before you say it is done:
   ```bash
   node "<skill>/scripts/look.mjs" <agent_id> <name> --do <fill.js> --dialog <open.js> --pictures <folder>
   ```
   It draws the page wide, narrow, low, light and dark, uses it, names each fault with its repair and saves four small pictures. Both scripts are yours and run in the page: `<fill.js>` adds records, one with a very long name; `<open.js>` opens the main form without saving. Open the four pictures in one message, make all repairs together, check, and run it once more; after that repair only what is broken or hidden. Write no browser scripts of your own. Then take your trial records out again; an example that belongs to the app stays.
6. **Hand it over**: its title, that it is on the App Center (**Apps** in the sidebar), its full page `/app/<project>/<agent_id>/<name>`, and that the package is in `<Workspace>/<name>/`.

A server the check can't link to, no package at all, or every field of the manifest: [package.md](reference/package.md).

## The page

A new page is TSX with `@prismshadow/penguin-kit`, the components the app itself is made of. There is no other way for a new page: no plain JS, no `@prismshadow/penguin-ui`, nothing copied from an app that is installed already. An app that exists keeps the way it is built ([old-pages.md](reference/old-pages.md)).

1. **Look for a composition first, then for parts.** For anything the start lacks, find its line below. A **composition** is that piece of a page, written. Copy the file, don't type it again:
   ```bash
   cp "<skill>/compositions/<composition>.tsx" "<Workspace>/<name>/workbenches/<name>/ui/"
   ```
   Change the copy as its top says, and delete its `Example`. Where a line has none, or for what you change, read `kit/<part>.md`: its props and a whole example. For how a delete, a form or a wait behaves, read `kit/flows/<flow>.md`.
2. **Use each part as it is.** Its look comes from `variant` and `size`. Write no `<button>`, `<input>`, `<select>`, `<dialog>` or `<table>` of your own, no box with a border and round corners, and reach into no part (`[&_svg]:…`, `!`). A missing part is put together from smaller ones.
3. **Lay out with classes, without a stylesheet**: `flex gap-4`, `grid md:grid-cols-3`, `text-sm text-muted-foreground`. Write each class out whole; one put together while the page runs does nothing.
4. **Color on the things, never on the ground.** Page, cards and borders stay as they are. Where people tell kinds apart (a category, a source, a type), give the Badge, IconTile, ItemMedia, EntityCardMedia, Progress or chart series a `color`: `kindColorsOf(ids)` picks one for each, the same everywhere, or write `"blue"`, `"teal"`, `"violet"`, `"pink"`. Three or four in one view. How something went is the part's `variant` (`success`, `warning`, `destructive`), never a `color`. Words in classes take `text-foreground`, `text-muted-foreground`, `text-destructive`; one measure in a chart takes `var(--chart-1)`.
5. **Every word in both languages**, in `TEXT` at the top of the page, as in the starts. Sums and days go through `useText()` too.
6. **The title and the main button go into `AppTitleRow`**, as in the starts: the app shows them on its window's top row. No second title on the page.
7. **One answer first.** Say the one thing the page is opened for, large; the rest is quiet. One filled button a page, for what people come to do. No box around everything, no fact twice, no text that explains a button.
8. **What gives the page its character gets the room and the weight**: the document, the chart, the board. Forms and choices stand at its side.
9. **It opens at work, not as an empty form.** An app that needs products, prices or categories brings a few, marked as an example and gone with one press, never invented customers, reviews or results that could pass for real: [any-page.md](reference/any-page.md).

The server sets up stylesheet, fonts, theme, language, tooltips and the place for `toast.add({ title })`. A page imports `react`, `react-dom/client`, `@prismshadow/penguin-kit`, `lucide-react`, `recharts` and your own files under `ui/` (`./rows.js` for `rows.tsx`). Any other import fails the load.

## The handler

`index.ts` answers what the page asks with `fetch("../api/<path>")`; the starts show the whole shape.

- `req` is `{ method, path, query, body }`. Answer `{ status?, body? }`, sent as JSON. Check every input: a wrong one gets status 400 and a code, and the page says it in the reader's language.
- **Data**: `host.getState()` and `await host.setState(document)`, one document, `null` at first. Change it as the starts do, one change after the other. Files and uploads: [data.md](reference/data.md).
- **Ask an Agent**: `const { sessionId } = await host.createSession()`, then `await host.run(sessionId, [{ text }])`, which returns when the turn starts. `await host.sessionResult(sessionId)` says `running`, `completed` with `text`, or `failed` with `error`. Store the `sessionId` with the record and let the page ask every few seconds.
- Never edit `state.json` by hand: what you overwrite is gone.

## You meet this, read that

**The app around the page**

- an Agent answers, or a job takes a while: [agent-work.md](reference/agent-work.md)
- its answer is shown while it is written: [follow-the-agent.md](reference/follow-the-agent.md)
- an editor, a chat, choosing a model: [editors-and-chat.md](reference/editors-and-chat.md)
- files, uploads, settings, secrets: [data.md](reference/data.md)
- every method of `host`, a download, a stream, a redirect: [host.md](reference/host.md)
- the tile and its icon, the app's top row, a link to a place inside the page: [in-the-app.md](reference/in-the-app.md)
- more tabs, the manifest, exact types, a workbench without a package: [package.md](reference/package.md)
- undoing, going back a version, removing: [undo-and-remove.md](reference/undo-and-remove.md)
- tests of a package: [testing.md](reference/testing.md); giving it to others: [sharing.md](reference/sharing.md)
- the first look and its example, words on buttons and errors, which chart, pictures for the app: [any-page.md](reference/any-page.md)
- the page refreshes while somebody types; it stands in a narrow pane beside the chat: [any-page.md](reference/any-page.md)
- changing an app that exists: [old-pages.md](reference/old-pages.md)

**The page.** Each name is a file: `kit/<part>.md`, `kit/flows/<flow>.md`, `starts/<start>/`.

<!-- generated:kit-index -->
**A whole page**

- a list people add to, change, search: **start `list`**; page-header, item, search-input, empty; flow `search-and-filter`
- figures at a glance, a report: **start `dashboard`**; stat, section, chart, table
- many things, one of them in full: **start `detail`**; sidebar, description-list, section
- a sheet put together from a list, written in place, printed or saved as PDF: **start `document`**; card, table, field
- work in stages: cards that move from column to column: **start `board`**; board
- talking with an Agent, a chat: **start `chat`**; prompt-input; flow `streaming-output`
- an app whose settings shape what it shows: **start `settings`**; settings-hero
- settings: **composition `settings-groups`**; inset-group, switch; flow `forms`
- the head of one thing's page: its name, how it stands, what to do with it: **composition `detail-head`**; page-header, status, description-list; flow `destructive-actions`
- an app that needs setting up before its first use: **composition `setup-checklist`**; empty, stepper; flow `onboarding`

**Things people enter**

- any form: labels, hints, errors; an empty field holds `null`, a text `""`, never `undefined`: field, input, textarea, label; flow `forms`
- making or changing one thing in a dialog: **composition `edit-dialog`**; dialog, field; flow `forms`
- typed words that would be lost on leaving: unsaved-changes
- a number, an amount, a count: number-input
- a day, a span of days, a time: date-picker, calendar
- one of 2 to 5, in sight: segmented, radio-group
- one of a few, chosen by its look; where a picture stands: picture-choice, alignment-picker
- a question answered by one press on a row: option-list
- one of up to about ten: select, native-select
- one of many, found by typing: a customer, a product: combobox
- one of hundreds, too many to draw at once: listbox
- yes or no: switch, checkbox
- several labels or tags: tag-input, toggle-group
- a value on a scale, stars, a color: slider, rating, color-picker
- a file or a picture to take in: **composition `upload-files`**; file-upload, attachment
- a password, a code, a key press: password-input, input-otp, hotkey-input
- a field with an icon, a unit or a button in it: input-group
- several steps in a row: **composition `steps`**; stepper; flow `forms`
- a control that is off: info-popover; flow `disabled-and-read-only`

**Things people see**

- rows with a title and a line under it: item, motion-list, glide-highlight
- rows to search, filter and act on, several at once: **composition `filter-list`**; item, checkbox, search-input; flow `search-and-filter`
- columns of data, wider than a phone too: table; flow `long-content`
- many rows to sort, filter and page through: data-table, pagination; flow `search-and-filter`
- label and value pairs, short facts: description-list, meta-line, icon-text
- what a model reads and makes: text, pictures, sound: modalities
- one figure with its change: stat, sparkline, animated-number
- figures over time or parts of a whole: **composition `figures-chart`**; chart, usage-bar
- one subject in a box: card, entity-card
- what happened, in order: timeline
- folders, files, things inside things: tree, file-icon
- who reports to whom: people or teams joined by lines: org-chart
- kinds told apart by color: a category, a source, a type: badge, icon-tile, item
- a state such as running, done, failed: status, badge; flow `status`
- a count or a dot on an icon: corner-mark
- a picture, several pictures, a film: image, carousel, video, aspect-ratio
- a person, an app, an icon: avatar, app-icon, icon-tile, icon
- the time as a dial: clock-face
- text from a model or a file: markdown, typography, math-formula, mermaid
- code, a change to it, a log: code-block, code-editor, diff, log-view
- HTML to preview, a whole document, a QR code: html-preview, qr-code, document-frame
- long text or names: clamped-text, truncate, scroll-area; flow `long-content`
- text changed where it stands: editable-text, emoji-picker

**Things that happen**

- a press: button, link, copy: button, button-group, link, copy-button, toggle
- words that change without anything moving: keep-room
- deleting something: confirm-dialog, alert-dialog, toast; flow `destructive-actions`
- several ways to make one new thing: create-menu
- more actions on one thing: dropdown-menu, context-menu; flow `choosing-a-surface`
- a short task over the page: dialog, sheet, drawer, popover; flow `choosing-a-surface`
- loading, a long wait: spinner, skeleton, keep-room, progress, staged-progress, elapsed-time; flow `loading`
- nothing there yet, no hit: empty; flow `empty-states`
- a save or an action failed: alert, toast; flow `forms`, `notification-hierarchy`
- a part of the page is down: alert, empty, covered-pane; flow `degraded-service`
- telling that something worked or did not: toast, alert; flow `notification-hierarchy`
- a hint, an explanation: tooltip, info-popover, hover-card; flow `onboarding`
- shortcuts, a list of commands: kbd, command, menubar; flow `keyboard-shortcuts`
- putting things in order by hand: sortable-list
- finding a word on the page: find-bar, match-text

**Finding one's way**

- the page's title and its buttons, on the window's top row: app-title-row
- a page's width and its scrolling, the title of one opened thing: page-header
- parts of one page: section, separator, toc
- two or more views of one thing: tabs, tab-bar
- details that open on demand: fold, collapsible, accordion
- a list beside the page, panes to drag: **composition `list-and-detail`**; list-detail, sidebar, resizable
- a way back, places to go: breadcrumb, navigation-menu, destination-grid
- a frame for a whole app of ours: app-shell, title-bar, dock, floating-panel, floating-ball, direction

**Working with an Agent**

- a question for an Agent: ask, wait, read the answer, try again: **composition `ask-agent`**; prompt-input, status, markdown; flow `background-tasks`
- a person or an Agent named inside a text: mention
- messages, the box to write in: message-scroller, message, bubble, prompt-input, marker, chat-header; flow `streaming-output`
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
