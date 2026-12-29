/**
 * @prismshadow/penguin-ui — the shared UI package: token contract, themes, fonts and the
 * component set. Inside the repository it is read as source: a consumer's `workspace:*` dependency
 * is linked to this directory, so Vite, vitest and tsc read `src/` through the `exports` map in
 * package.json, never a build. The npm package and the Workbench runtime are built from this
 * module (scripts/build-dist.mjs), so everything exported here is public there.
 *
 * Every component is exported from here, one line per module, grouped by the wave that moved it
 * in. A barrel costs no bundle bytes: the bundlers tree-shake it by module.
 */
export * from "./hooks";
export * from "./tokens";
export * from "./strings";
export * from "./icon-scale";
export * from "./layers";

// W1 — icons: the glyph registry and its renderer, the chevron, the fixed-grid marks, the
// spinner, logos and avatars.
export * from "./components/icons/icons";
export * from "./components/icons/glyph-icon/glyph-icon";
export * from "./components/icons/image-icon/image-icon";
export * from "./components/icons/app-icon-shape/app-icon-shape";
export * from "./components/icons/chevron/chevron";
export * from "./components/icons/marks/marks";
export * from "./components/icons/spinner/spinner";
export * from "./components/icons/app-tile-icon/app-tile-icon";
export * from "./components/icons/app-tile-icon/app-tile-material";
export * from "./components/icons/app-tile-icon/app-glyph-icon";
export * from "./components/icons/app-tile-icon/app-favicon-icon";
export * from "./components/icons/app-tile-icon/default-app-icon";
export * from "./components/icons/app-tile-icon/app-art";
export * from "./components/icons/app-tile-icon/app-art-palette";
export * from "./components/icons/app-tile-icon/mark-tile";
export * from "./components/icons/app-tile-icon/app-art-svg";
export * from "./components/icons/app-tile-icon/app-art-registry";
export * from "./components/icons/logos/provider-logo";
export * from "./components/icons/logos/penguin-logo";
export * from "./components/icons/avatars/avatar";
export * from "./components/icons/avatars/agent-avatar";
export * from "./components/icons/avatars/agent-palette";
export * from "./components/icons/avatars/agent-accessory";
export { AGENT_AVATAR_VARIANT_NAMES } from "./components/icons/avatars/agent-avatar-variants";
export type { AgentAvatarVariant } from "./components/icons/avatars/agent-avatar-variants";
export * from "./components/icons/avatars/user-avatar";
export * from "./components/icons/avatars/avatar-stack";

// W1 — status and feedback: the state dot, the run-state and activity marks, the update dot,
// badges, loading placeholders and empty states.
export * from "./components/icons/dot/dot";
export * from "./components/icons/status-icon/status-icon";
export * from "./components/icons/activity-icon/activity-icon";
export * from "./components/icons/update-dot/update-dot";
export * from "./components/feedback/badge/badge";
export * from "./components/feedback/pill/pill";
export * from "./components/feedback/skeleton/skeleton";
export * from "./components/feedback/waiting/waiting";
export * from "./components/feedback/empty-state/empty-state";
export * from "./components/feedback/load-failed/load-failed";
export * from "./components/feedback/away-cover/away-cover";
export * from "./components/feedback/agent-cursor/agent-cursor";
export * from "./components/feedback/driving-shield/driving-shield";

// W1 — actions.
export * from "./components/actions/close-button/close-button";
export * from "./components/actions/button/button";
export * from "./components/actions/button/inline-icon-button";
export * from "./components/actions/link/link";
export * from "./components/actions/text-action/text-action";
export * from "./components/actions/copy-button/copy-button";
export * from "./components/actions/kbd/kbd";
export * from "./components/actions/hidden-file-input/hidden-file-input";

// W2-0 — menu panel: the panel, row states and check mark every picker and menu shares.
export * from "./components/overlays/menu-panel/menu-panel";

