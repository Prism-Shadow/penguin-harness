# PenguinHarness coverage audit

Every `.tsx` file under `packages/ui/src/components` on `main` (258 files), and where its capability lands in the kit. The summary and the rows it adds are in [inventory.md](inventory.md); this file is the per-file record behind them.

## Classes

- **(a) kit**: covered by a kit component that exists or is planned in inventory.md. That row's *Also covers* names it.
- **(b) block**: a composition of kit components. It becomes a site block or a component page example, not a kit export.
- **(c) new**: a capability the union needs that no inventory row covered. Added to inventory.md with `Src` P.
- **(d) app**: specific to PenguinHarness (machines, models setup, problem report, launcher and wallpaper, showcase, site chrome). It stays in the app or the site and is rebuilt there from kit components.

A file that is a sub-part of another (a wheel column inside the time picker, a mark primitive inside a chart) is mapped to its parent's component.

## How usage was counted

*App* is the number of files on `main` under `packages/web/src`, `library/`, `plugins/` and `packages/web-plugin` that mention any of the file's exported component names as a whole word (`git grep -l -w`). *Web* is the same count for `packages/web/src` alone. Most UI is used from the domain libraries (`library/*/web`), not from `packages/web/src`, so *Web* alone undercounts. Generic names (`Button`, `Text`, `Link`, `Card`, `Count`) overcount. Tiers for new rows use *App*.

## Totals

| Class | Files |
|---|---|
| (a) kit | 171 |
| (b) block | 11 |
| (c) new | 15 |
| (d) app | 61 |
| **total** | **258** |

## actions

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `button/button.tsx` | 165 | 143 | 8 | (a) kit | Button (P IconButton = `size="icon"`) |
| `button/inline-icon-button.tsx` | 34 | 2 | 0 | (a) kit | Button (`variant="ghost" size="icon-xs"` + Tooltip) |
| `close-button/close-button.tsx` | 51 | 5 | 0 | (a) kit | Dialog / Sheet close part (`DialogClose`, `SheetClose`) |
| `copy-button/copy-button.tsx` | 164 | 23 | 1 | (a) kit | CopyButton (clipboard writer provider → KitProvider) |
| `create-buttons/create-buttons.tsx` | 64 | 2 | 0 | (d) app | App: the "create with AI / by hand" header pair is a product rule; two Buttons |
| `glyph-action/glyph-action.tsx` | 48 | 5 | 0 | (a) kit | Button (`variant="ghost" size="icon-xs"`, boxless) |
| `hidden-file-input/hidden-file-input.tsx` | 29 | 8 | 1 | (a) kit | FileUpload (its trigger owns the hidden input) |
| `kbd/kbd.tsx` | 49 | 1 | 1 | (a) kit | Kbd |
| `link/link.tsx` | 65 | 17 | 3 | (c) new | **Link** (new; L A) |
| `text-action/text-action.tsx` | 66 | 9 | 1 | (a) kit | Button (P TextAction, already listed) |

## charts

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `cartesian/bar-chart.tsx` | 191 | 0 | 0 | (a) kit | Chart (bar) |
| `cartesian/hbar-chart.tsx` | 299 | 0 | 0 | (a) kit | Chart (horizontal bar) |
| `cartesian/line-chart.tsx` | 363 | 0 | 0 | (a) kit | Chart (line / area) |
| `cartesian/plot-captions.tsx` | 48 | 0 | 0 | (a) kit | Chart (axis captions; sub-part) |
| `cartesian/series-readout.tsx` | 136 | 0 | 0 | (a) kit | Chart (`ChartLegend`, `ChartTooltip`; sub-part) |
| `chart-frame/chart-frame.tsx` | 401 | 2 | 0 | (a) kit | Chart (`ChartContainer` plot frame; sub-part) |
| `gauge/gauge.tsx` | 106 | 1 | 1 | (a) kit | Chart (gauge) |
| `legend/legend.tsx` | 140 | 5 | 0 | (a) kit | Chart (`ChartLegend`) |
| `marks/marks.tsx` | 514 | 3 | 0 | (a) kit | Chart (mark primitives; sub-part) |
| `marks/timeline-bar.tsx` | 81 | 1 | 0 | (a) kit | Timeline (lane bar; sub-part of TimelineLane) |
| `pie-chart/pie-chart.tsx` | 104 | 0 | 0 | (a) kit | Chart (pie / donut) |
| `ring/ring.tsx` | 133 | 2 | 0 | (a) kit | Chart (ring) |
| `scatter-chart/scatter-chart.tsx` | 137 | 0 | 0 | (a) kit | Chart (scatter) |
| `sparkline/sparkline.tsx` | 118 | 1 | 0 | (a) kit | Chart (sparkline) |
| `timeline-lane/timeline-lane.tsx` | 56 | 1 | 0 | (a) kit | Timeline (P TimelineLane, already listed) |
| `token-donut/token-donut.tsx` | 127 | 1 | 0 | (a) kit | Context (segmented ring) on Chart ring |
| `usage-bar/usage-bar.tsx` | 206 | 2 | 0 | (a) kit | Progress (P UsageBar, segmented) |

