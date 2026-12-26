# Components for a page in TSX

What a page imports from `@prismshadow/penguin-ui` most often, with every prop. Read it whole
before you write a page, and don't look for the package's source: it isn't on the user's machine.
After the first load of a `.tsx`, `.harness/ui/` holds the rest and the exact types of the server
you run on; where the two differ, that server is right.

- `…attributes`: the element's usual attributes as well (`onClick`, `style`, `aria-label`).
  `className?` is a string; a component without either takes none.
- `glyph` and `icon` take a drawing, not a name: `ICONS.search` (*Icons*).
- A chart's `width` is in pixels: `const [ref, width] = useChartWidth()`, with `ref` on the
  `<div>` around it. Charts have no click handler: put a control beside one.
- `T`, `K` and `V` are the page's own string types, inferred from the value.

## Buttons and links

- **Button** `variant?: ButtonVariant; size?: "xs" | "sm" | "md" | "base" | "icon" | "icon-sm"; loading?: boolean; loadingLabel?: string; leading?: ReactNode; …attributes` The button: a small radius, a one-pixel line and a single accent, and nothing that moves but colour.
- **IconButton** `label: string; size?: "sm" | "md"; variant?: ButtonVariant; loading?: boolean; loadingLabel?: string; …attributes` A square button holding one glyph.
- **Link** `href: string; external?: boolean; variant?: "inline" | "standalone"; children?: ReactNode; …attributes` A text link, in the theme's link colour.
- **CopyButton** `text: string | (() => string); label: string; size?: "sm" | "md"; className?` Copy-to-clipboard button and the hook behind it.

## Forms

- **Field** `label?: ReactNode; hint?: ReactNode; error?: ReactNode; errorId?: string; required?: boolean; info?: ReactNode; infoLabel?: string; controlId?: string; children: ReactNode` Standard vertical field layout: an optional bold label above the control, and below it a red error if present, otherwise a hint.
- **FieldError** `id?: string; children: ReactNode` Field-level error text: placed directly below the offending input.
- **Input** `label?: string; hint?: string; info?: ReactNode; infoLabel?: string; error?: ReactNode; invalid?: boolean; size?: ControlSize; affix?: InputAffix; …attributes` Text controls: `Input` and `Textarea`, with an optional label and hint/error text, on the shared control look.
- **NumberInput** `label?: ReactNode; value: string; onChange: (text: string) => void; min?: number; max?: number; step?: number; unit?: string; placeholder?: string; required?: boolean; disabled?: boolean; size?: ControlSize; hint?: ReactNode; error?: ReactNode; stepLabels: { up: string; down: string }; id?: string; "aria-describedby"?: string` The number input: a number box with its unit drawn inside it, a minus and a plus after it that move the value by `step`.
- **Textarea** `label?: string; hint?: string; info?: ReactNode; infoLabel?: string; error?: string; invalid?: boolean; mono?: boolean; size?: ControlSize; …attributes`
- **SearchInput** `value: string; onChange: (value: string) => void; variant?: "field" | "panel" | "menu"; size?: ControlSize; clearLabel?: string; onClear?: () => void; alwaysClearable?: boolean; icon?: boolean; …attributes` The search box: a `type="search"` field with a clear button, and optionally a magnifier before the text.
- **DateField** `value: string; onChange: (value: string) => void; min?: string; max?: string; label?: string; hint?: string; info?: ReactNode; infoLabel?: string; error?: string; invalid?: boolean; required?: boolean; disabled?: boolean; placeholder?: string; name?: string; size?: ControlSize; id?: string; "aria-label"?: string; clearable?: boolean` A date field: the picker trigger, and a month calendar in its panel.
- **DateRangeField** `from: string; to: string; onChange: (range: DateRangeValue) => void; min?: string; max?: string; label?: string; hint?: string; info?: ReactNode; infoLabel?: string; error?: string; invalid?: boolean; required?: boolean; disabled?: boolean; placeholder?: string; name?: string; size?: ControlSize; id?: string; "aria-label"?: string; clearable?: boolean` A date-range field, after Material 3's range picker: the picker trigger, showing the span as its two dates in full.
- **TimeField** `value: string; onChange: (value: string) => void; min?: string; max?: string; label?: string; hint?: string; info?: ReactNode; infoLabel?: string; error?: string; invalid?: boolean; required?: boolean; disabled?: boolean; placeholder?: string; name?: string; size?: ControlSize; id?: string; "aria-label"?: string; clearable?: boolean; minuteStep?: number; hourCycle?: "h12" | "h23"` A time field: the picker trigger, and the time wheels in its panel, the hour wheel taking the focus, so "1430" typed straight away sets 14:30.
- **Select** `label?: string; hint?: string; error?: string; size?: ControlSize; info?: ReactNode; infoLabel?: string; …attributes` Dropdown select: **custom-drawn** (not the native browser select) but keeping the native API.
- **MenuSelect** `value?: V | readonly V[] | null; title?: ReactNode; children?: ReactNode; multiple?: boolean; options?: readonly MenuSelectOption<V>[]; note?: ReactNode; footer?: ReactNode; trigger: Omit<ToolbarTriggerProps, "expanded" | "onClick">; onChange?: (value: V) => void; keepOpen?: boolean; direction?: "up" | "down"; align?: "left" | "right"; menuClass?: string` The toolbar select: a `ToolbarTrigger` that opens a menu of choices in the shared panel.
- **Segmented** `options: ReadonlyArray<SegmentedOption<T>>; value: T; onChange: (v: T) => void; cols?: 2 | 3 | 4 | 5` Segmented control, for 2- to 5-way choices.
- **Checkbox** `checked: boolean; onChange: (checked: boolean) => void; indeterminate?: boolean; label?: ReactNode; hint?: ReactNode; size?: ControlSize; …attributes` The checkbox: a real `<input type="checkbox">`.
- **Switch** `checked: boolean; onChange: (checked: boolean) => void; …attributes` The on/off switch: a `button` with `role="switch"` + `aria-checked`.
- **RadioGroup** `label?: ReactNode; options: readonly RadioOption<T>[]; value: T; onChange: (value: T) => void; name?: string; orientation?: "vertical" | "horizontal"; size?: ControlSize; disabled?: boolean; className?`
- **Slider** `label?: ReactNode; value: number; onChange: (value: number) => void; min: number; max: number; step?: number; unit?: string; required?: boolean; disabled?: boolean; hint?: ReactNode; error?: ReactNode; decimals?: number; id?: string` The slider: a native `<input type="range">`.