// W2-A — forms: the field scaffolding, the text controls and their search box, checkboxes and
// radios, the choice group of chips or cards, the number input with its stepper, and the slider.
export * from "./components/forms/field/field";
export * from "./components/forms/input/input";
export * from "./components/forms/password-input/password-input";
export * from "./components/forms/search-input/search-input";
export * from "./components/forms/page-search/page-search";
export * from "./components/forms/checkbox/checkbox";
export * from "./components/forms/radio/radio";
export * from "./components/forms/choice-group/choice-group";
export * from "./components/forms/number-input/number-input";
export * from "./components/forms/slider/slider";

// W2-B — pickers, switches and settings rows, with the portal panel and the "?" disclosure they
// open (moved up from W3).
export * from "./components/overlays/portal-panel/use-portal-panel";
export * from "./components/overlays/hover-disclosure/use-hover-disclosure";
export * from "./components/overlays/info-popover/info-popover";
export * from "./components/overlays/info-popover/help-fold";
export * from "./components/forms/select/select";
export * from "./components/forms/select/option-menu";
export * from "./components/forms/picker-list/picker-list";
export * from "./components/forms/switch/switch";
export * from "./components/forms/toggle-row/toggle-row";
export * from "./components/forms/segmented/segmented";
export * from "./components/forms/swatch-picker/swatch-picker";
export * from "./components/forms/pref-row/pref-row";

// W3-A — menus and hints: the dropdown panel and the Menu rows it holds, the row context menu
// (its hook and its pure gesture rules), the form-style picker built on the dropdown, and the
// tooltip with its document-wide `data-tooltip` layer.
export * from "./components/overlays/dropdown/dropdown";
export * from "./components/overlays/menu/menu";
export * from "./components/overlays/portal-panel/context-menu";
export * from "./components/overlays/portal-panel/use-row-context-menu";
export * from "./components/overlays/context-menu/context-menu";
export * from "./components/forms/select/form-picker";
export * from "./components/overlays/tooltip/tooltip";

// W3-B — dialogs: the Escape-layer stack and focus rules every overlay shares, the modal family,
// the drawer and the spring sheet with their motion helpers, and the lightbox.
export * from "./components/overlays/body-portal/body-portal";
export * from "./components/overlays/esc-layers/esc-layers";
export * from "./components/overlays/modal/modal";
export * from "./components/overlays/confirm-modal/confirm-modal";
export * from "./components/overlays/report-dialog/report-dialog";
// The problem report kit: a report, its redaction and its GitHub link, the one rule for which
// errors offer one, where reports open from, and the crash notice.
export * from "./components/report/redact";
export * from "./components/report/error-report";
export * from "./components/report/reportable";
export * from "./components/report/failure";
export * from "./components/report/failure-text";
export * from "./components/report/report-store";
export * from "./components/report/report-host";
export * from "./components/report/report-action";
export * from "./components/report/exception-report";
export * from "./components/report/crash-boundary";
export * from "./components/overlays/paged-dialog/paged-dialog";
export * from "./components/overlays/drawer/drawer";
export * from "./components/overlays/drawer/sheet";
export * from "./components/overlays/lightbox/lightbox";
// A surface that unfolds in place from its trigger, as a launcher's folder does.
export * from "./components/overlays/unfold-surface/unfold-surface";
// The unsaved-changes guard: the registry every dirty form and every save in flight joins, the
// hooks that join it and guard a dialog's close, and the host that draws the one discard prompt
// and the unload guard.
export * from "./components/forms/unsaved-changes/unsaved-changes";
export * from "./components/forms/unsaved-changes/use-unsaved-changes";
export * from "./components/forms/unsaved-changes/unsaved-changes-host";
export * from "./motion/spring";
export * from "./motion/sheet-physics";
export * from "./motion/use-reduced-motion";
export * from "./motion/use-arrived";