## chat

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `activity-group/activity-group.tsx` | 471 | 7 | 0 | (a) kit | Trace (a run of steps under one head) |
| `activity-group/work-step-header.tsx` | 116 | 0 | 0 | (a) kit | Trace (`TraceCollapsibleTrigger`; sub-part of ActivityGroup) |
| `approval-block/approval-block.tsx` | 130 | 2 | 0 | (a) kit | Confirmation |
| `assistant-text/assistant-text.tsx` | 31 | 1 | 0 | (a) kit | Message (`MessageContent`) + Markdown streaming |
| `assistant-text/streaming-caret.tsx` | 20 | 1 | 0 | (a) kit | Markdown (streaming caret; sub-part) |
| `attachments/attachments.tsx` | 264 | 2 | 0 | (a) kit | Attachment |
| `changes-card/changes-card.tsx` | 184 | 2 | 0 | (c) new | **Changes** (new) |
| `channel-bubble/channel-bubble.tsx` | 192 | 2 | 0 | (a) kit | Message (P ChannelBubble, already listed) |
| `composer/composer.tsx` | 342 | 4 | 0 | (a) kit | PromptInput (card, chips, submit, slash menu via Command) |
| `composer/microphone-meter.tsx` | 88 | 1 | 0 | (a) kit | PromptInput (speech input meter; sub-part) |
| `composer/record-button.tsx` | 76 | 1 | 0 | (a) kit | PromptInput (speech input button; sub-part) |
| `composer/toolbar-trigger.tsx` | 100 | 3 | 0 | (a) kit | PromptInput (`PromptInputButton`) |
| `context-ring/context-ring.tsx` | 101 | 1 | 0 | (a) kit | Context (ContextRing) |
| `menu-select/menu-select.tsx` | 171 | 4 | 0 | (a) kit | PromptInput (`PromptInputSelect` on DropdownMenu radio) |
| `message-bubble/message-bubble.tsx` | 160 | 3 | 0 | (a) kit | Message (row, meta, attachments) |
| `model-select/model-select.tsx` | 78 | 3 | 0 | (a) kit | ModelSelector |
| `stream-text/stream-text.tsx` | 148 | 1 | 0 | (a) kit | Markdown (`streaming` reveal) |
| `subagent-chip/subagent-chip.tsx` | 67 | 1 | 0 | (a) kit | SubagentChip |
| `thinking-block/thinking-block.tsx` | 68 | 1 | 0 | (a) kit | Reasoning |
| `tool-call-card/tool-call-card.tsx` | 242 | 1 | 0 | (a) kit | Tool |
| `transcript-note/transcript-note.tsx` | 147 | 5 | 0 | (a) kit | Marker (one-line harness note) |

