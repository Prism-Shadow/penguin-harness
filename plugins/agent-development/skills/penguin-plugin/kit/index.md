# You meet this, read that

Every part of `@prismshadow/penguin-kit`, by what somebody needs it for. Read the files of the lines
you meet before you write: `<name>.md` here for each part, `flows/<flow>.md` for how it behaves,
copy `../compositions/<composition>.tsx` for a piece of a page that is written already, and
`../starts/<start>/` for a whole one.

**A whole page**

- a list people add to, change, search: **start `list`**; page-header, item, search-input, empty; flow `search-and-filter`
- figures at a glance, a report: **start `dashboard`**; stat, section, chart, table
- the one answer that matters now, large, with a drawing: **composition `lead`**; stat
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