// W3-C — notices: the notice strip, and the toast stack that renders its toasts through it
// (with the `toast*` functions and their store).
export * from "./components/feedback/notice/notice-strip";
export * from "./components/overlays/toaster/toaster";
export * from "./components/overlays/progress-toasts/progress-toasts";
export * from "./components/overlays/corner-window/corner-window";
export * from "./components/overlays/download-panel/download-panel";

// W5 — content: Markdown as reading text and its pipeline, the code surface and block with the
// language tables, the type roles, and the diff viewer. The Shiki engine is not here: it is the
// `./highlighter` subpath, so no static import of this barrel reaches it.
export * from "./components/content/prose/prose";
export { ProseBlockTrailerProvider } from "./components/content/prose/block-trailer";
export type { ProseBlockTrailer } from "./components/content/prose/block-trailer";
export * from "./components/content/prose/markdown-plugins";
export * from "./components/content/prose/site-markdown-plugins";
export * from "./components/content/code-block/code-block";
export * from "./components/content/code-block/code-languages";
export * from "./components/content/code-block/code-place";
export * from "./components/content/code-block/far-blocks";
export * from "./components/content/code-block/reading-place";
export * from "./components/content/typography/typography";
export * from "./components/content/clamped-text/clamped-text";
export * from "./components/content/linked-text/linked-text";
export * from "./components/content/diff-viewer/diff-viewer";

export * from "./a2ui";

// W4-A — navigation, notices and readings: the tab bar, the grouped list's header, folder, more
// row and pager (with the page number a reader can type over), the create pair, the notice with
// its variants and the page to-do built on it, the progress bar, the duration slot and its live
// clock, the beta tag, the disclosure row, and the stat tile and chip.
export * from "./components/navigation/tabs/tabs";
export * from "./components/navigation/group-header/group-header";
export * from "./components/navigation/group-header/pager";
export * from "./components/navigation/group-header/page-field";
export * from "./components/actions/create-buttons/create-buttons";
export * from "./components/feedback/notice/notice";
export * from "./components/feedback/todo-notice/todo-notice";
export * from "./components/feedback/progress-bar/progress-bar";
export * from "./components/feedback/staged-progress/staged-progress";
// A run's steps one per line, each marked done, under way, failed or still to come.
export * from "./components/feedback/step-line/step-line";
export * from "./components/feedback/duration-slot/duration-slot";
// Retry — the retry and reconnect status every surface shares (trying, waiting with its countdown,
// gave up, blocked), its one-press buttons, and the second-ticking countdown under them.
export * from "./components/feedback/retry-status/countdown";
export * from "./components/feedback/retry-status/use-countdown";
export * from "./components/feedback/retry-status/countdown-text";
export * from "./components/feedback/retry-status/retry-status";
// A transfer under way: what comes over, the amount against the whole, and a thin bar.
export * from "./components/feedback/transfer-progress/transfer-progress";
export * from "./components/feedback/beta-badge/beta-badge";
export * from "./components/layout/disclosure-row/disclosure-row";
export * from "./components/layout/disclosure-row/disclosure-control";
export * from "./components/data/stat-tile/stat-tile";
export * from "./components/data/stat-chip/stat-chip";

// W4-B — layout and data: the card, the page frame and header, the ruled and the collapsible
// section, the fold every disclosure body tweens through, the entity header, list rows,
// label/value pairs, the log well and the table family.
export * from "./components/layout/card/card";
export * from "./components/layout/page/page";
export * from "./components/layout/ruled-section/ruled-section";
export * from "./components/layout/collapsible-section/collapsible-section";
export * from "./components/layout/fold/fold";
export * from "./components/layout/entity-header/entity-header";
export * from "./components/data/list-row/list-row";
export * from "./components/data/key-value/key-value";
export * from "./components/data/log-view/log-view";
// The log well behind a fold, with a copy button for the whole of it.
export * from "./components/data/log-fold/log-fold";
export * from "./components/data/table/table";
// The review before a removal: groups of one-line rows to choose from, with Select all.
export * from "./components/data/review-list/review-list";