## content

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `a2ui/a2ui-block.tsx` | 86 | 0 | 0 | (a) kit | a2ui subpath (renderer root) |
| `a2ui/actions.tsx` | 87 | 1 | 0 | (a) kit | a2ui subpath (actions provider; internal) |
| `a2ui/callout-block.tsx` | 22 | 0 | 0 | (a) kit | a2ui subpath (callout, on Alert) |
| `a2ui/chart-block.tsx` | 154 | 0 | 0 | (a) kit | a2ui subpath (chart, on Chart) |
| `a2ui/choice-block.tsx` | 220 | 0 | 0 | (a) kit | a2ui subpath (choice, on Questionnaire) |
| `a2ui/clock-block.tsx` | 225 | 0 | 0 | (a) kit | a2ui subpath (clock) |
| `a2ui/countdown-block.tsx` | 104 | 0 | 0 | (a) kit | a2ui subpath (countdown) |
| `a2ui/form-block.tsx` | 97 | 0 | 0 | (a) kit | a2ui subpath (form, on Questionnaire / Field) |
| `a2ui/form-fields.tsx` | 430 | 0 | 0 | (a) kit | a2ui subpath (form controls; sub-part of form) |
| `a2ui/mermaid-block.tsx` | 159 | 0 | 0 | (a) kit | a2ui subpath (mermaid, on Mermaid) |
| `a2ui/metrics-block.tsx` | 192 | 0 | 0 | (a) kit | a2ui subpath (metrics, on Stat) |
| `a2ui/parts.tsx` | 220 | 0 | 0 | (a) kit | a2ui subpath (shared parts; internal) |
| `a2ui/resources-block.tsx` | 139 | 0 | 0 | (a) kit | a2ui subpath (resources, on Item) |
| `a2ui/steps-block.tsx` | 124 | 0 | 0 | (a) kit | a2ui subpath (steps, on Stepper) |
| `a2ui/weather-art.tsx` | 541 | 0 | 0 | (a) kit | a2ui subpath (weather art; sub-part of weather) |
| `a2ui/weather-block.tsx` | 175 | 0 | 0 | (a) kit | a2ui subpath (weather) |
| `a2ui/weather-hourly.tsx` | 92 | 0 | 0 | (a) kit | a2ui subpath (hourly row; sub-part of weather) |
| `a2ui/widget.tsx` | 93 | 0 | 0 | (a) kit | a2ui subpath (widget surface, on Card) |
| `clamped-text/clamped-text.tsx` | 69 | 1 | 0 | (a) kit | ClampedText (line clamp + Show more, as L Text `ellipsis`) |
| `code-block/code-block.tsx` | 391 | 6 | 2 | (a) kit | CodeBlock |
| `diff-viewer/diff-viewer.tsx` | 240 | 0 | 0 | (a) kit | Diff (P DiffViewer, already listed) |
| `find/find-field.tsx` | 173 | 1 | 1 | (c) new | **FindBar** (new) |
| `markdown-reader/markdown-reader.tsx` | 725 | 3 | 1 | (a) kit | Markdown (P MarkdownReader: outline via Toc, find via FindBar) |
| `prose/block-trailer.tsx` | 98 | 0 | 0 | (a) kit | Markdown (block trailer extension; sub-part) |
| `prose/prose.tsx` | 316 | 13 | 0 | (a) kit | Markdown (P Prose, already listed) |
| `typography/typography.tsx` | 126 | 64 | 9 | (a) kit | Typography (Heading, Text, InlineCode) |
| `workspace-file-editor/workspace-file-editor.tsx` | 194 | 1 | 0 | (a) kit | CodeEditor (already listed) |

## data

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `checklist/checklist.tsx` | 127 | 1 | 0 | (b) block | Block "system check" (Item rows + Status + Collapsible details) |
| `entity-card/entity-card.tsx` | 229 | 2 | 0 | (a) kit | EntityCard |
| `fact-row/fact-row.tsx` | 75 | 3 | 0 | (a) kit | Item (`size="sm"`, one line) |
| `impact-list/impact-list.tsx` | 57 | 1 | 0 | (b) block | AlertDialog example "delete with impact list" (Item list inside AlertDialog) |
| `key-value/key-value.tsx` | 53 | 3 | 0 | (a) kit | DescriptionList (P KeyValue, already listed) |
| `list-row/list-row.tsx` | 269 | 8 | 0 | (a) kit | Item (P ListRow, already listed) |
| `log-view/log-view.tsx` | 58 | 1 | 0 | (a) kit | LogView |
| `meta-line/meta-line.tsx` | 34 | 2 | 0 | (a) kit | MetaLine (facts line, used by EntityCard and PageHeader) |
| `review-list/review-list.tsx` | 212 | 2 | 0 | (b) block | Block "cleanup review" (grouped Item rows + Checkbox) |
| `stat-chip/stat-chip.tsx` | 65 | 5 | 0 | (a) kit | Stat (inline chip size) |
| `stat-tile/stat-tile.tsx` | 76 | 3 | 0 | (a) kit | Stat (P StatTile, already listed) |
| `table/table.tsx` | 187 | 12 | 1 | (a) kit | Table |

