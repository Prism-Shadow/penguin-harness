/**
 * The style hooks: the closed list of `ui-*` classes a component may carry so that a theme can
 * give it a treatment tokens cannot express (a backdrop blur, a ruled frame, a stepped animation,
 * a colour field behind the app window, connector rules between nested rows).
 *
 * A hook names a job, never a look. The component carries the class, and each theme pack decides
 * what the hook does, which may be nothing. The base, Frost, writes its recipes in `@layer
 * ui-base` keyed on `data-theme-base="modern"`, so they are the rendering of every pack built on
 * it; a pack writes its own in `@layer ui-theme` for a hook it changes and leaves the rest to the
 * base; Primer and Console, on the foundation alone, draw only their own (their `.ui-glass` and
 * Primer's `.ui-shell` are no-ops). Both layers sit after Tailwind's `utilities`, so a recipe
 * beats the utilities its host also carries.
 *
 * Only the names below exist. A `ui-*` class outside this list is a decoration without a job, and
 * the package's de-slop guard fails it. Adding a hook is a design change: add it here, list its
 * allowed hosts and its anatomy, and say what the foundation shows until a pack says otherwise; a
 * pack writes a recipe only for a hook it uses.
 *
 * | hook               | the job                                                  | anatomy the recipes rely on                           |
 * | ------------------ | -------------------------------------------------------- | ----------------------------------------------------- |
 * | `ui-glass`         | a transient layer over content: menus, popovers, the     | a dialog is `[role="dialog"]`, its head, padded body and foot direct children `data-slot="head" \| "body" \| "foot"` (a caller-owned body carries no slot); a menu's rows are `[role="menu"] > [role^="menuitem"]`, a listbox panel's `[role="option"]` children; a tile carries `data-glass="tile"` and its hue as its ink; an optional wallpaper uses a separate `data-glass="navigation"` backdrop |
 * |                    | modal card, the floating composer and launcher, a sticky |                                                       |
 * |                    | page header — and a plugin or skill tile, the one glass  |                                                       |
 * |                    | that is not transient                                    |                                                       |
 * |                    | hosts: `ComposerCard` and its `SlashMenu`, `Modal`,      |                                                       |
 * |                    | `Dropdown`, the selects, popovers and tooltips,          |                                                       |
 * |                    | `SkillTile`                                              |                                                       |
 * | `ui-eyebrow`       | a group label naming the items below it (never directly  | —                                                     |
 * |                    | above an `h1`–`h4`); hosts: `Text variant="eyebrow"`,    |                                                       |
 * |                    | the sidebar's and group headers' labels, and the public  |                                                       |
 * |                    | sites' `SiteToc` and `SiteSidebarNav` section labels     |                                                       |
 * | `ui-display`      | the one display title of a page or hero                  | only on an `h1` or `[aria-level="1"]`                 |
 * |                    | hosts: `Heading level={1} display`, `PageHeader`'s title |                                                       |
 * | `ui-live`          | motion for something that is running right now           | `data-live="dot" \| "caret" \| "spinner" \| "bar"`; the spinner draws twice, direct children `data-set="arc" \| "scribble"` |
 * |                    | hosts: the Spinner, a pulsing Dot, the streaming caret   |                                                       |
 * | `ui-frame`         | a ruled box with a head, a body, a foot and panes        | children carry `data-slot="head" \| "body" \| "foot" \| "pane"` |
 * |                    | hosts: the transcript's cards and harness notes, the     |                                                       |
 * |                    | code block, `Card`, a framed `Table`                     |                                                       |
 * | `ui-underline-nav` | the selected-tab marker of a tab bar (a page's tabs, a   | items `[role="tab"]`, selected by `aria-selected="true"` |
 * |                    | dock's tab strip)                                        |                                                       |
 * | `ui-shell`         | the app window: a navigation column beside a main column | children carry `data-slot="nav" \| "main"` (a right column may carry `"dock"`); the selected nav row is `[aria-current="page"]`; in a desktop window the shell carries `data-window-band` and an absolutely placed `data-slot="band"` child holds the title band, in the nav colour (window-band.css) |
 * |                    | host: `AppShell`                                         |                                                       |
 * | `ui-icon-decor`    | an icon that says nothing its label does not already say | on the icon itself (or the element holding only it); optional `data-role="nav" \| "group" \| "menu" \| "empty"` |
 * |                    | hosts: the icon renderers' call sites, `NavRow`'s glyph  |                                                       |
 * | `ui-tree`          | a container whose rows nest                              | rows carry `data-depth="0"…"8"`, the last row of a level `data-last="true"`; a row's children may follow it in a `data-branch` element carrying the children's `data-depth` |
 * | `ui-field`         | a labelled control row                                   | children carry `data-slot="label" \| "control"` and optionally `"hint"` |
 * | `ui-activity`      | a row of the transcript's work: a step of the agent's    | `data-kind="thinking" \| "tool" \| "event"`, `data-state="running" \| "done" \| "error"`; descendants may carry `data-slot="label" \| "detail" \| "progress" \| "mark" \| "toggle" \| "toggle-end"` (the progress slot exists only while running, hidden by the host — a recipe that draws it sets `display` itself; `mark` wraps the leading status icon; `toggle` is the fold's chevron after the words, carried to the far edge by `order-last`; `toggle-end` is a chevron button at a row's end that a theme showing `toggle` hides); a row that opens holds its expanded body in a `data-slot="body"` element after the row (an `ActivityGroup`'s body is its frame's `body`), and what shows under a row whatever its fold (a call's approval) in a `data-slot="under"` element before the body |
 * |                    | (a thinking row, a tool-call row — `DisclosureRow` —     |                                                       |
 * |                    | and the head of the `ActivityGroup` holding them) or an  |                                                       |
 * |                    | event of the harness's (an `event` `ActivityGroup`,      |                                                       |
 * |                    | `TranscriptNote`)                                        |                                                       |
 * | `ui-notice`        | a notice: a toast, an inline notice strip                | `data-tone="info" \| "success" \| "warning" \| "danger" \| "neutral"`; children may carry `data-slot="lead" \| "icon" \| "title" \| "body" \| "actions"` |
 * | `ui-chart`         | a chart's root (its `<svg>`)                             | parts carry `data-part="grid" \| "axis" \| "series" \| "area" \| "bar" \| "point" \| "label"`; a mark of a series carries `data-series="<n>"` (a palette slot) or `data-series="ref" \| "cache-read" \| "cache-write" \| "output"` (a named colour); a filled mark (bar, area, point, and a timeline bar's HTML twin) carries its paint as `--_paint`; a legend's or a bubble's swatch, outside the root, is `data-part="swatch"` with `data-shape="square" \| "block" \| "chip" \| "dash" \| "tick"`, its series and its `--_paint` |
 * | `ui-scrim`         | the dimmed layer behind a dialog, drawer or sheet        | —                                                     |
 * | `ui-stream`        | text that may still be streaming in: an assistant        | `data-state="streaming" \| "done"` (and `data-settling` for the moments a settled host eases its veil away); while streaming, the markdown blocks (or a `<pre>` host's text node) are followed by the stream's edge, a direct child `data-slot="caret"`, and then by anything the host appends; under a `fade` reveal, runs of text that just arrived (or elements that arrived whole) carry `data-arrive` until they have faded in |
 * |                    | reply, a thinking row, a compaction summary, a tool's    |                                                       |
 * |                    | output; host: `StreamText`                               |                                                       |
 * | `ui-glyph`         | an icon drawn in every theme's style; the theme's CSS    | direct children `data-set="line" \| "octicons" \| "pixel"`, one drawing each; the line set may hold a `data-part="duo"` body under its stroke; a decorative glyph may carry `data-tint="<hue>"` |
 * |                    | shows its own; hosts: `GlyphIcon`, `GlyphMark`           |                                                       |
 * | `ui-avatar`        | an Agent's default avatar drawn in every theme's style;  | direct children `data-variant="flat" \| "soft" \| "pixel"`, one drawing each (agent-avatar-variants.tsx); an Agent's own picture is an `<img>` host with none |
 * |                    | the theme's CSS shows its own; host: `AgentAvatar`       |                                                       |
 * | `ui-showcase`      | a cover-led showcase: a cover card, the selected         | a host's root names itself in `data-part="card" \| "cover" \| "carousel" \| "product-hero"`; a cover's drawing is a `data-part="art"` holding its `"tile"`, or, for a screenshot cover (`data-kind="shot"`), a `data-part="shot"` picture; the product page's other parts stand beside the hero, outside every host, and name themselves `"gallery" \| "section" \| "parts" \| "prompt" \| "columns" \| "facts"` |
 * |                    | carousel, a product hero; hosts: `Cover`, `CoverCard`,   |                                                       |
 * |                    | `ShowcaseCarousel`, `ProductHero`                        |                                                       |
 * | `ui-segmented`     | a segmented control: one choice among a few options laid | its options are direct children `<button>`, each saying whether it is on in `aria-pressed="true" \| "false"` |
 * |                    | side by side; host: `Segmented`                          |                                                       |
 * | `ui-action`        | the primary action that heads a navigation list (New     | on the row itself, a `<button>` or an `<a>`; while its page is the one open it is `[aria-current="page"]` |
 * |                    | chat); hosts: `NavRow`, `RailItem`                       |                                                       |
 * | `ui-widget`        | a glanceable reading set apart from the prose: a         | `data-widget="weather" \| "clock" \| "countdown" \| "metrics" \| "chart" \| "resources"`; direct children `data-slot="head" \| "body" \| "foot"`; inside, `data-figure` marks a big numeral, `data-tile` a tile, `data-art` an illustration's svg; `data-offscreen` while scrolled away |
 * |                    | weather, clock, countdown, metrics, chart or resources   |                                                       |
 * |                    | tile in a reply; host: `WidgetSurface`                   |                                                       |
 * | `ui-floe`          | a solid block of a Floe reply, told apart from the prose | `data-floe` names the component; direct children `data-slot="head" \| "body" \| "foot"`; inside, `data-figure` marks a big numeral |
 * |                    | at a glance; host: `Plate`                               |                                                       |
 * | `ui-edge`          | the edge of a box a person presses, types into or wrote: | a text field that failed validation carries `aria-invalid="true"` on itself or on its direct child `<input>` / `<textarea>`; a switch is `role="switch"`; a drawn checkbox or radio (not the native one) is an `aria-hidden` `<span>`; a host drawn round carries `rounded-full`, a capsule `rounded-[var(--ui-radius-pill)]`; a `Button` names its variant, `data-variant="primary" \| "secondary" \| "danger"` |
 * |                    | a button with a fill or a line, a text field or a select |                                                       |
 * |                    | trigger, a checkbox's box, a radio's disc, a switch's    |                                                       |
 * |                    | track, the start page's pickers and the person's own     |                                                       |
 * |                    | message bubble; hosts: `Button`, `Input`, `Textarea`,    |                                                       |
 * |                    | `Select`, `OptionMenu`, `SearchInput`, `PickerTrigger`,  |                                                       |
 * |                    | `FormPickerTrigger`, `Checkbox`, `CheckboxBox`, `Radio`, |                                                       |
 * |                    | `RadioDisc`, `Switch`, `MessageBubble`, `AgentSelect`,   |                                                       |
 * |                    | `WorkspaceSelect`                                        |                                                       |
 * | `ui-start`         | the start page (/chat/new) as a whole; host:             | descendants carry `data-slot="brand" \| "title" \| "version" \| "composer" \| "examples" \| "suggestion" \| "saved-prompt"`; a chosen prompt uses `aria-current="true"` |
 * |                    | `StartDashboard`                                         |                                                       |
 * | `ui-library`       | the model library's groups and their model cards; host:  | descendants carry `data-slot="group" \| "head" \| "cards" \| "card" \| "name" \| "count" \| "tags" \| "meta" \| "price" \| "state"` (a group's head holds its `name` and `count`, a card its `name`), the bar folding the rest of the groups away `"fold"` and Add group `"add"`; a pinned group `data-pinned="true"` |
 * |                    | `ModelsPage`                                             |                                                       |
 * | `ui-ledger`        | a reading of numbers set apart as a ledger; hosts:       | its readings are `data-slot="row"` (a label beside its figure) or `data-slot="tile"` (the two stacked), each holding a `data-slot="label"` and a `data-slot="figure"`; a score label marks its change with `data-tone="muted" \| "success" \| "danger"` |
 * |                    | `SummaryCard`, `StatTile`                                |                                                       |
 * | `ui-empty`         | an empty state; host: `EmptyState`                       | `data-form="page" \| "slot"`; descendants carry `data-slot="art" \| "title" \| "description" \| "action"`; the page form's `art` holds one drawing per style, direct children `data-set="line" \| "doodle"` |
 * | `ui-run`           | the conversation's run indicator in the chat toolbar;    | `data-state="running"`; descendants carry `data-slot="mark" \| "label"` |
 * |                    | host: `RunStatus`                                        |                                                       |
 * | `ui-waiting`       | a waiting state: a page, a tab or a list whose data is   | `data-state="pending" \| "shown"` (laid out but hidden while pending); `data-form="rows" \| "page" \| "custom"`; its placeholder blocks are `[data-skeleton]` descendants |
 * |                    | on the way; host: `Waiting`                              |                                                       |
 *
 * `ui-shell` is the one place a theme may paint a field of colour, and the field is one flat
 * colour, never a gradient: Frost lays a flat grey field behind the window and sets the
 * navigation column on it as milky, translucent glass with a lit inner edge, so the column comes
 * out a step off the opaque near-white main column — the glass takes no backdrop filter, since
 * the field is all that lies behind it and the column must not become a stacking context;
 * Console rules the columns off each other with hairlines, full bleed; Primer changes nothing —
 * the window's look is its own classes.
 *
 * `ui-glass` is a floating layer's frost, and in Frost it also dresses the one glass that does
 * not float: a plugin or skill tile (`SkillTile`, `data-glass="tile"`), a translucent square in
 * the tile's own hue with a hairline edge, a lit top and a deeper foot. Primer and Console have
 * no glass recipe, so a tile keeps its host's tinted square there. Frost's dialog is opaque, its
 * head and foot draw no rule, the title sits a section title's distance above the body, and a
 * menu's rows are inset bands concentric with the panel. An opted-in shell wallpaper uses
 * `NavigationBackdrop` (`data-glass="navigation"`) in all themes: only this separate layer
 * filters the image, preserving the navigation column's menu positioning.
 *
 * Public-site chrome uses the same floating-layer hook on `SiteHeader` and its menu.
 * `site.css` keeps those surfaces fixed while the gallery changes the app theme below them.
 *
 * The three structure hooks (2026-09-19) are how the themes differ in organisation, not only in
 * colour and radius:
 *
 * - `ui-icon-decor` marks the icons a theme may recolour or drop: a nav row's glyph, a group
 *   header's, a menu row's, an empty state's illustration — never a status mark, a file kind, a
 *   tool glyph or an avatar, which carry information and stay in every theme. Primer keeps them
 *   monochrome; Frost paints each in its glyph's hue — `data-tint`, one of the nine
 *   `--ui-icon-tint-*` tokens, chosen per glyph by concept family (`ICON_TINTS`) so a concept
 *   wears one colour everywhere — for the `nav`, `group` and `empty` roles, the muted ink for a
 *   decorative path with no tint, and a menu row's icon keeps the row's own ink (a danger row
 *   keeps its red); Console hides them, so the eyebrow and the selected row's weight carry the
 *   structure and it shows far fewer icons.
 *   A call site applies it by passing `decor="<role>"` to an icon renderer (`GlyphIcon`,
 *   `Glyph`), which writes the class, `data-role` and, for a registry glyph, `data-tint` for
 *   it; the hook guard reads the prop on the call site and holds the enclosing row or header to
 *   the host list. A wrapper that holds only the icon may carry the class itself instead, so a
 *   hidden icon leaves no empty box behind in a flex row.
 * - `ui-tree` marks a list whose rows nest: a file tree, an activity group's rows under its head
 *   (a work group's steps, a compaction's sections, an MCP connection's servers), a plan's
 *   sub-steps, the subagent call graph. A host indents its rows itself, by
 *   `calc(var(--ui-tree-inset) + var(--ui-tree-indent) * depth)`, so every theme's connector
 *   rules land on the same columns; rows directly under the container's own head (an activity
 *   group's rows) are depth 1, a tree's roots depth 0, and depths past 8 draw
 *   as 8. Console draws `├─` / `└─` connector rules in CSS (no box, no glyphs in the markup) and
 *   takes the box away from a frame whose body is a tree; Frost indents against a soft guide
 *   rule and keeps its card; Primer keeps today's bordered box. A branch is a plain block
 *   holding one level's rows right after their parent row (`<li data-depth="1">` then
 *   `<div data-branch data-depth="2">`); the recipes continue the parent's rule alongside it.
 *   Rows draw with `::before` / `::after`, so a tree row carries no pseudo-elements of its own.
 * - `ui-field` marks a labelled control row — a form field or a settings row — so a theme can
 *   lay its parts out its own way: Primer keeps the host's layout (label above in a form, label
 *   left and control right in settings); Frost keeps the host's row and sets it as a band in a
 *   soft-filled group, the block's first and last rows rounded; Console sets a tabular row with
 *   a fixed label column (`--ui-field-label-w`) and the control left-aligned in the next, the
 *   hint under the control, so a settings page reads like a table. The hint (or error) may be its
 *   own slot or sit inside the label slot. A settings row (`PrefRow`) is a grid whose first line
 *   is one height in every row — the label slot offset to centre the title's line on it, the
 *   control slot at least that tall with its content centred — and whose hint is its own slot,
 *   in the row's second grid row; a recipe that moves the slots keeps that first line.
 *
 * `ui-activity` (2026-09-29) is how a theme renders work in progress without the component
 * knowing which theme runs. The host writes what it knows — the kind of step, its state, and
 * which descendant is the mark, the label, the detail (a path, an argument preview, a duration)
 * and the progress slot — and stays a plain row under Primer. The hosts are the activity
 * family's two components, `ActivityGroup` (the card: the agent's work group, and every harness
 * event that opens) and `DisclosureRow` (a row in it: a thinking step, a tool call, a
 * compaction's section, an MCP server), and `TranscriptNote`, the family's one-line note, built
 * from the same head pieces. A failed step's label takes the danger ink from its host in every
 * theme, so a failure never rests on its mark alone.
 *
 * Frost draws the family as words, the way Codex and macOS show work in progress: no status mark
 * (the mark slot is hidden in the running and done states, so a row reads as its label, its
 * details and the small chevron after them; an error keeps its cross beside the danger-ink
 * label), no fill on hover (a hover lifts the label and the details to the body ink, and a
 * keyboard focus ring is drawn inside the row) and no rules (the card's box, the rule under its
 * head, the dividers between rows and the top rule of a row's expanded body are transparent) —
 * nothing around the row, no ring and no halo. While a step runs a soft highlight in the
 * accent's hue sweeps across its label; at rest nothing is added. Console renders a transcript:
 * the label in the mono face at the small rung, uppercase and tracked, muted once done and full
 * ink while running, the detail muted, no box around the row and no fill that moves between
 * rest, hover, open and stuck (a hover changes the ink alone), and a hatched block bar in the
 * progress slot while the step runs; a step in a work group hangs off the `└` its `ui-tree` row
 * draws. Both recipes go still under reduced motion (a plain label, the bar holding one fill)
 * and read as finished at rest. Primer and Console keep the host's status icon (Console turns a
 * settled fold's into its ▸ / ▾ mark); only Frost drops it.
 *
 * The kind is `thinking`, `tool` or `event`. An event is something the harness did or injected
 * rather than a step the agent took — a compaction and its sections, an MCP connection and its
 * servers, a background task settling, an injected message, a trigger, attached files, a
 * handoff — written on the agent's own anatomy: an `ActivityGroup` of the `event` kind for a
 * card, `TranscriptNote` for one line. No recipe branches on the kind, so an event renders as a
 * step in the same state does (settled, or running while a compaction or a connection is in
 * flight), and a harness row reads as a work group in every theme: Primer's card or grey pill,
 * Frost's line of words, Console's transcript line with the fold mark leading. A hover answers
 * only a row that does something (one that is or holds a button); a note with nothing to open is
 * held still in every theme. A harness row's label is a fixed phrase and
 * never holds a name, since a recipe may recase the label (Console uppercases it): the task,
 * the organization, the skills, the files, the agent, the server or the objective it names sits
 * in a detail, which no recipe recases.
 *
 * `ui-notice` and `ui-chart` (2026-09-29) let notices and charts differ per theme where their
 * components had one look. A notice names its tone; Primer keeps the host's own strip, Frost
 * floats a soft card on the overlay surface with the tone as one small dot of its ink, Console
 * prints a console status line — a bracketed tone tag (`[INFO]`, `[ OK ]`, `[WARN]`, `[FAIL]`,
 * `[NOTE]`) in the tone's ink and the mono face, the message in the reading face, nothing
 * round it. A chart names its parts;
 * Primer keeps the host's drawing, Frost draws soft low-chroma series, translucent bars with no
 * outline, round joins, caps and points and a fading area, Console draws thin solid
 * bars outlined in the ink, a dashed grid on crisp pixels, axis labels as tracked mono capitals
 * and 1px stepped lines with square joins. Nearly all of that is tokens the chart primitives
 * read (`--ui-chart-*`); a recipe adds only what a token cannot say — dashes, joins and caps,
 * pixel alignment, a fade. A series keeps the colour its host gave it in every theme.
 *
 * `ui-scrim` (2026-09-30) is the backdrop a dialog, drawer or sheet dims the page with: the host
 * paints its dim from `--ui-overlay-backdrop` and carries the hook, whether the scrim is a
 * sibling behind the panel or the full-viewport overlay the panel sits in. All three themes leave
 * the dim as it is — the page behind a dialog is dimmed, never blurred: Frost keeps its frost for
 * the chrome (the navigation column, the plugin tiles) and the layers floating over content, and
 * its dialogs are opaque. The hook stays the door a theme would take to treat the backdrop. It
 * moves only with the host's fade, so reduced motion needs nothing from it.
 *
 * `ui-stream` (2026-09-30) is how a theme shows text arriving. The host is `StreamText`, the one
 * body every streaming text renders through (2026-10-03): the assistant reply (`AssistantText`
 * wraps it), a thinking row's text, a compaction's summary and a tool call's output (its plain
 * format, a `<pre>` whose height cap waits until it is done), so the four reveal alike. It stays
 * `data-state="streaming"` until its paced reveal (`--ui-stream-reveal` / `--ui-stream-rate`,
 * tokens.ts) has caught up with the stream, and until then renders the stream's edge — the caret
 * slot, `StreamingCaret`, itself a `ui-live` caret — as a direct child right after the markdown
 * blocks or the text; whatever else it holds (a stop reason, a files card) comes after the
 * caret, and the host holds those back until `done`. Primer changes nothing: the host's own
 * pulsing caret glyph stays. Frost hides the caret and lets the trailing
 * lines surface through a soft veil — a mask on the host that fades the last line and a half to
 * six tenths of its ink, so the newest words are the faintest and whatever lies behind them (the
 * page, a card, a custom background image) shows through with nothing painted over it — drawn
 * only while the caret is the host's last child, so the veil covers the text and never what the
 * host appends after it. How far it is drawn is the registered `--_stream-veil`; on `done` the host
 * holds `data-settling` while a theme's transition on it runs, so the veil eases away over the
 * reveal duration instead of snapping off, and drops the attribute once the transition ends (at
 * once where no theme transitions it), so a settled reply carries no mask. Under Frost's `fade`
 * reveal each run of words the reveal puts on screen also fades in on its own — `data-arrive` on
 * the run, which theme.css fades over the reveal duration, with nothing painted — and the host
 * renders without the runs once the last has faded, so a settled reply is the markup of one that
 * never streamed. Console draws
 * the caret as a solid block cursor in the body ink, a mono cell wide, blinking in steps, and
 * runs a last paragraph in so the cursor follows its last character; nothing else moves. Under
 * reduced motion the caret holds still and Frost draws no veil.
 *
 * `ui-glyph` is how the themes draw icons in their own styles without a component knowing which
 * runs. Its hosts are the two icon renderers: `GlyphIcon` for a registry glyph (a path the
 * registry does not hold gets no hook and stays a line everywhere) and `GlyphMark` for the marks
 * drawn as components (the caret, the check, the plus, the trays, the close cross, the collapse
 * chevron). Each draws the glyph three times inside its `<svg>`, one direct child per set: the
 * `line` group (the stroke drawing on the host's grid, with an optional `duo` body under it), the
 * `octicons` svg (GitHub's 16-grid filled drawing, scaled to the box) and the `pixel` svg (a
 * 16x16 drawing on crisp edges, laid out one cell to a CSS pixel from a 13px box up, so it spills
 * a little past a box under 16px). The foundation shows the line set, hides the other two and sets
 * the duo body's opacity from `--ui-icon-duo-opacity`; Primer keeps the line drawings as they are,
 * Frost keeps them with their duotone bodies, and Console shows the pixel drawings (no theme
 * shows the Octicons today; the set still ships). A host's transform (a chevron's turn, an
 * activity mark's motion) moves all three together.
 *
 * `ui-widget` (2026-10-04) is the surface of the A2UI widgets a reply may carry — a weather card, a
 * clock, a countdown, a dashboard of readings, a chart, a machine's resources (2026-10-19): one
 * rounded box with a head (the name, and when the data was read), a body and an optional foot (the
 * source). Inside it the host marks what a recipe may restyle: every big numeral (`data-figure`),
 * every tile (`data-tile`), every weather illustration's svg (`data-art`). Frost sets it as a soft
 * filled tile with white tiles inside and its numerals at the regular weight, the way it sets a
 * title large; Console as a hairline box with a ruled head, hairline tiles, numerals in the mono
 * face (a reading is data) and the illustration's lines square-capped on crisp edges; Primer keeps
 * the host's card. The illustration's loops run on `--ui-live-timing`, so they step in Console and
 * glide elsewhere.
 *
 * `ui-floe` (2026-12-22) is the plate a Floe block sits on. Unlike `ui-widget`, whose fill may sink
 * into the page, it is always an object: every theme gives it an edge all the way round that
 * stands out from the page in light and dark. Primer keeps the host's card; Frost adds a firmer
 * hairline over its white plate; Console squares it, rules its head and sets its numerals in the
 * mono face; Doodle draws its line with the pen.
 *
 * `ui-edge` (2026-11-04) is a box's own edge where a person puts their hand: a button with a fill
 * or a line (a ghost or a link button has no box and never takes it), the text fields and select
 * triggers on the shared control look (`controlBase`), a checkbox's box and a radio's disc in
 * their native form and as the drawing a pressable option holds (`CheckboxBox`, `RadioDisc`, so a
 * pack that draws one draws every form of it), a switch's track, the start page's Agent and
 * Workspace pickers, and the person's own message bubble (a steer, the person's words sent while
 * a turn runs, is the same bubble). The host writes the class and nothing else; a field that failed validation
 * already says so in `aria-invalid`. A tag or a count is not a host: a pill on a row is the row's
 * chrome. The base, Primer and Console leave it alone; Doodle draws each such edge as a pen line.
 * A `Button` also names its variant (`data-variant`, 2026-11-17), which tells a filled button from
 * a neutral and a destructive one for a pack that draws Material 3's filled, tonal and outlined
 * buttons apart; no other built-in pack reads it.
 *
 * The five section hooks (2026-11-05) — `ui-start`, `ui-library`, `ui-ledger`, `ui-empty` and
 * `ui-run` — let a pack dress a whole section where tokens and the hooks above reach only its
 * parts: the start page, the model library, a ledger of figures, an empty state and the run
 * indicator. They are theme-neutral anatomy: the host writes the class and names its parts in
 * `data-slot`s, as `ui-shell` does for the window, and keeps every string, link, handler and
 * accessible name; a pack arranges and fills what is there, decorates only an empty state's art
 * slot and the start page's brand block, and never adds content, marks or boxes. A slot is
 * written wherever its part is drawn, which is not always in the host's own module: the start
 * page's composer card writes its own `data-slot`. No built-in pack writes a section recipe but Doodle's empty-state art. The run
 * indicator is drawn only while a turn runs — a compaction is the stream's banner, and a settled
 * conversation shows nothing — so `running` is the one state it writes.
 *
 * A small drawing that carries no data is drawn in every style at once, and the pack's CSS shows
 * its own, as `ui-glyph` draws an icon: the spinner is an arc on a track (`data-set="arc"`) and a
 * pencil spiral (`data-set="scribble"`), which theme.css hides until a pack shows it; an empty
 * state's art is a line drawing (`data-set="line"`) beside a doodle (`data-set="doodle"`), and
 * theme.css hides the whole art slot, so no pack shows art until it says so. A filled chart mark
 * takes its fill from `--_paint`, its own colour as the primitive resolved it, in theme.css's base
 * rules, so a recipe or a utility that fills the mark otherwise still has the mark's colour to
 * outline it in.
 *
 * `ui-avatar` (2026-11-04) is an Agent's default avatar, a small kawaii penguin, drawn once per
 * theme's language like a glyph: the foundation shows the `flat` drawing and hides the rest, the
 * base (Frost, and Doodle on it) swaps in `soft` and Console `pixel`, and Primer — and any pack
 * with no drawing of its own — keeps `flat`. Every drawing paints the Agent's palette slot and
 * wears the Agent's accessory, both from its id, on the same face, so only the drawing changes
 * with the theme. An Agent with a picture of its own (2026-11-07) is that picture, an `<img>` host
 * with no drawings, in the flat tile's rounded square: a pack that treats the avatar's box treats
 * both alike.
 *
 * `ui-showcase` (2026-11-17) is the plugin market's showcase family, the same modules in the Web
 * App and on the public sites: a cover, a cover card, the selected carousel and a product page's
 * hero. Its look is a component sheet (showcase.css) that names no token; the two host sheets
 * serve it in a layer — theme.css in `ui-base`, site.css in `components` — so a pack's recipe in
 * `ui-theme` overrides it as it overrides the foundation. The host writes the class and names its
 * parts in `data-part`, and nothing else: the foundation draws nothing for the hook, and no
 * built-in pack writes a recipe yet. A pack that draws its own boxes (Doodle's pen line) may draw
 * a card's, the carousel's, the hero's and a cover's edge; it never changes what a cover shows,
 * and never adds words or marks.
 *
 * `ui-segmented` and `ui-action` (2026-11-17) name two controls a pack could not reach: they are
 * hooks of their own, and not two more hosts of `ui-edge`, so a pack written before them — a copy
 * of Doodle's first edition among them — draws both exactly as it did. `ui-segmented` is the
 * segmented control: the host writes the class on the control and nothing else, since each option
 * already says whether it is on (`aria-pressed`); a pack may draw the track and the chosen option
 * its own way, and keeps every option one size, on or off, so a choice moves no label. `ui-action`
 * is the primary action that heads a navigation list — New chat, on the pinned sidebar (`NavRow`)
 * and on the folded rail (`RailItem`): a row like its neighbours in the base, Primer and Console,
 * and the one hero button where a pack says so. Doodle draws Material 3's connected button group
 * and its extended FAB.
 *
 * `ui-waiting` (2026-11-19) is the one waiting state, where a page, a tab, a settings page or a
 * list stands while its data is on the way. The host holds its shape from the first frame and
 * shows nothing for the first moments of a wait (`pending`), so a quick load never flashes a
 * placeholder; then it is `shown`. The foundation hides it while pending, brings it in on the
 * theme's entrance and lets its blocks breathe on the live timing, which is the wait Primer and
 * Frost show. A pack may draw the blocks and that entrance its own way — a mask, a pseudo-element
 * and motion on the blocks are its to use — and keeps each block's box, so nothing moves when the
 * content lands, and its drawing at rest is the finished one, which is what reduced motion shows.
 * Console types each line out behind a block cursor, in steps; Doodle scribbles each as a pencil
 * wave that draws itself (2026-11-20).
 */
export const HOOKS = [
  "ui-glass",
  "ui-eyebrow",
  "ui-display",
  "ui-live",
  "ui-frame",
  "ui-underline-nav",
  "ui-shell",
  "ui-icon-decor",
  "ui-tree",
  "ui-field",
  "ui-activity",
  "ui-notice",
  "ui-chart",
  "ui-scrim",
  "ui-stream",
  "ui-glyph",
  "ui-widget",
  "ui-floe",
  "ui-edge",
  "ui-start",
  "ui-library",
  "ui-ledger",
  "ui-empty",
  "ui-run",
  "ui-avatar",
  "ui-showcase",
  "ui-segmented",
  "ui-action",
  "ui-waiting",
] as const;

export type HookName = (typeof HOOKS)[number];