// W4-C — navigation: the nav list and its rows, the rail of a paged dialog or a settings page.
export * from "./components/navigation/nav-list/nav-list";

// W8-A — charts: the theme's chart style, the primitives every mark is drawn through, the plot
// frame with its geometry, and the charts built on them — the token donut, the sparkline, the
// ring gauge and the legend.
export * from "./components/charts/chart-style";
export * from "./components/charts/marks/geom";
export * from "./components/charts/marks/marks";
export * from "./components/charts/marks/timeline-bar";
export * from "./components/charts/timeline-lane/timeline-lane";
export * from "./components/charts/chart-frame/chart-geom";
export * from "./components/charts/chart-frame/chart-frame";
export * from "./components/charts/token-donut/token-donut";
export * from "./components/charts/sparkline/sparkline";
export * from "./components/charts/ring/ring";
export * from "./components/charts/legend/legend";
// The basic charts drawn from data (an A2UI chart block draws one; the composites build on them):
// the value axis and stacks, the axis captions, the bar, horizontal bar and line charts, the pie,
// the scatter plot and the gauge.
export * from "./components/charts/cartesian/cartesian-data";
export * from "./components/charts/cartesian/plot-layout";
export * from "./components/charts/cartesian/plot-captions";
export * from "./components/charts/cartesian/bar-chart";
export * from "./components/charts/cartesian/hbar-chart";
export * from "./components/charts/cartesian/line-chart";
export * from "./components/charts/pie-chart/pie-chart";
export * from "./components/charts/scatter-chart/scatter-chart";
export * from "./components/charts/gauge/gauge";
// The usage bar: one total split into its parts as a stack, with its legend of sizes.
export * from "./components/charts/usage-bar/usage-bar";

// W8-B — the command palette: the search box over the caller's actions, and its filter.
export * from "./components/overlays/command-palette/command-palette";

// W6-A1 — the transcript's messages: what the person sent and the run's notice lines, streaming
// text (a reply, thinking, a summary, a tool's output) with its caret and the theme-paced reveal
// behind it, the assistant reply on it, and the changes card.
// The reveal's pacing (stream-reveal.ts) stays inside the family: its hook is the door.
export * from "./components/chat/message-bubble/message-bubble";
// The images and files a message carries: the composer and the sent message.
export * from "./components/chat/attachments/attachments";
export * from "./components/chat/stream-text/stream-text";
export * from "./components/chat/assistant-text/assistant-text";
export * from "./components/chat/assistant-text/streaming-caret";
export * from "./components/chat/assistant-text/use-stream-reveal";
export { rehypeStreamArrivals, pinArrivals } from "./components/content/prose/stream-arrivals";
export * from "./components/chat/assistant-text/stream-style";
export * from "./components/chat/changes-card/changes-card";

// W6-A2 — the transcript's work: the activity card (the agent's work group and the harness's
// events alike) and its rows (the thinking row, the tool call and the approval block it holds),
// the one-line note, and the subagent row.
export * from "./components/chat/activity-group/activity-group";
export * from "./components/chat/thinking-block/thinking-block";
export * from "./components/chat/tool-call-card/tool-call-card";
export * from "./components/chat/approval-block/approval-block";
export * from "./components/chat/transcript-note/transcript-note";
export * from "./components/chat/queued-tray/queued-tray";
export * from "./components/chat/subagent-chip/subagent-chip";

// W6-B — the composer: its card, chip row, toolbar triggers, action button and slash list, the
// dictation button and its level meter, the toolbar select, the context ring, the model picker,
// and the chips with remove buttons.
export * from "./components/chat/composer/composer";
export * from "./components/chat/composer/toolbar-trigger";
export * from "./components/chat/composer/record-button";
export * from "./components/chat/composer/microphone-meter";
export * from "./components/chat/composer/microphone-levels";
export * from "./components/chat/menu-select/menu-select";
export * from "./components/chat/menu-select/menu-toggle-row";
export * from "./components/chat/context-ring/context-ring";
export * from "./components/chat/model-select/model-select";
export * from "./components/forms/tag-input/tag-input";