## feedback

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `away-cover/away-cover.tsx` | 165 | 3 | 0 | (d) app | App: "machine out of reach" cover over the chat (machines) |
| `badge/badge.tsx` | 134 | 41 | 5 | (a) kit | Badge (P Count = numeric badge) |
| `beta-badge/beta-badge.tsx` | 18 | 1 | 0 | (a) kit | Badge (`variant="outline"`, superscript) |
| `duration-slot/duration-slot.tsx` | 99 | 5 | 1 | (a) kit | ElapsedTime (P LiveDuration) |
| `empty-state/empty-state.tsx` | 91 | 42 | 1 | (a) kit | Empty |
| `installed-version/installed-version.tsx` | 133 | 1 | 0 | (d) app | App: installed-program version capsule (installer state) |
| `load-failed/load-failed.tsx` | 94 | 1 | 0 | (a) kit | Empty (error form, with retry) |
| `notice/notice-strip.tsx` | 86 | 18 | 3 | (a) kit | Alert (strip form) |
| `notice/notice.tsx` | 224 | 25 | 3 | (a) kit | Alert (P Notice, already listed) |
| `pill/pill.tsx` | 29 | 25 | 3 | (a) kit | Badge (P Pill, already listed) |
| `progress-bar/progress-bar.tsx` | 80 | 3 | 1 | (a) kit | Progress |
| `retry-status/countdown-text.tsx` | 55 | 1 | 0 | (a) kit | ElapsedTime (countdown mode, fixed-width digits) |
| `retry-status/retry-status.tsx` | 260 | 6 | 0 | (d) app | App: machine reconnect retry row (machines); Alert + Spinner + Button |
| `skeleton/skeleton.tsx` | 59 | 23 | 2 | (a) kit | Skeleton |
| `staged-progress/staged-progress.tsx` | 135 | 1 | 0 | (a) kit | Progress (segmented by stage) |
| `status-mark/status-mark.tsx` | 79 | 4 | 0 | (c) new | **Status** (new; glyph + word) |
| `todo-notice/todo-notice.tsx` | 91 | 7 | 2 | (d) app | App: end of the update-notification trail (updates feature); Alert |
| `transfer-progress/transfer-progress.tsx` | 93 | 2 | 0 | (a) kit | Progress (inline, with label and figures) |
| `waiting/waiting.tsx` | 106 | 44 | 2 | (a) kit | Skeleton (delayed region placeholder, `rows` / `page` presets) |

## files

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `drop-overlay/drop-overlay.tsx` | 64 | 2 | 0 | (a) kit | FileUpload (drop zone overlay) |
| `file-browser/file-browser.tsx` | 363 | 3 | 1 | (b) block | Block "file browser" (Tree + Resizable + preview) |
| `file-tree/file-tree.tsx` | 364 | 3 | 1 | (a) kit | Tree (P FileTree, already listed) |
| `files-frame/files-frame.tsx` | 224 | 1 | 0 | (b) block | Block "file browser" (frame and toolbar) |
| `preview-pane/preview-pane.tsx` | 234 | 1 | 0 | (b) block | Block "file browser" (preview column: Image / CodeBlock / Markdown / Empty) |
| `tree-pane/tree-pane.tsx` | 185 | 1 | 0 | (b) block | Block "file browser" (tree column: InputGroup search + Tree) |
| `workspace-file-menu/workspace-file-menu.tsx` | 195 | 1 | 0 | (d) app | App: Workspace file context-menu rows (ContextMenu items) |