## Lists, tables and cards

- **Card** `as?: "div" | "section" | "article" | "li"; padding?: "none" | "sm" | "md"; framed?: boolean; interactive?: boolean; children?: ReactNode; …attributes` The card: a bordered box on the surface that holds one thing.
- **CardHeader** `title: ReactNode; description?: ReactNode; info?: ReactNode; actions?: ReactNode; level?: 2 | 3 | 4; className?` The card's header: the title (with its "?"), an optional line under it, and the actions at the end.
- **RuledSection** `title: ReactNode; info?: ReactNode; count?: number; actions?: ReactNode; level?: 2 | 3; className?; children?: ReactNode` A ruled section: a titled run of content on a page, separated from the one above by a rule under its title rather than drawn as a box, so a page of sections reads as one column instead of a grid of cards.
- **ListRow** `leading?: ReactNode; title: ReactNode; titleTrail?: ReactNode; description?: ReactNode; meta?: ReactNode; trailing?: ReactNode; onClick?: () => void; onBodyClick?: MouseEventHandler<HTMLElement>; marked?: boolean; as?: "div" | "li"; className?` One row of a list in a flush card: a leading mark, a title with an optional line under it, a quiet meta text and the row's own actions at the end.
- **Table** `size?: "sm" | "md"; framed?: boolean; caption?: ReactNode; className?; tableClassName?: string; children?: ReactNode; …attributes` The data table: a header row in the small rung, medium weight and muted ink, ruled off from the body.
- **TableHead** `children?: ReactNode` The header: one row of `TableHeaderCell`s.
- **TableBody** `children?: ReactNode`
- **TableRow** `…attributes` A body row: ruled off from the next, lighter under the pointer.
- **TableHeaderCell** `align?: TableAlign; children?: ReactNode; …attributes` A column's name.
- **TableCell** `align?: TableAlign; numeric?: boolean; nowrap?: boolean; children?: ReactNode; …attributes`
- **KeyValue** `size?: "xs" | "sm"; className?; children?: ReactNode` Label/value pairs: a description list laid out as two columns, the labels as wide as the longest one and the values taking the rest.
- **KeyValueRow** `label: ReactNode; mono?: boolean; children?: ReactNode` One pair: the label in the muted ink, the value in the body ink.
- **StatTile** `icon?: string; label: string; value: ReactNode; tone?: ToneName; detail?: ReactNode; children?: ReactNode` One KPI as its own bordered tile: a small glyph beside the label, the value bold beneath it, and a quiet line of detail under that.
- **Pager** `page: number; pageCount: number; onChange: (page: number) => void; variant?: "compact" | "labelled"; previousLabel?: string; nextLabel?: string; lastPageLabel?: string; readout?: ReactNode; readoutLabel?: string; disabled?: boolean; className?` The page stepper of a paged list: a step back, where the reader stands, a step forward.
- **Tabs** `items: ReadonlyArray<TabItem<K>>; active: K; onChange: (key: K) => void; scrollLabels?: TabScrollLabels` The tab switcher (controlled): an underline tab bar that scrolls sideways on a narrow screen.