// W6-C — the company channel: a sender's run of messages and its bubbles.
export * from "./components/chat/channel-bubble/channel-bubble";

// W7-A — files: the pointer-drag machine with the resize handle and the split pane built on it,
// the file tree and its row logic, the read-only file browser, the Files panel's tree and preview
// panes, the media player, the drop overlay, the file menu's rows, the in-place editor, the
// breadcrumbs and their fit, and the frontmatter helper the Markdown readers share.
export * from "./components/layout/resize-handle/use-pointer-drag";
export * from "./components/layout/resize-handle/resize-handle";
export * from "./components/layout/resize-handle/split-pane";
export * from "./components/files/file-tree/tree-rows";
export * from "./components/files/file-tree/file-tree";
export * from "./components/files/file-browser/file-browser";
export * from "./components/files/tree-pane/tree-pane";
export * from "./components/files/media-preview/media-preview";
export * from "./components/files/preview-pane/preview-pane";
export * from "./components/files/drop-overlay/drop-overlay";
export * from "./components/files/workspace-file-menu/workspace-file-menu";
export * from "./components/content/workspace-file-editor/workspace-file-editor";
export {
  caretAfterReplace,
  lineStartOffset,
} from "./components/content/workspace-file-editor/caret";
export * from "./components/navigation/breadcrumbs/crumb-fit";
export * from "./components/navigation/breadcrumbs/breadcrumbs";
export * from "./components/content/prose/frontmatter";

// W7-C — the dock: its tab strip and the strip inside a panel, its frame and header buttons, the
// start page of an empty dock and the launch tiles it shares with the App Center, the toolbar's
// dock toggles, and the floating launcher's ball and fan.
export * from "./components/navigation/dock-tabs/dock-tabs";
export * from "./components/navigation/panel-tabs/panel-tabs";
export * from "./components/shell/dock-frame/dock-frame";
export * from "./components/shell/dock-picker/dock-picker";
export * from "./components/shell/launch-grid/launch-grid";
export * from "./components/shell/panels-toolbar/panels-toolbar";
export * from "./components/shell/launcher/launcher";
// The floating ball built on the launcher's ball: drags to an edge and tucks away there.
export * from "./components/shell/floating-ball/floating-ball";
export * from "./components/shell/floating-ball/floating-ball-geometry";

// W7-B — the shell: the app window and its columns, the folded rail, the phone's top bar, the
// pinned sidebar's frame with its list header and controls, the conversation row with the hover
// actions it shares, and the app list's row with the speaker it and a dock tab wear.
export * from "./components/shell/app-shell/app-shell";
export * from "./components/shell/app-row/app-row";
export * from "./components/shell/audio-toggle/audio-toggle";
export * from "./components/shell/app-window/app-window";
export * from "./components/shell/app-window/app-window-bar";
export { WallpaperSurface } from "./components/shell/app-shell/wallpaper";
export type { WallpaperStyle } from "./components/shell/app-shell/wallpaper";
export * from "./components/shell/rail/rail";
export * from "./components/shell/mobile-top-bar/mobile-top-bar";
export * from "./components/shell/window-band/window-band";
export * from "./components/shell/sidebar-frame/sidebar-frame";
export * from "./components/shell/update-button/update-button";
export * from "./components/shell/session-row/session-row";

// The drag image every draggable row hands the browser: an opaque, themed copy of the row.
export * from "./components/overlays/drag-preview/drag-preview";

// Machines — the Machines page's presentation: the status pill and the state-to-look mapping, a
// job's stepper, the machine card and the list it sits in, the Machine dialog's toolbar, and the
// add dialog's shell (its body, host list and rows, and footer).
export * from "./components/machines/machine-status/machine-status";
export * from "./components/machines/machine-stepper/machine-stepper";
export * from "./components/machines/machine-card/machine-card";
export * from "./components/machines/machine-list/machine-list";
export * from "./components/machines/machine-toolbar/machine-toolbar";
export * from "./components/machines/add-machine/add-machine";