## forms

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `checkbox/checkbox.tsx` | 159 | 15 | 0 | (a) kit | Checkbox |
| `choice-group/choice-group.tsx` | 288 | 0 | 0 | (a) kit | ToggleGroup (chip form) / RadioGroup (card form) |
| `date-time/calendar-menu.tsx` | 91 | 0 | 0 | (a) kit | Calendar (month / year menu; sub-part) |
| `date-time/date-field.tsx` | 89 | 3 | 1 | (a) kit | DatePicker |
| `date-time/date-range-field.tsx` | 181 | 3 | 1 | (a) kit | DatePicker (`mode="range"`) |
| `date-time/date-time-field.tsx` | 149 | 3 | 1 | (a) kit | DatePicker (with time) |
| `date-time/month-calendar.tsx` | 383 | 0 | 0 | (a) kit | Calendar |
| `date-time/picker-panel.tsx` | 145 | 0 | 0 | (a) kit | DatePicker (Popover panel; sub-part) |
| `date-time/picker-trigger.tsx` | 206 | 0 | 0 | (a) kit | DatePicker (trigger; sub-part) |
| `date-time/time-field.tsx` | 114 | 1 | 1 | (a) kit | DatePicker (`mode="time"`) |
| `date-time/time-wheels.tsx` | 118 | 0 | 0 | (a) kit | DatePicker (time wheels; sub-part) |
| `date-time/wheel-column.tsx` | 363 | 0 | 0 | (a) kit | DatePicker (wheel column; sub-part of time wheels) |
| `field/field.tsx` | 198 | 52 | 1 | (a) kit | Field |
| `input/input.tsx` | 319 | 85 | 7 | (a) kit | Input, Textarea (affixes via InputGroup) |
| `number-input/number-input.tsx` | 149 | 0 | 0 | (c) new | **NumberInput** (new; L InputNumber) |
| `password-input/password-input.tsx` | 90 | 12 | 2 | (a) kit | Input (P PasswordInput, already listed) |
| `picker-list/picker-list.tsx` | 170 | 5 | 0 | (a) kit | Command (search over a keyboard list, in Popover / Dialog) |
| `pref-row/pref-row.tsx` | 189 | 24 | 1 | (a) kit | Field (P PrefRow, already listed; groups via FieldGroup / FieldSet) |
| `radio/radio.tsx` | 194 | 2 | 0 | (a) kit | RadioGroup |
| `search-input/search-input.tsx` | 185 | 14 | 0 | (a) kit | InputGroup (search, clear button) |
| `segmented/segmented.tsx` | 116 | 22 | 2 | (a) kit | Segmented |
| `select/form-picker.tsx` | 115 | 6 | 0 | (a) kit | Combobox (form-style trigger + popup) |
| `select/option-menu.tsx` | 179 | 3 | 0 | (a) kit | Select (items with a description line) |
| `select/select.tsx` | 173 | 37 | 1 | (a) kit | Select |
| `slider/slider.tsx` | 181 | 1 | 0 | (a) kit | Slider |
| `swatch-picker/swatch-picker.tsx` | 50 | 1 | 0 | (a) kit | ColorPicker (L ColorSwatches) |
| `switch/switch.tsx` | 78 | 25 | 4 | (a) kit | Switch |
| `tag-input/tag-input.tsx` | 136 | 5 | 0 | (a) kit | TagInput (P Chip) |
| `toggle-row/toggle-row.tsx` | 61 | 13 | 0 | (a) kit | Field (horizontal) + Switch |
| `unsaved-changes/unsaved-changes-host.tsx` | 53 | 4 | 4 | (d) app | App: one discard-changes host + unload guard (an AlertDialog the app mounts) |

## icons

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `activity-icon/activity-icon.tsx` | 129 | 4 | 0 | (c) new | **Status** (new; conversation activity marks) |
| `app-icon-shape/app-icon-shape.tsx` | 55 | 2 | 0 | (d) app | App: launcher app-icon mask |
| `avatars/agent-avatar-variants.tsx` | 460 | 0 | 0 | (d) app | App: the penguin mascot art (feeds Avatar fallback) |
| `avatars/agent-avatar.tsx` | 112 | 12 | 1 | (a) kit | Avatar (L AgentAvatar, already listed) |
| `avatars/avatar-stack.tsx` | 59 | 1 | 0 | (a) kit | Avatar (`AvatarGroup`, "+n") |
| `avatars/user-avatar.tsx` | 78 | 5 | 3 | (a) kit | Avatar (image or initial fallback) |
| `chevron/chevron.tsx` | 58 | 15 | 3 | (a) kit | Collapsible / Accordion indicator (lucide chevron via **Icon**) |
| `dot/dot.tsx` | 60 | 13 | 0 | (c) new | **Status** (new; `variant="dot"`) |
| `glyph-app-icon/glyph-app-icon.tsx` | 46 | 3 | 0 | (d) app | App: system application marks |
| `glyph-app-icon/session-tool-art.tsx` | 82 | 0 | 0 | (d) app | App: application artwork |
| `glyph-icon/glyph-icon.tsx` | 72 | 97 | 3 | (c) new | **Icon** (new; L Icon) |
| `glyph-icon/glyph-sets.tsx` | 133 | 0 | 0 | (c) new | **Icon** (theme icon sets; sub-part) |
| `image-icon/image-icon.tsx` | 82 | 4 | 1 | (c) new | **Icon** (`src`, tinted mask) |
| `logos/github-logo.tsx` | 10 | 0 | 0 | (d) app | Site: brand mark |
| `logos/penguin-logo.tsx` | 18 | 3 | 2 | (d) app | App: product logo |
| `logos/provider-logo.tsx` | 289 | 5 | 0 | (d) app | App: model-provider logos (models) |
| `marks/marks.tsx` | 120 | 21 | 1 | (c) new | **Icon** (fixed marks: check, close, caret, plus, upload, download) |
| `spinner/spinner.tsx` | 157 | 26 | 3 | (a) kit | Spinner (P InstallRing = Spinner around an icon) |
| `status-icon/status-icon.tsx` | 81 | 6 | 0 | (c) new | **Status** (new; run state: spinner / done / failed / waiting) |
| `update-dot/update-dot.tsx` | 100 | 6 | 3 | (a) kit | Badge (an empty `Badge` is the notification dot; pill form) |