## Charts

- **BarChart** `categories: readonly string[]; series: readonly CartesianSeries[]; width: number; height?: number; stacked?: boolean; flush?: boolean; min?: number; max?: number; fmtValue: (v: number) => string; fmtCategory?: (c: string) => string; label: string; legend?: boolean; captions?: { x?: string; y?: string }` A bar chart from data: a column per category, and in it a bar per series.
- **LineChart** `categories: readonly string[]; series: readonly CartesianSeries[]; width: number; height?: number; area?: boolean; stacked?: boolean; frame?: "plot" | "bare"; pointLabels?: boolean; drawIn?: boolean; minSpan?: number; min?: number; max?: number; fmtValue: (v: number) => string; fmtCategory?: (c: string) => string; label: string; legend?: boolean; captions?: { x?: string; y?: string }` A line chart from data: each series a line through its categories, a dot on every point while the columns are wide enough to keep the dots apart.
- **HBarChart** `rows: readonly HBarRow[]; min?: number; max: number; track?: boolean; series?: readonly HBarSeries[]; fmtValue?: (v: number) => string; legend?: boolean; label: string` A horizontal bar chart: one row per item on a shared scale from `min` to `max`, each its label, what the caller sets beside it.
- **PieChart** `slices: readonly PieSlice[]; size?: number; donut?: boolean; fmtValue: (v: number) => string; label: string; legend?: "list" | "none"` A pie chart from data: one series as slices of a circle, clockwise from twelve o'clock in the order given, each its share of the total.
- **Sparkline** `values: readonly number[]; label: string; scale?: "zero" | "range"; minSpan?: number; area?: boolean; marker?: boolean; width?: number; height?: number; tone?: ToneName; className?` A sparkline: a series as one small line, with no axes and no ticks.
- **UsageBar** `segments: readonly UsageSegment[]; size?: "md" | "sm"; max?: number; legend?: boolean; label: string; className?` A usage bar: how one total splits into its parts, as one horizontal stack.
- **Legend** `items: readonly LegendItem[]; layout?: "inline" | "list"; label?: string; active?: string | null; pinned?: string | null; onHover?: (key: string | null) => void; onSelect?: (key: string) => void; mono?: boolean; className?` A chart's legend: each item a swatch painted the way its marks are, and its label.
- `useChartWidth(): [ RefObject<HTMLDivElement | null>, number ]` Measure the available width inside the chart card.

## States and messages