// Models: the Project's default-models dialog, and the guide shown before any model has a key.
export * from "./components/models/default-models-dialog/default-models-dialog";
export * from "./components/models/model-setup-guide/model-setup-guide";

// Reading and finding: the find-in-page machinery the app's find bar and the Markdown reader share
// (the text matcher, the DOM index with its highlight paint and reveal, the control row), the
// reader with its outline model, and the measured width a layout that follows its own room reads.
export * from "./components/content/find/find-text";
export * from "./components/content/find/find-dom";
export * from "./components/content/find/find-field";
export * from "./components/content/markdown-reader/outline";
export * from "./components/content/markdown-reader/markdown-reader";
export * from "./components/layout/measure/live-size";
export * from "./components/layout/measure/use-measured-width";

// The files browser's frame: its layout at the measured width, the toolbar row and the two panes,
// which the Workspace Files panel and the organization handbook both lay out with.
export * from "./components/files/files-frame/files-layout";
export * from "./components/files/files-frame/files-frame";

// Things in a catalogue and on an Agent — the Plugins page and an Agent's plugin sub-pages: the
// card a thing wears in a grid with its controls and the grid it sits in, the facts line, the
// status as a glyph and a word, the flat glyph that acts, a detail section's one-line rows, and
// the sub-page switch under a tab.
export * from "./components/data/entity-card/entity-card";
export * from "./components/data/meta-line/meta-line";
export * from "./components/feedback/status-mark/status-mark";
export * from "./components/actions/glyph-action/glyph-action";
export * from "./components/data/fact-row/fact-row";
// What a destructive action reaches, in its confirm: named up to a limit, the rest counted.
export * from "./components/data/impact-list/impact-list";
export * from "./components/navigation/sub-page-bar/sub-page-bar";
// Where a short guided flow stands: an installer's steps.
export * from "./components/navigation/step-trail/step-trail";

// A status page — a plugin's page in Settings: the strip at its head, the version element of a
// program the subject installs beside itself (with its "Details" fold), and the checklist of its
// preconditions.
export * from "./components/layout/status-strip/status-strip";
export * from "./components/feedback/installed-version/installed-version";
export * from "./components/data/checklist/checklist";

// The showcase family, shared with the public sites (site.ts): the cover, the cover card and its
// grid, the selected carousel and its turn-taking, and a product page's parts.
export * from "./components/showcase/cover";
export * from "./components/showcase/cover-card";
export * from "./components/showcase/showcase-layout-toggle";
export * from "./components/showcase/carousel-rotation";
export * from "./components/showcase/showcase-carousel";
export * from "./components/showcase/product-page";
// The store list: the in-app market's rows, one action each.
export * from "./components/showcase/store-row";

// Dates and times: the date, time, date-and-time and date-range fields, pickers after iOS's that
// write the native inputs' formats (`YYYY-MM-DD`, `HH:mm`, `YYYY-MM-DDTHH:mm`).
export { DateField } from "./components/forms/date-time/date-field";
export type { DateFieldProps } from "./components/forms/date-time/date-field";
export { TimeField } from "./components/forms/date-time/time-field";
export type { ClockProps, TimeFieldProps } from "./components/forms/date-time/time-field";
export { DateTimeField } from "./components/forms/date-time/date-time-field";
export type { DateTimeFieldProps } from "./components/forms/date-time/date-time-field";
export { DateRangeField } from "./components/forms/date-time/date-range-field";
export type {
  DateRangeFieldProps,
  DateRangeValue,
} from "./components/forms/date-time/date-range-field";
export type { PickerFieldProps } from "./components/forms/date-time/picker-trigger";
export type { HourCycle } from "./components/forms/date-time/date-locale";