## layout

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `card/card.tsx` | 122 | 15 | 2 | (a) kit | Card |
| `collapsible-section/collapsible-section.tsx` | 102 | 4 | 0 | (a) kit | Collapsible (P CollapsibleSection, already listed) |
| `disclosure-row/disclosure-row.tsx` | 358 | 3 | 0 | (a) kit | Trace (`TraceCollapsible` row) / Collapsible |
| `entity-header/entity-header.tsx` | 58 | 0 | 0 | (a) kit | PageHeader (with leading Avatar and facts line) |
| `fold/fold.tsx` | 135 | 17 | 1 | (a) kit | Collapsible (P Fold, already listed) |
| `page/page.tsx` | 130 | 13 | 2 | (a) kit | PageHeader (P PageHeader) + AppShell main column (P PageFrame) |
| `resize-handle/resize-handle.tsx` | 153 | 1 | 0 | (a) kit | Resizable (P ResizeHandle, already listed) |
| `resize-handle/split-pane.tsx` | 131 | 1 | 0 | (a) kit | Resizable (two panels) |
| `ruled-section/ruled-section.tsx` | 61 | 16 | 2 | (c) new | **Section** (new; L dashboard Section) |
| `status-strip/status-strip.tsx` | 37 | 1 | 0 | (b) block | Block "status page header" (layout only) |

## machines

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `add-machine/add-machine.tsx` | 241 | 2 | 0 | (d) app | App: machines |
| `machine-card/machine-card.tsx` | 244 | 3 | 0 | (d) app | App: machines |
| `machine-list/machine-list.tsx` | 46 | 1 | 0 | (d) app | App: machines |
| `machine-status/machine-status.tsx` | 79 | 3 | 0 | (d) app | App: machines (Status + Badge) |
| `machine-stepper/machine-stepper.tsx` | 49 | 2 | 0 | (d) app | App: machines (Stepper) |
| `machine-toolbar/machine-toolbar.tsx` | 66 | 2 | 0 | (d) app | App: machines |

## models

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `default-models-dialog/default-models-dialog.tsx` | 149 | 2 | 0 | (d) app | App: models setup |
| `model-setup-guide/model-setup-guide.tsx` | 101 | 1 | 0 | (d) app | App: models setup |

## navigation

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `breadcrumbs/breadcrumbs.tsx` | 98 | 2 | 0 | (a) kit | Breadcrumb (collapsing "…" by measured width) |
| `dock-tabs/dock-tabs.tsx` | 177 | 1 | 0 | (a) kit | Tabs (P DockTabs, already listed) |
| `group-header/group-header.tsx` | 287 | 12 | 2 | (a) kit | Sidebar (`SidebarGroup` collapsible header, lazy folder, "more" row) |
| `group-header/page-field.tsx` | 109 | 0 | 0 | (a) kit | Pagination (typed page number; sub-part of Pager) |
| `group-header/pager.tsx` | 137 | 8 | 3 | (a) kit | Pagination (compact stepper) |
| `nav-list/nav-list.tsx` | 298 | 4 | 2 | (a) kit | Sidebar (P NavList, already listed) |
| `panel-tabs/panel-tabs.tsx` | 134 | 2 | 0 | (a) kit | Tabs (closable browser-style tabs + "+") |
| `sub-page-bar/sub-page-bar.tsx` | 53 | 1 | 0 | (b) block | Block "sub-page bar" (Segmented + toolbar row) |
| `tabs/tabs.tsx` | 67 | 11 | 0 | (a) kit | Tabs |