- **Badge** `size?: "sm" | "md"; tooltip?: string; id?: string; children: ReactNode; tone?: ToneName; variant?: "soft" | "outline" | "solid"` The badge: a small capsule that states something about the row it sits in.
- **Dot** `tone: ToneName; size?: "md" | "sm" | "xs"; pulse?: boolean; label?: string; className?` The state dot: a small solid disc in a tone's fill, beside a label or inside a row that already names the state.
- **Count** `n: number; max?: number`
- **Notice** `tone: NoticeStripTone; variant?: "strip" | "callout" | "inline" | "floating" | "banner"; title?: ReactNode; glyph?: string | ReactNode; dismiss?: NoticeDismiss; retry?: NoticeAction; action?: NoticeAction; role?: "alert" | "status"; singleLine?: boolean; className?; children: ReactNode` The notice: one component for the strip across a panel, the callout above a form and the inline notice inside one, built on NoticeStrip.
- **EmptyState** `title: ReactNode; description?: ReactNode; action?: ReactNode; dashed?: boolean` The empty state: what stands where a list or a detail would be when there is nothing in it.
- **LoadFailed** `title: string; description?: ReactNode; glyph?: string; children?: ReactNode; action?: LoadFailedAction | null; details?: { title: string; text: string } | null; report?: ErrorReport | (() => ErrorReport) | null` What stands in a pane, in place of its content, when that content could not be loaded.
- **Spinner** `size?: "md" | "sm" | "xs"; tone?: ToneName | "inherit"; label: string; className?` The one spinner: an arc turning on its track, beside or in place of what is still loading.
- **Skeleton** `className?` One placeholder block; `className` sets its size (a line of text by default).
- **ProgressBar** `value?: number; max?: number; indeterminate?: boolean; size?: "xs" | "sm" | "md"; tone?: ToneName | "accent"; label: string; className?; …attributes` A progress bar: how much of something is done (a download), or how much of a limit is used (a budget).
- **Toaster** The toast stack: mount once at the app root.
- `toastSuccess(text: string): void`
- `toastError(text: string, options?: ErrorToastOptions): void`

## Dialogs, menus and hints

- **Modal** `open: boolean; title: string; titleInfo?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; widthClass?: string; headerless?: boolean; bare?: boolean; fullScreenOnPhone?: boolean; closeLabel?: string` Modal dialog component: overlay fades in, panel rises into place; closes on Esc or clicking the overlay.
- **ConfirmModal** `open: boolean; title: string; onClose: () => void; onConfirm: () => void; confirmLabel: string; cancelLabel: string; confirmDisabled?: boolean; secondaryLabel?: string; onSecondary?: () => void; tone?: "danger" | "primary"; glyph?: string; busy?: boolean; busyCancel?: { label: string; onCancel?: (() => void) | undefined } | undefined; widthClass?: string; children: ReactNode` Confirmation dialog for destructive or overwriting actions.
- **Drawer** `open: boolean; side?: "left" | "right"; title?: string; onClose: () => void; children: ReactNode; widthClass?: string; closeLabel?: string` Drawer component (for mobile nav/panels): overlay fades in + panel slides in from the side.
- **Dropdown** `button: ReactNode; open: boolean; setOpen: (v: boolean) => void; children: ReactNode; menuClass?: string; menuStyle?: CSSProperties; className?; portal?: DropdownPortal; anchorRect?: AnchorRect | null; anchorElement?: RefObject<HTMLElement | null>; anchorOwner?: () => HTMLElement | null; returnFocus?: () => HTMLElement | null; onEscape?: () => void; focusOnOpen?: boolean` Dropdown container (controlled): clicking outside collapses it.
- **MenuItem** `label: ReactNode; onSelect?: () => void; glyph?: string | ReactNode; description?: ReactNode; trailing?: ReactNode; danger?: boolean; checked?: boolean; disabled?: boolean; href?: string; download?: string; density?: "sm" | "md"; role?: "menuitem" | "menuitemcheckbox" | "menuitemradio" | "option"; className?; tabIndex?: number; "aria-label"?: string`
- **Tooltip** `label: string; placement?: "right" | "bottom"; content?: "label" | "code" | "text"; extra?: boolean; suppressed?: boolean; className?; children: ReactNode` The app's one tooltip: a hover/focus panel for a control whose visible form is an icon alone, for a line a row truncates.
- **InfoPopover** `children: ReactNode; label?: string; size?: number; className?` Circled "?" that discloses an explanation on demand.

## Text