## overlays

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `command-palette/command-palette.tsx` | 182 | 1 | 1 | (a) kit | Command (P CommandPalette, already listed) |
| `confirm-modal/confirm-modal.tsx` | 117 | 68 | 3 | (a) kit | AlertDialog (P ConfirmModal, already listed) |
| `context-menu/context-menu.tsx` | 154 | 5 | 0 | (a) kit | ContextMenu |
| `drawer/drawer.tsx` | 62 | 2 | 1 | (a) kit | Sheet (P Drawer, already listed) |
| `drawer/sheet.tsx` | 314 | 1 | 0 | (a) kit | Drawer (bottom sheet with snap points) |
| `dropdown/dropdown.tsx` | 381 | 36 | 4 | (a) kit | DropdownMenu (P Dropdown, already listed) |
| `info-popover/help-fold.tsx` | 127 | 9 | 0 | (a) kit | Collapsible (inline help fold) |
| `info-popover/info-popover.tsx` | 120 | 21 | 2 | (a) kit | Popover (P InfoPopover, already listed) |
| `lightbox/lightbox.tsx` | 104 | 2 | 0 | (a) kit | Image (P Lightbox, already listed) |
| `menu-panel/menu-panel.tsx` | 57 | 1 | 0 | (a) kit | DropdownMenu (shared panel and check slot; sub-part) |
| `menu/menu.tsx` | 240 | 39 | 6 | (a) kit | DropdownMenu (P Menu, already listed) |
| `modal/modal.tsx` | 134 | 60 | 6 | (a) kit | Dialog (P Modal, already listed) |
| `paged-dialog/paged-dialog.tsx` | 192 | 3 | 0 | (b) block | Block "settings dialog" (Dialog + Sidebar rail) |
| `progress-toasts/progress-toasts.tsx` | 225 | 1 | 1 | (a) kit | Toast (progress toast: title, Progress, figures) |
| `report-dialog/report-dialog.tsx` | 71 | 0 | 0 | (d) app | App: problem report |
| `toaster/toaster.tsx` | 177 | 6 | 3 | (a) kit | Toast (P Toaster, already listed) |
| `tooltip/tooltip.tsx` | 693 | 7 | 5 | (a) kit | Tooltip (truncation tooltip = `useOverflowTitle`) |
| `unfold-surface/unfold-surface.tsx` | 315 | 1 | 0 | (d) app | App: App Center folder that unfolds from its icon (launcher) |

## report

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `crash-boundary.tsx` | 108 | 3 | 2 | (d) app | App: problem report (error boundary) |
| `failure-text.tsx` | 18 | 12 | 1 | (d) app | App: problem report |
| `report-action.tsx` | 34 | 5 | 0 | (d) app | App: problem report |
| `report-host.tsx` | 79 | 3 | 2 | (d) app | App: report host |