- **Heading** `level: 1 | 2 | 3 | 4 | 5 | 6; as?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "div" | "p" | "span"; display?: boolean; children?: ReactNode; …attributes` A heading on the theme's rung for its level.
- **Text** `variant?: "body" | "small" | "caption" | "eyebrow" | "mono" | "label"; as?: "p" | "span" | "div" | "label" | "dt" | "dd" | "figcaption"; children?: ReactNode; …attributes` Running text in one of the type roles.
- **Prose** `variant?: "body" | "compact" | "flush"; className?; text: string; streaming?: boolean; extraPlugins?: NonNullable<Options["remarkPlugins"]>; components?: Components; arrivals?: readonly RevealArrival[]` Markdown in its reading box.
- **InlineCode** `…attributes` A code span in running text: the data face on a neutral chip, at 0.85em of the text around it.
- **Kbd** `keys: readonly string[]; variant?: "caps" | "plain"; className?` A keyboard hint: the keys of one shortcut, in the order they are pressed (`["Ctrl", "`"]`).

## Types named above

- AnchorRect: `{ top: number; bottom: number; left: number; right: number }`
- ButtonVariant: `"primary" | "secondary" | "danger" | "ghost" | "link"`
- CartesianSeries: `{ label: string; values: readonly (number | null)[]; paint?: ChartPaint }`
- ChartPaint: `{ series: number } | { role: "ref" | "cacheRead" | "cacheWrite" | "output" } | { ink: string; swatch?: string }`
- ControlSize: `"base" | "sm"`
- DateRangeValue: `{ from: string; to: string }`
- DropdownPortal: `{ direction: "up" | "down"; align: "left" | "right" }`
- ErrorToastOptions: `{ report?: ErrorReport | (() => ErrorReport); action?: ToastAction }`
- HBarRow: `HBarSpanRow | HBarStackRow`
- HBarSeries: `{ label: string; paint?: ChartPaint }`
- HBarSpanRow: `{ from?: number; to: number; paint?: ChartPaint; tone?: ToneName; series?: number; stack?: undefined; label: ReactNode; value?: ReactNode; aside?: ReactNode }`
- HBarStackRow: `{ stack: readonly (number | null)[]; label: ReactNode; value?: ReactNode; aside?: ReactNode }`
- InputAffix: `{ leading?: ReactNode; trailing?: ReactNode }`
- LegendItem: `{ key: string; label: string; paint?: ChartPaint; shape?: "square" | "block" | "dash" | "tick" | "chip"; mark?: ReactNode; title?: string; value?: ReactNode; interactive?: boolean }`
- LoadFailedAction: `{ label: string; onClick: () => void }`
- MenuSelectOption: `{ value: V; label: ReactNode; glyph?: string | ReactNode; detail?: ReactNode; disabled?: boolean; trailing?: ReactNode }`
- NoticeAction: `{ label: string; onClick: () => void; ariaLabel?: string; busy?: boolean; disabled?: boolean }`
- NoticeDismiss: `{ onClick: () => void; label?: string; ariaLabel?: string; disabled?: boolean }`
- NoticeStripTone: `Exclude<ToneName, "done">`
- PieSlice: `{ label: string; value: number; paint?: ChartPaint }`
- RadioOption: `{ value: T; label: ReactNode; hint?: ReactNode; disabled?: boolean }`
- SegmentedOption: `{ value: T; label: string; shortLabel?: string; badge?: { node: ReactNode; name: string } }`
- TabItem: `{ key: K; label: string; badge?: string | null }`
- TabScrollLabels: `{ previous: string; next: string }`
- TableAlign: `"left" | "center" | "right"`
- ToastAction: `{ label: string; onPress: () => void }`
- ToneName: `"attention" | "danger" | "done" | "info" | "neutral" | "success"`
- ToolbarTriggerProps: `{ glyph: string | ReactNode; label?: ReactNode; caret?: boolean; badge?: number; ariaLabel: string; tooltip?: string; disabled?: boolean; width?: "sm" | "md"; expanded?: boolean; ariaHaspopup?: "dialog" | "listbox" | "menu"; onClick?: () => void }`
- UsageSegment: `{ key: string; label: string; value: number; paint: ChartPaint; display: string }`

## Icons

`<GlyphIcon d={ICONS.search} size={16} />`, in the ink of the text around it. The names:
airplane, alarmClock, alertCircle, angleBrackets, anvil, appLayout, appWindow, archive, archiveRestore, arrowDown, arrowDownToLine, arrowLeft, arrowLeftCentered, arrowRightCentered, arrowUp, arrowUpDown, arrowUpFromLine, arrowUpRight, barChart, bell, blocks, bookOpen, boxArrowOut, brain, bubbleLines, building, calendar, chainLink, check, checkCircle, chevronDown, chevronLeft, chevronLeftPipe, chevronRight, chevronRightPipe, chevronUp, chevronsDownUp, chip, clipboard, clock, clockCompact, coin, compress, copy, copyright, cornersIn, cornersOut, cross, cube, dashboard, database, dollarCircle, doorOpen, download, ellipsis, externalLink, eye, eyeOff, file, filePlus, fishHook, folder, folderOpen, folderPlus, gauge, gear, gitBranch, globe, hand, handGrab, hardDrive, hash, helpCircle, history, hourglass, house, image, info, kanban, key, keyOff, keyboard, keyboardChevronDown, keyboardChevronUp, layoutGrid, layoutList, letterMArrow, lightbulb, menu, messagePlus, microphone, minus, monitor, moon, network, panelBottom, panelLeft, panelLeftText, panelRight, paperPlane, paperclip, pause, penLine, pencil, percent, pin, play, plug, plugLifted, plus, pulse, puzzle, quote, rectangle, rectangleCheck, refresh, robot, robotPair, robotPlus, rotateCcw, rotateCw, search, server, shieldAlert, shieldCheck, shieldHalf, shieldOff, signIn, signOut, sliders, slidersHorizontal, sparkle, sparkles, speaker, speakerMuted, square, squareStack, star, stopCircle, sun, sunrise, target, targetArrow, terminalPrompt, terminalWindow, textLines, tiles, trash, triangleAlert, trophy, undo, upload, user, userCircle, userPlus, users, wand, wrapText, wrench, xCircle, zap.

## Variables for your own stylesheet

Every theme sets them, so a page that reads them follows light, dark and the user's theme.

- Surfaces: `--ui-canvas`, `--ui-surface`, `--ui-surface-muted`, `--ui-fill-neutral`, `--ui-inset`
- Text: `--ui-fg`, `--ui-fg-emphasis`, `--ui-fg-muted`, `--ui-fg-subtle`, `--ui-fg-link`, `--ui-fg-link-hover`
- Lines: `--ui-line`, `--ui-line-muted`, `--ui-line-emphasis`, `--ui-divider`
- Accent: `--ui-accent`, `--ui-accent-hover`, `--ui-accent-active`, `--ui-accent-fg`, `--ui-accent-muted`, `--ui-accent-tint`, `--ui-accent-line`
- Tones (`<tone>` is a ToneName): `--ui-tone-<tone>-fg`, `--ui-tone-<tone>-bg`, `--ui-tone-<tone>-line`, `--ui-tone-<tone>-emphasis`, `--ui-tone-<tone>-emphasis-fg`
- Charts: `--ui-chart-1`, `--ui-chart-2`, `--ui-chart-3`, `--ui-chart-4`, `--ui-chart-5`, `--ui-chart-6`, `--ui-chart-7`, `--ui-chart-8`, `--ui-chart-ref`, `--ui-chart-grid`, `--ui-chart-axis`, `--ui-chart-bar-fill`, `--ui-chart-bar-radius`, `--ui-chart-line-width`
- Corners: `--ui-radius-xs`, `--ui-radius-sm`, `--ui-radius-md`, `--ui-radius-lg`, `--ui-radius-xl`, `--ui-radius-pill`, `--ui-radius-control`
- Shadows: `--ui-shadow-flat`, `--ui-shadow-raised`, `--ui-shadow-overlay`
- Fonts: `--ui-font-sans`, `--ui-font-ui`, `--ui-font-mono`, `--ui-font-display`, `--ui-font-cjk`
- Text sizes: `--ui-text-body-size`, `--ui-text-body-lh`, `--ui-text-small-size`, `--ui-text-small-lh`, `--ui-text-caption-size`, `--ui-text-caption-lh`