## shell

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `app-row/app-row.tsx` | 194 | 1 | 0 | (d) app | App: sidebar app row (App Center) |
| `app-shell/app-shell.tsx` | 101 | 2 | 2 | (a) kit | AppShell |
| `app-shell/nav-column.tsx` | 168 | 0 | 0 | (a) kit | Sidebar (resizable nav column, rail when folded) |
| `app-shell/wallpaper.tsx` | 57 | 8 | 0 | (d) app | App: wallpaper layers |
| `app-window/app-window-bar.tsx` | 72 | 0 | 0 | (a) kit | AppShell (P AppWindow title bar; sub-part) |
| `app-window/app-window.tsx` | 67 | 5 | 0 | (a) kit | AppShell (P AppWindow, already listed) |
| `dock-frame/dock-frame.tsx` | 575 | 2 | 0 | (c) new | **Dock** (new) |
| `dock-picker/dock-picker.tsx` | 56 | 1 | 0 | (b) block | Block "dock start page" (Dock + the app's launch grid; not built yet) |
| `floating-ball/floating-ball.tsx` | 396 | 2 | 0 | (a) kit | FloatingBall |
| `launch-grid/launch-grid.tsx` | 213 | 1 | 0 | (d) app | App: Launcher launch tiles (stays in the app; Item + Icon) |
| `launcher/launcher.tsx` | 355 | 1 | 0 | (d) app | App: Launcher (stays in the app, built from kit components) |
| `mobile-top-bar/mobile-top-bar.tsx` | 45 | 1 | 1 | (a) kit | AppShell (phone top bar with `SidebarTrigger`) |
| `panels-toolbar/panels-toolbar.tsx` | 69 | 1 | 0 | (c) new | **Dock** (edge toggles; sub-part) |
| `rail/rail.tsx` | 206 | 15 | 9 | (a) kit | Sidebar (P Rail, already listed) |
| `session-row/session-row.tsx` | 404 | 34 | 2 | (a) kit | Sidebar (`SidebarMenuItem` + hover `SidebarMenuAction`); session list block |
| `sidebar-frame/sidebar-frame.tsx` | 341 | 5 | 2 | (a) kit | Sidebar (P SidebarFrame, already listed) |
| `window-band/window-band.tsx` | 116 | 1 | 1 | (a) kit | TitleBar (P WindowBand, already listed) |

## showcase

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `cover-card.tsx` | 224 | 3 | 0 | (d) app | App: showcase gallery |
| `cover.tsx` | 227 | 2 | 1 | (d) app | App: showcase cover art |
| `product-page.tsx` | 254 | 1 | 0 | (d) app | App: showcase product page |
| `showcase-carousel.tsx` | 257 | 0 | 0 | (d) app | App: showcase (on Carousel) |
| `showcase-layout-toggle.tsx` | 68 | 1 | 0 | (d) app | App: showcase (on ToggleGroup) |
| `showcase-mark.tsx` | 25 | 0 | 0 | (d) app | App: showcase |

## site

| File | Lines | App | Web | Class | Lands in |
|---|---|---|---|---|---|
| `site-back-link.tsx` | 40 | 0 | 0 | (d) app | Site chrome |
| `site-code-card.tsx` | 51 | 0 | 0 | (d) app | Site chrome (on CodeBlock) |
| `site-code.tsx` | 132 | 0 | 0 | (d) app | Site chrome (on CodeBlock + Tabs) |
| `site-controls.tsx` | 133 | 0 | 0 | (d) app | Site chrome |
| `site-copy.tsx` | 124 | 0 | 0 | (d) app | Site chrome (on CopyButton) |
| `site-external-link.tsx` | 156 | 0 | 0 | (d) app | Site chrome (on Link) |
| `site-footer.tsx` | 93 | 0 | 0 | (d) app | Site chrome |
| `site-header.tsx` | 129 | 0 | 0 | (d) app | Site chrome |
| `site-icons.tsx` | 179 | 1 | 0 | (d) app | Site chrome (lucide icons) |
| `site-link.tsx` | 37 | 0 | 0 | (d) app | Site chrome |
| `site-locale.tsx` | 123 | 0 | 0 | (d) app | Site chrome |
| `site-markdown.tsx` | 144 | 0 | 0 | (d) app | Site chrome (on Markdown) |
| `site-menu-button.tsx` | 85 | 0 | 0 | (d) app | Site chrome |
| `site-nav-menu.tsx` | 135 | 0 | 0 | (d) app | Site chrome (on NavigationMenu) |
| `site-nav.tsx` | 388 | 0 | 0 | (d) app | Site chrome |
| `site-pill.tsx` | 16 | 0 | 0 | (d) app | Site chrome |
| `site-playback.tsx` | 26 | 0 | 0 | (d) app | Site chrome |
| `site-scroll-top.tsx` | 45 | 0 | 0 | (d) app | Site chrome |
| `site-search.tsx` | 347 | 0 | 0 | (d) app | Site chrome (on Command) |
| `site-segmented.tsx` | 50 | 0 | 0 | (d) app | Site chrome (on Segmented) |
| `site-sidebar.tsx` | 98 | 0 | 0 | (d) app | Site chrome |
| `site-theme.tsx` | 74 | 0 | 0 | (d) app | Site chrome |
| `site-toc.tsx` | 130 | 0 | 0 | (d) app | Site chrome (on Toc) |

## LobeHub names that were missing

The same check against lobe-ui `e7df0e2` (root components and the `chat`, `mdx`, `dashboard`, `mobile` and `awesome` subpaths). Every name below now appears in inventory.md.

| Lobe name | Lands in |
|---|---|
| A | Link (new) |
| Icon | Icon (new) |
| mobile TabBar | TabBar (new) |
| dashboard Section | Section (new) |
| Burger, dashboard ConsoleNav | Sidebar |
| FluentEmoji | EmojiPicker |
| GlideHighlight | Item |
| chat EditableMessageList, chat MessageModal | Message |
| dashboard LabelWithKey | Kbd |
| dashboard MetricStrip | Stat |
| dashboard PageSkeleton | Skeleton |
| dashboard Surface, PanelSurface; mdx Cards | Card |
| dashboard RouteProgress | Progress |
| dashboard TableIconActions | DataTable |
| dashboard TitleWithTips | PageHeader |
| mdx Mdx, mdxComponents | Markdown |
| mobile SafeArea | AppShell |
| dashboard AuthLayout, AuthTools, ChartGrid, FilterSidebar, FilterStrip | Blocks |
| every `awesome` export, `spline` | Blocks (landing) |
| `brand`, `icons`, `color`, `hooks`, `i18n`, `utils` | not components |
