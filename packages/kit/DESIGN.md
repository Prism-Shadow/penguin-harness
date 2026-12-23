# Penguin Kit design language

This is the design language of PenguinHarness. Reviewers check screenshots against it (docs/ui-rewrite/review-loop.md). Tokens live in `src/styles/tokens.css`; the component look lives in `src/styles/style-penguin.css`.

## Brief

PenguinHarness is where developers run, watch and steer AI agents: sessions that stream for minutes, tool calls that wait for approval, machines, models and budgets. People keep it open all day beside their editor, in Chinese and in English.

The interface has one job: **let a person see at a glance what their agents are doing and step in quickly when needed.** Everything else is quiet.

**shadcn/ui craft, our brand** (docs/ui-rewrite/README.md). The visual quality bar is ui.shadcn.com, measured side by side: its neutral palette, type scale, radius, hairlines and restraint with color. Depth and layering follow Microsoft Fluent 2 instead (see Elevation): reviews measure shadows and planes against Fluent, not shadcn/ui. What stays ours is the brand: the PenguinHarness logo and, at most, one sparing brand accent per view.

## Principles

1. **Calm by default, loud only when it needs the person.** Running work is quiet. A pending approval, a failure or a finished task is where color goes, and then only on an icon, a dot or a word.
2. **Dense, not cramped.** Desktop-first density (32px controls at the stock spacing unit, 13–14px UI text), with whitespace used to group, never to fill.
3. **Hierarchy through structure, not decoration.** Radius, elevation and weight follow how deep a surface sits. No gradients, no glow, no ornamental borders, no colored rules.
4. **The brand is the logo.** The brand color appears in the PenguinHarness logo. It may appear on one primary call to action per view (the home hero's, for example), and even that is optional. It never appears as a bar, stripe, underline, marker or outline.
5. **Bilingual by construction.** Every layout holds Chinese and English. CJK text is never squeezed by tracking, never set in all caps, and never truncated without a tooltip.
6. **Agents write this UI.** Prefer the obvious composition over the clever one. If a shadcn/ui-trained agent would build it differently, the agent's way wins unless it breaks a rule here.

## Color

Every neutral is achromatic (chroma 0). The planes (chrome, sheet, recessed, raised) follow Fluent 2's layering (see Elevation); the rest of the neutral scale is shadcn/ui's. Color is reserved for status, brand marks and the accents of PenguinHarness's sidebar destinations.

| Role | Light | Dark | Use |
|---|---|---|---|
| `chrome` | `oklch(0.935 0 0)` (grey91) | `oklch(0.145 0 0)` (grey4) | The window chrome: title bar and sidebar, one plane (Fluent's base layer). The darkest plane in both modes |
| `background` | white `oklch(1 0 0)` | `oklch(0.239 0 0)` (grey12) | The sheet: the main pane and the page canvas (Fluent's content layer) |
| `surface` (`code` aliases it) | `oklch(0.97 0 0)` | `oklch(0.191 0 0)` (grey8) | The recessed plane inside the sheet: code wells, a dark field's well |
| `card` / `popover` | white | `oklch(0.281 0 0)` (grey16) | Cards and every floating surface. In light a card is told from the sheet by its ring and shadow, not by a tint; in dark it is also a step lighter. In dark a flyout (menu, list, popover) sits one step up: `--flyout`, `popover` + 5% toward the foreground |
| `foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` | Text |
| `primary` | `oklch(0.205 0 0)` | `oklch(0.922 0 0)` | Primary actions. Flat: no inner highlight, no shadow. One per view |
| `secondary` / `muted` | `oklch(0.97 0 0)` | `oklch(0.335 0 0)` | Opaque quiet fills: secondary buttons, the track of a progress bar or slider, a skeleton. In dark ΔL ≥ 0.04 above the card and the dialog, so they read on every plane |
| `accent` | black at 4% | white at 6% | The hover and selected wash: a ghost button, a row, a menu item, the highlighted item of a list (a sidebar row lights up instead, `sidebar-accent`). Translucent, so it reads on every plane (Fluent's subtle hover) |
| `accent-pressed` | black at 8% | black at 12% | The pressed wash, for the moment a press lasts. Darker than rest in both modes, as Fluent |
| `muted-foreground` | `oklch(0.54 0 0)` | `oklch(0.785 0 0)` | Secondary text. In light a hair darker than shadcn's 0.556 (4.34:1 on its own `muted`) so it stays above 4.5:1 on `muted`, `accent` and a checked choice card as well as on white. In dark lighter than shadcn's 0.708 so it holds the dark floor of 6:1 on `muted` (and `foreground` 11:1), the floors the theme packs keep |
| `highlight` | = `accent` | = `accent` | Kept as an alias of `accent` for existing code. New code uses `accent` |
| `border` | `oklch(0.922 0 0)` | white at 10% | The hairline: cards, separators, tables |
| `input` | `oklch(0.922 0 0)` | white at 15% | The edge of inputs, selects, textareas and outline buttons: a hairline as light as `border`, with no shadow. A field is identified by its edge, placeholder and label; focus (the ring) and invalid (destructive) carry the contrast |
| `input-fill` | = `input` | = `input` | Fills derived from the field edge: a disabled field (`/50`), a dark-mode field well (`/30`), the active tab or segment in dark (`/30` with the `input` edge), the command palette's search well (`/30`); a search overlay's field (`CommandDialog variant="search"`) is a plain row over a hairline instead |
| `control-edge` | black at 43% | white at 35% | The unchecked edge of a checkbox, a radio and a switch, and the edge of a slider thumb: these controls have nothing else to identify them, so this edge keeps 3:1 against the canvas, the card and `muted` (WCAG 1.4.11; 43% and 35% are the lightest that do, at 3.10:1 on light `muted` and 3.14:1 on the dark canvas). An edge only, never a fill: the unchecked switch track is `input`, inside this edge (in dark a switch draws its own, below). Nowhere else |
| `edge` / `edge-soft` | black at 10% / 6% | white at 10% / 7% | The 1px ring every elevated surface keeps: `edge` on cards and overlays, `edge-soft` on the main pane sheet and the composer |
| `sidebar` | = `chrome` | = `chrome` | Sidebar fill: one plane with the title bar, untinted. `sidebar-accent` is the light of its current row: white at 90%, at 14% in dark. `sidebar-muted-foreground` is the secondary text on it |
| `ring` / `info` | glacier, hue 248 | lighter | Focus and information. The focus ring is the one cool color always on screen, because it has to be found |
| `success` / `warning` / `destructive` | hues 162 / 52 / 25 | lighter | Status only, never decoration |
| `brand` / `brand-ink` | emperor gold `oklch(0.815 0.155 82)` / `oklch(0.56 0.12 70)` | gold | The logo, and at most one primary call to action per view. Never a rule, stripe, marker, outline or chart series |
| `chart-1`…`chart-5` | one glacier ramp, hue 248: L 0.55, 0.8, 0.68, 0.45, 0.9 (C 0.15…0.04) | L 0.75, 0.5, 0.62, 0.86, 0.4 | How much: one measure, or two series of it, in one cool hue as ui.shadcn.com draws its charts in one blue. Never a legend of kinds, which takes `kind-1`…`kind-7`. The steps alternate strong and pale: `chart-1` and `chart-2` are at least 0.25 apart in L and 2.5:1 against each other, so two stacked series never read as one; `chart-1` is the strong step (at least 4.5:1 on the canvas) so a single series also reads as a line. Never the brand gold, success, warning or destructive. `chart-1` shares `info`’s hue |
| `kind-1`…`kind-7` | seven hues in a fixed order: blue 261, orange 41, teal 189, violet 303, olive 101, pink 340, green 141 | the same names, their own steps | Which kind: the parts of a whole and the entities a legend names. Each reaches 3:1 on the canvas, the card and the overlay of every built-in theme pack. Any two of the first six can stand side by side, for color-blind readers too; the seventh only after the sixth. A kind keeps its color when others are missing or change size. The rest, and what is free, is grey. More than seven kinds: fold the tail into the rest, never start again at `kind-1` |
| `code` / `code-foreground` / `code-highlight` / `code-number` | = `surface` / foreground / `oklch(0.94 0 0)` / muted | = `surface` / foreground / `oklch(0.269 0 0)` / muted | A code block's well, its text, a highlighted line, line numbers |
| Syntax `code-keyword` `code-string` `code-comment` `code-tag` `code-constant` `code-inserted` `code-deleted` `code-warning` | ink, glacier 248, muted, teal 200, violet 292, green 162, destructive, orange 60 | the same roles, lighter (`code-string` is `info`, `code-inserted` `success`) | Syntax colors. Each is at least 4.5:1 on `code` and on `code-highlight`; red appears only on a diff's deleted lines |
| `overlay` | black at 30% | black at 30% | Modal scrim: Fluent's Smoke, a dim with no blur |
| `shadow-ambient` / `shadow-key` | black at 12% / 14% | black at 24% / 28% | The two colours of the shadow ramp (see Elevation); `-soft` is each at half |
| `lightbox-scrim` / `lightbox-ink` | black at 96% / `oklch(0.87 0 0)` | the same | The image lightbox's scrim and caption. The one scrim that hides the page: a full-screen picture is read alone, so no word behind it stays legible. Achromatic, like every neutral |

Rules:

- Syntax colors reach code through `penguinCodeTheme`, a Shiki `ThemeRegistration` whose colors are these variables, so one theme serves light and dark and follows a theme that redefines the tokens. CodeBlock (through `highlightCode` / `useHighlightedCode`) uses it; pass it to your own Shiki highlighter (`themes: [penguinCodeTheme]`) to highlight code elsewhere in the same colors. To recolor code, override the `--code-*` variables, not the theme.
- Neutrals are achromatic (chroma 0 to 0.005). A blue or navy cast on a neutral is a bug.
- Primary actions are `primary`. There is one primary action per view. That one action may take the brand color instead, if the view wants a brand accent at all. A specimen on a docs page (a demo stage, a do/don’t frame) is its own view: the rule holds inside each specimen, not across the page.
- Status color appears only where it carries meaning: an icon, a dot or a word. Never a stripe, a colored outline round a card, an underline or a large tinted panel (an alert keeps the card surface too).
- CodeBlock is AI Elements' well: the `code` fill, no border, a 1px ring of `foreground` at 5%, 16px padding. The other code wells (Diff, LogView, CodeEditor, HtmlPreview) have the hairline `border`. A destructive or waiting block keeps that neutral edge; only its icon takes the status hue.
- A component or design preview stays on the canvas (`background`) with the hairline, as on ui.shadcn.com. A pattern hero and a do/don’t frame are the page’s own inset: in dark the recessed `surface`, in light muted at 40% (a light muted fill equals `surface`, so it would vanish), with the hairline, so the specimen’s cards step up from it. `surface` (`code` aliases it) is the recessed plane: code wells and other recessed areas inside a component.
- A status alert keeps the card surface and ink text; only its icon takes the status hue. A banner (AlertBanner) is the same rule across a row: the muted surface for every variant, ink text, the hue on its icon only. The default alert's icon is ink, not a status color. A status badge is a 12% tint with its text mixed 30% toward ink, which keeps it above 4.5:1 in both modes.
- **Mix status colors toward ink in oklab, never oklch.** `color-mix(in oklch, …)` interpolates hue the short way round the wheel, and ink's hue (or a neutral's undefined hue) is far from the status hue, so the mix swings: warning toward ink in oklch came out pink (hue 5.8) and destructive magenta. In oklab the mix stays on the line between the two colors. The same holds for any `color-mix` in the kit.
- Status text straight on its own 10% tint (`text-success` on `bg-success/10`) is below 4.5:1 in light for success, info, brand-ink and warning; mix the text toward ink as the badge does. For warning that mix is `warning-ink`, which a theme pack builds from its own text tone: its `warning` is a bright fill. A destructive control's hover deepens the fill, so its text steps 20% toward ink.
- Warning (orange, hue 52) and brand gold (hue 82) must not appear side by side at the same size.

## Typography

| Role | Face | Size / line | Weight |
|---|---|---|---|
| Display | Geist, tracking −0.025em (−0.05em from 48px) | 36–48 / 1.1 | 600 |
| Title | Geist, tracking −0.025em | 20–30 / 1.25 | 600 |
| Component heading: card | Geist | 16 / 1.375 | 500 |
| Component heading: dialog | Geist | 16 / 1 | 500 |
| Component heading: alert dialog, sheet | Geist | 16 / 1.5 | 500 |
| Component heading: empty state | Geist, `tracking-tight` | 14 / 1.43 | 500 |
| Body | Geist | 15–16 / 1.65 | 400 |
| UI | Geist | 14 / 1.45 | 400 / 500 |
| Dense UI (lists, menus, tables) | Geist | 13 / 1.4 (see the note under the table) | 400 / 500 |
| Caption | Geist | 12 / 1.35 | 400 |
| Code | Geist Mono | 12.5–13 / 1.6 | 400 |

- The Dense UI row is the target, not yet what ships: menu items, select and combobox options and table cells render at 14 / 20 today (a `sm` control is already 13px). Whether dense rows move to 13px or the table moves to 14px is an open decision (review d1, D9, with the owner); until it is ruled, a dense row at 14 / 20 is not a defect.
- A command, path or rule inside UI text (a tool title, a hint, a status line) is set in the code face: Run `npm test`, not Run npm test. In a tool row that is the target only (the path, command or query); the tool's name is a word and stays in the UI face.
- The faces are Geist and Geist Mono, the pair ui.shadcn.com uses, so the kit reads like the shadcn/ui it stands in for. A page heading is told apart by weight, size and tracking, as there: semibold, and from 20px up `tracking-tight` (`tracking-tighter` on a 48px display line). Component headings (card, dialog, sheet, empty state, alert) are medium (500), not semibold, as in shadcn/ui. Body text is never tracked.
- Chinese falls back to the platform UI face (PingFang SC, HarmonyOS Sans, MiSans, Microsoft YaHei UI). Type one half-width space between Chinese and Latin letters or digits (see the glossary); `text-autospace` only covers text that arrives at runtime without it. On a Chinese page the ellipsis, em dash and curly quotes also come from that face (a `unicode-range` alias that leads the stack under `:lang(zh)`): Geist would draw "……" as six small Latin dots. Under `:lang(zh)` the `--tracking-tight`/`--tracking-tighter` values are 0, so a tracked heading class never squeezes Chinese; an element marked `lang="en"` inside a Chinese page gets the Latin stack and the Latin tracking back.
- The font is set in one place: `--font-sans-latin` holds the Latin stack (with the CJK faces behind it), `--font-sans` is that stack on an English page and `"PK CJK Punctuation", var(--font-sans-latin)` on a Chinese one, and `--font-mono` is the code face. An app changes its face by overriding `--font-sans-latin`, which carries to both languages; overriding `--font-sans` alone does not reach Chinese pages (`:root:lang(zh)` outranks `:root`).
- Geist's tabular figures keep its plain zero (no code look), but the 1 grows a flag and a foot and every figure takes the same width, so a static number spaces out loosely ("1,110"). Use `tabular-nums` where digits change in place or line up: a table's number column, a ticking timer or counter, a value that updates while it is read (a slider readout, a live percentage). A static count, page number or price keeps proportional figures.
- Token counts are written with K and M in both languages (`formatTokenCount`): 850, 1.8K, 61K, 1M, never 万. One decimal below ten of a unit, none from ten up.
- The hierarchy of a page never rests on weight alone: a theme pack may ship no 600 face (the default pack's MiSans stops at 500 and turns synthetic bold off), and then a semibold heading renders at 500. A section title is 16px (SectionTitle, a settings group), one step above a 14px field label; a table's header cells are 13px in `muted-foreground` over 14px body cells in ink. A pack that has a 600 face still draws headings semibold.
- EntityCardTitle is 14 / 500 and FloatingPanelTitle 16 / 500. A Mermaid diagram's labels are 14px and are never drawn under 13px; a wider diagram scrolls.
- Chinese display lines (a hero or page title of 30px and up) break at phrase boundaries, never inside a word ("看/得见"): `text-wrap: balance` knows nothing of Chinese words. Mark the boundaries with `<wbr>` and set `break-keep wrap-break-word` on the heading, so it breaks only there and still splits a phrase too long for a line.
- No all-caps labels, no tracked-out eyebrows, no monospace for anything that is not code, a path or an ID.

## Shape

`--radius` is `0.625rem` (10px), with shadcn/ui's scale: `radius-sm` 6, `radius-md` 8, `radius-lg` 10, `radius-xl` 14, `radius-2xl` 18, `radius-4xl` 26.

| Surface | Radius |
|---|---|
| Control: button, input, textarea, select trigger, input group, toggle, item, alert | `radius-lg` (10px) |
| Small control (button `sm`/`xs`, icon `sm`/`xs`), menu item, tabs trigger, tooltip | `radius-md` (8px) |
| Kbd, inline code, command palette item (as shadcn/ui's) | `radius-sm` (6px) |
| Popover, menu, select list, combobox list | `radius-lg` (10px) |
| Card, dialog, alert dialog | `radius-xl` (14px) |
| Destination card (DestinationGrid) | `radius-3xl` (22px) |
| Toast | `radius-2xl` (18px, as shadcn/ui's) |
| Sheet (a panel docked to an edge) | none: flush with its edge and square, a hairline on the side that meets the page |
| Drawer swiped in from the side, which floats 8px in from the edge | 24px (`--radius` × 2.4, as shadcn/ui's) |
| Drawer from the bottom or the top | `radius-xl` on the two corners that face the page |
| Docs demo stage (a hero, a preview) | `radius-2xl` |
| Do/don’t frame on a docs page | `radius-xl` |
| Code well (CodeBlock; the docs site's code) | `radius-2xl` (18px); `radius-xl` nested in a tool or an approval |
| Badge, a person's avatar, switch, slider thumb | full (pill) |
| Agent avatar, app icon (`AppIcon`), provider logo tile | a rounded square, never a disc where it stands for the thing: the shape tells an Agent or an app from a person. An app icon's corner is a fixed 22% in every pack, an identity like an avatar; the one disc is `AppIcon shape="disc"`, the small round mark beside a row's name where main draws one (the sidebar's app rows) |
| Chips and actions inside a conversation: suggestion, approval, replay, a question's Skip and Continue; the composer toolbar's controls | full (pill), 14px/500, padded 0 12px |
| A conversation's composer (`PromptInput variant="raised"`) | half its one line's height (5.5 units), capped at `radius` × 2.3: the line is a stadium, the card that grows out of it keeps the same corners, concentric with the 32px toolbar controls 1.5 units in. A square pack squares both |
| The row under a conversation's composer (`PromptInputDetails`) | no capsules: plain 13px/400 text with a quiet mark each, 28px tall, no edge and no fill until pressed or pointed at. As it narrows, words leave one at a time and their marks stay; a name is never cut to fewer than about eight letters |

A group of joined controls (ButtonGroup, a spacing-0 ToggleGroup) takes one radius at both ends, the radius of its controls.

## Elevation

Depth follows Microsoft Fluent 2. Two ideas, kept apart:

- **Layering** is which plane a region belongs to, told by fill and a 1px edge. There are two layers: the **base layer** (`chrome`: the title bar and the sidebar, one plane, no rule between them) and the **content layer** (`background`: the main pane, a sheet on the chrome). Recessed areas (`surface`: code wells) sit inside the content layer.
- **Elevation** is how far a surface floats above its plane, told by shadow size. Only things that float are elevated: cards that act, flyouts, tooltips, toasts, sheets and dialogs.

The shadow ramp is Fluent's, named by the key shadow's blur. Each step is a sharp key shadow (y offset half the blur) over a soft ambient halo on all four sides; only the two colours (`shadow-ambient`, `shadow-key`) change by mode, and dark doubles them. No tinted shadows, no inner highlight.

| Token | Value (light; dark doubles the alphas) |
|---|---|
| `shadow-2` | `0 0 2px` ambient 12%, `0 1px 2px` key 14% |
| `shadow-4` | `0 0 2px`, `0 2px 4px` |
| `shadow-8` | `0 0 2px`, `0 4px 8px` |
| `shadow-16` | `0 0 2px`, `0 8px 16px` |
| `shadow-28` | `0 0 8px`, `0 14px 28px` |
| `shadow-64` | `0 0 8px`, `0 32px 64px` |
| `shadow-sheet` | `shadow-2` on the Lighter colours (6% / 7%; 12% / 14% in dark): the main pane's faint edge. The one named exception |

Tailwind's names remain as aliases onto the ramp (`shadow-xs` → 2, `shadow-sm` → 4, `shadow-md` → 16, `shadow-lg` → 28, `shadow-xl` → 64) so older code lands on Fluent levels; new code names the step.

| Surface | Fill | Shadow | Edge |
|---|---|---|---|
| Window chrome, sidebar items | `chrome`; the current item `sidebar-accent`, hover 30% of it, pressed 65% | the current item: a 1px `edge-soft` | none |
| Main pane sheet | `background` | `shadow-sheet` | `ring-1 ring-edge-soft` |
| Canvas, inline content, fields, outline buttons | — | none (no shadow on any control) | the field's own edge |
| Flat card (stats, Changes, settings groups) | `card` | none | `ring-1 ring-foreground/10` |
| InsetGroup card (a settings page) | `card` | none | `ring-1 ring-foreground/10` |
| Destination card (a grid of places to open: the App Center) | `muted`, 3% towards the ink; 7% on hover, 12% pressed | none | none |
| Interactive or prominent card (Agent cards, quick starts, the pick-up row; an EntityCard with a stretched title, an `interactive` Item) | `card` | `shadow-4`, `shadow-8` on hover, back to 4 when pressed | the ring |
| A conversation's composer (`PromptInput variant="raised"`), in every layout | `card` | `shadow-4` | the ring |
| Segmented thumb, tabs' active pill, switch thumb | `background` / `card` | `shadow-2` | none |
| Tooltip, toast | `popover` | `shadow-8` | ring + `border border-transparent` |
| Popover, menu, select and combobox list, hover card, chart tooltip, a dragged item | `popover`; in dark `--flyout`, one step above the card and the dialog | `shadow-16` | ring + transparent border |
| Sheet or drawer | `popover` | `shadow-28` in light, `shadow-64` in dark, turned toward the page when docked | ring on the open edge |
| Dialog, alert dialog, command palette | `popover` | `shadow-64` | ring + transparent border |

In dark mode each plane up is lighter (chrome 0.145, recessed 0.191, sheet 0.239, cards and overlays 0.281), so black shadows still show; shadows keep their geometry at double opacity (24% / 28%), and every elevated surface keeps its 1px ring (`edge`, white at 10%). Adjacent dark planes differ by ΔL 0.04 or more, and so does a muted fill from the plane it sits on. The one exception is a flyout over a card or a dialog: ΔL about 0.035, with its `shadow-16` and ring to tell it apart.

A floating surface carries `border border-transparent` as well as its ring (Fluent's transparent stroke): invisible normally, it becomes the edge in forced-colours mode, where box shadows (and so rings) are not painted.

Only interactive cards change elevation on hover, and the change is a cross-fade of a second shadow on a pseudo-element (`effects.fast`), never a `box-shadow` transition; instant under reduced motion. Lists, rows and menu items change fill, not elevation. Materials are Solid only: no Mica, no Acrylic, no frosted menus.

A Changes card is a flat card: the ring alone, no border. An outline Stat is the same card (the ring, 16px padding). A chart tooltip is a level-16 surface (popover fill, 1px ring, `shadow-16`), with its figures in the UI face, tabular.

A code well's ring is `foreground` at 5%; on a card in dark it steps to 10%. A diff's added lines take a 12% `code-inserted` band and a `code-inserted` +, mirroring the removed lines. In a destructive CodeBlock only the title takes the hue; the header's actions stay muted.

An action drawn over a picture (the remove button on an image attachment) carries its own surface: a round chip of `background` at 80% with a 1px edge, solid on hover and focus.

A submenu sits one level above its menu, so in dark its surface steps 5% further toward white than its menu, which is itself one step above the card.

Modal scrims (dialog, alert dialog, sheet, drawer) use the `overlay` token: Fluent's Smoke, black at 30% in both modes, with no blur (a dim, not a frost; blur is Acrylic's job). A scaled-down picture of a modal on a docs or pattern page darkens its scrim to black at 40% in light and 65% in dark (a sheet’s picture, whose point is the page beside it, keeps the token in light and darkens to 45% in dark), or the veil vanishes at that size; a live demo keeps the token. Such a picture keeps every other token role (a code well has the `code` fill and its ring, a sheet is docked to its edge, a control keeps its radius role) and only scales sizes, radii and type in proportion. Menus and popovers are opaque. The image lightbox is the exception: its scrim (`lightbox-scrim`) hides the page. A search or command overlay (`CommandDialog variant="search"`, an app's search palette) has the same dim. No scrim blurs the page behind it.

A dialog opened from a dialog (or from a sheet) draws no second scrim. The parent steps back instead, as an empty card: its surface dims to the tone of the scrimmed page and its contents fade out, both with the child's entrance, so nothing legible of a wider parent shows around the child and only the child reads as active. The contents come back when the child closes. The same holds for a dialog opened over another one from elsewhere in the tree (an unsaved-changes prompt mounted at the app root): the earlier dialog, alert or sheet steps back the same way, and the later one draws no scrim of its own. The command palette keeps its own layering. A flow that needs more than one dialog over a dialog moves into the pane.

## Density and spacing

- Spacing scale is Tailwind's 4px grid. Card padding is 16px (12px for `size="sm"`); a dialog's padding is 16px; the gap between related controls is 8px.
- Control heights are 24 (`xs`), 28 (`sm`), 32 (default) and 36 (`lg`): 6, 7, 8 and 9 spacing units, so they follow the unit a theme pack sets (see Theme packs).
- Pane headers share one height, `--pane-header-height` (3rem at the stock unit): the chat header, the dock header where it sits beside a page header, the sidebar header and a dock's sub-bar. A sub-bar with no pane header beside it to meet (in a bottom dock, or under a header that already met its neighbour) may be compact, `size="sm"`: 9 units, the bottom dock header's strip. They share one fill too (the canvas, with the hairline below), so the rule under them runs straight across the seam between panes. A header holds that height whatever it contains; its height never comes from its padding.
- An app window has one row across its top, never two. While the sidebar is open, the window's controls, the sidebar button, back and forward are the sidebar's first row, and the page's title and actions stand at the same height in the main column's card. Folded, all of them are one line on the chrome, and the card begins below it. The page's content starts at the same height in both states.
- That row never wraps and nothing on it lies over anything else. A page's title keeps 10rem, or its own width when that is less; past that it ends in an ellipsis with its full text as a hint. The actions that do not fit go into the page's one “…” menu: the secondary ones first, then the others from the last to the first, a search field after them, the solid button last. The kit's PageHeader does this inside a PageBar, so no page folds its own.
- What both states of a sidebar show does not move when it folds, at rest or on the way: the window's buttons, the sidebar's icons, the page's actions. So the sidebar and its icon rail are one element with a fixed icon column, one row height and one order, and the card's edge slides over the labels. What only the open sidebar shows comes after what both show, or leaves its place empty.
- List rows are 32–40px. Menus use 28px items. Sidebar menu rows sit 4px apart. An Item is padded 10px by 12px, with a 10px gap.
- A settings page (the owner's reference, 2026-12-22): its large icon beside the page title (SettingsHero, no card), then sections in a centred column 768px wide at every text size, so choosing one moves nothing sideways. A section is an InsetGroup: its heading (InsetGroupLabel, 16px semibold), an optional one-line InsetGroupDescription under it, one card of rows. An inset row (an Item in `InsetGroupContent`) is at least 44px tall with 16px side padding and 12px between its parts: an icon in a soft square tile (`ItemMedia variant="icon"`: 32px, `muted` fill, `muted-foreground` line icon, centred on the row's text), the name with what the setting means directly under it (ItemDescription, 12px muted, never clamped, its lines balanced so it never ends on a scrap), and the control at the end (a plain select, a switch, a button to a sub-page). Every control ends on one line down the card: a plain select's arrows stand where the switches and buttons end, and its hover wash hangs over that line. In a narrow card the control goes under the text; switches and icon buttons stay beside it. The hairline between rows stops 16px short of both edges of the card. The InsetGroupFootnote under the card is only for a note on the card as a whole.
- Controls come in one `sm` size: 28px, radius `min(radius-md, 10px)`, 13px text (Button, SelectTrigger, NativeSelect, InputGroup with `size="sm"`, SearchInput, Segmented, Toggle). A toolbar or a form uses one size across a row. A `sm` SelectTrigger is weight 500 like the button beside it; forms use the default size.
- A vertical Separator with its own height centres on its row; without one it stretches to the row.
- A FieldLegend sits 12px above its first field. In a horizontal field a label alone centres on its control; a description or an error under it turns the row to top alignment. A checkbox, radio or switch, leading or trailing, always sits on the label's first line, however many lines the label wraps to (on a one-line label that is still centred). Inline form actions are secondary then primary at the trailing edge, as in dialogs.
- With an action, an alert's icon, first text line and action share one baseline. A page banner's action is `size="sm"`.
- A menu is at least 11rem wide and keeps 24px between a label and its shortcut. A combobox popup is as wide as its anchor, and a search field inside it is a borderless row over a hairline. A date-range popover is as wide as its calendar. An info popover opens above its “?”, so the value it explains stays visible.
- A calendar's cells are whole pixels. A selected day is one rounded square (`radius-md` on all four corners), with no today fill beneath it.
- `StatGroup columns={n}` shares the row in at most n columns, fewer when a column would go under `--stat-min`; the gap is `--stat-gap` (16px).
- Top-level pages sit in `PageFrame`: one width, one padding ladder (16px, 24px from 48rem), the scrollbar gutter reserved, on both sides in a window from 48rem, so the column stays centred. A page title sits in a control-height row; header actions share that row and, in a narrow frame, take one row under it from the leading edge, with the secondary actions in a more menu.
- A work row (a tool call, a trace line, a plan step, a sub-agent) is one full-width line with a fixed anatomy: icon, name, then the target or description (muted, takes the free width, truncates in the middle when it is a path), then a trailing meta column (duration, counts, +/−; right-aligned, `tabular-nums`) and the chevron at the row's right edge. Down a group, the durations and the chevrons each form one column, and the target always sits left of the time (`ToolTarget` / `ToolMeta`, `TraceTarget` / `TraceMeta`).
- Sibling rows of one work group share one type recipe: 14 / 20 in the UI face, weight 400, one colour. Only the group's head is medium (500). A failed row differs by its icon and its word, not by weight, and a row with no description leaves no empty slot.
- Inside a message scroller, the head of an open work group sticks to the top of the scroller while its body scrolls under it (below a title bar laid over the scroller: `--message-scroller-sticky-top`), on the canvas fill, with a hairline once content is under it (both the scroller's whole width, whatever the row's indent); an open row's header sticks directly beneath the group head. Both let go when their body ends.
- The button back to the latest message covers only its own circle: small, opaque, with a hairline and a small shadow, centred just above the scroller's foot. The text runs on beside and under it at full ink down to the foot; no fade, mask or empty strip is made for it, and no line moves when it comes or goes.
- A docs stage with a state switcher keeps the height of its tallest state and centres the state it shows in it, as shadcn/ui’s previews do. The switcher sits at the top of the stage, so a switch moves nothing on the page.

## Theme packs

The kit's own tokens are the stock theme. A host may load a theme pack over them: the Web App always runs one (`data-theme` on the root, `modern` by default; Settings offers the built-in packs and installed ones), bridged to the kit's tokens by `src/styles/theme-pack.css`. A screenshot of the app is therefore checked against this section first, and against the stock numbers elsewhere in this document only for what a pack may not change.

A pack may set:

- **The spacing unit** (`--spacing`). Stock is 0.25rem; `modern` is 0.28rem, so its controls are 35.84 / 31.36 / 26.88px tall where this document says 32 / 28 / 24, and every gap and padding grows by the same 12%. Fractional heights under a pack are expected.
- **The radius** (`--radius` and the scale derived from it). `modern` is 0.75rem: 12 / 9.6 / 16.8px where this document says 10 / 8 / 14. A square pack (0) is square on every rung.
- **The neutrals**: the planes, muted and accent fills, text and hairlines, and `primary`. A pack's neutrals may be tinted; the rule that neutrals are achromatic binds the stock theme. A pack keeps the plane order: its shell field (`chrome`) is darker than its main column (`background`) in both modes, by ΔL 0.04 or more in light where the muted ink allows and 0.05 or more in dark; its inset (`--ui-inset`, the kit's `surface`) is darker than the main column; its card is not darker than the main column and in dark sits 0.04 or more above it; its overlay is at least its card (`modern` dark: field `#0d0e10`, inset `#141517`, canvas `#1e1f21`, card and overlay `#28292b`). A pack with no shadows (geek) tells the planes apart by tone alone.
- **The faces** (`modern`: MiSans and JetBrains Mono for Geist and Geist Mono) and **the shadows**: the ramp's two colours (`--ui-shadow-ambient`, `--ui-shadow-key`; dark at least double light, untinted unless the pack's neutrals are tinted), and optionally whole steps through its four semantic shadows (`--ui-shadow-raised`, `-overlay`, `-drawer`, `-modal` replace `shadow-4`, `16`, `28`, `64`) for a pack with its own shadow character, such as doodle's offset drops.
- **Its own tone of each status** (destructive, success, warning, info), in the same hue family and with the same meaning. The bridge takes the pack's text-grade tone, because the kit draws status as text, an icon or an edge: it must reach 4.5:1 on the pack's canvas and card in both modes.
- **The timing of overlays and disclosures**: its presence timing (`--ui-dur-enter`/`--ui-ease-enter` arriving, `--ui-dur-exit`/`--ui-ease-exit` leaving) and its layout timing (`--ui-dur-layout`/`--ui-ease-layout`, a disclosure opening), bridged to the kit's `--motion-enter-*`, `--motion-exit-*` and `--motion-layout-*`, which the `motion-*` utilities read before their springs: Console steps, Doodle springs in over 320ms, Primer is short. A pack may not change what moves (scale, slide, fade), the indicator and list springs, or reduced motion, which still only fades on `effects.fast`. With no pack, every lane keeps its spring.

A pack may not change, and the bridge never maps:

- **The focus ring** (`ring`, `sidebar-ring`): glacier under every pack. A pack's accent is also its primary fill, so a ring in that colour disappears on a checked switch or a primary button.
- **The modal scrim** (`overlay`): black at 30%, no blur, a search overlay's included.
- **The chart ramp** (`chart-1`…`chart-5`): the one glacier hue. **The colors for kinds** (`kind-1`…`kind-7`): a pack’s own accents would flatten them.
- **What a status hue means**, or where status colour may appear.

Two rules follow for the kit itself:

- **Every recipe holds at any spacing unit.** A part sized in fixed pixels never sits beside a part sized from the spacing scale where the two must fit: a switch's thumb and track, a control and its inset, a sticky offset and the header it clears all derive from one unit. A fixed 1–2px border or inset is the one constant that may be added to a scaled length.
- **Pixel sizes quoted in this document are at the stock 0.25rem unit.** Under a pack, read them as multiples of the unit.

## Long content

Every part holds Chinese and English, unbreakable paths and emails, one-letter names and huge numbers without widening the page (the `/stress` pages check this). Where that departs from shadcn/ui's look, only classes change; part names, props and defaults stay shadcn's.

- **Text that may wrap breaks long words.** Titles and descriptions of Card, Dialog, AlertDialog, Sheet, Alert, Toast and Empty, and FieldDescription and FieldError, use `overflow-wrap: break-word` (`wrap-break-word`), which splits a word only when it cannot fit a line on its own. Not `anywhere`: that also lowers the element's min-content width to one character, so a title in a flex row or a grid `auto` track would collapse to a sliver instead of claiming its width.
- **Buttons wrap, they do not truncate.** A Button stops at its container's width and its label wraps there; sizes set a minimum height (24/28/32/36), so a one-line button is unchanged. Buttons stay `shrink-0`, so a button beside a `w-full` input is not squeezed. To make a button smaller, use `size`, not `h-*`.
- Wrapped button labels, the titles of Card, Dialog, AlertDialog and Sheet, and every description (Card, Dialog, Sheet, Drawer, Empty, Field, Item, Popover, Toast, FloatingPanel, a Questionnaire choice, the agent parts' descriptions) and the Reasoning prose use `text-pretty`, so no paragraph ends on a single character ("状/态。") or a lone short word.
- **Rows of buttons wrap.** CardFooter wraps (shadcn's does not); DialogFooter and AlertDialogFooter wrap on wide screens and stack on narrow ones (shadcn's `flex-col-reverse sm:flex-row`, plus `sm:flex-wrap`). The wrap is a plain `flex-wrap`: an action that no longer fits moves to the next line, still at the trailing edge. It is not reversed, because `flex-wrap-reverse` swaps the cross axis and a caller's `flex-col items-start` would then align to the right. Any other row of Buttons uses `flex-wrap` too: a Button is `shrink-0` and `max-w-full`, so a row that cannot wrap overflows its box. In EmptyContent, wrapped actions share one width.
- **Popup items wrap.** Dropdown, context-menu, menubar, select, combobox and command items wrap a label that does not fit the popup; shortcuts and check indicators keep their space. Items use `overflow-wrap: anywhere` (`wrap-anywhere`), not `break-word`: the label is an anonymous flex item, whose min-content under `break-word` stays a whole unbroken path (`a/b/c.tsx` has no break opportunity), so it would run past the popup. Inside a popup with a fixed maximum width the lower min-content does no harm, and text still breaks at spaces and hyphens first. A menu that fits is still sized to its widest item.
- **One-line labels end in an ellipsis and carry a title** (principle 5, api-spec 7.2): ItemTitle (ItemDescription after two lines), Badge, ComboboxChip, SidebarGroupLabel, SidebarMenuBadge, breadcrumb crumbs and the select trigger's value.
- **A badge does not shrink** (`shrink-0`, up to `max-w-full`, then an ellipsis), so in a row a `flex-1 truncate` label beside a long badge needs a floor: `min-w-16 flex-1 truncate`, or the label is squeezed to nothing. A percentage cap on the badge cannot do this: inside a shrink-to-fit parent (ItemActions, a button) it would truncate even short badges. An empty Badge still renders, as in shadcn/ui: the status dot `<Badge className="size-2 rounded-full p-0" />` has no text. Where a badge's text can be missing, render the Badge only when it has some. `test/badge.test.tsx` fails if the kit hides an empty badge again.
- **Corner actions get their own space.** AlertAction takes a column beside the alert title, at most half the alert, instead of shadcn's absolute corner; in an alert narrower than 28rem it moves to its own row under the description. CardAction takes at most half the card header; a dialog or sheet header leaves room for the close button.
- **Dialog content is a flex column.** DialogContent and AlertDialogContent are `flex flex-col` with `gap-4` where shadcn's are grids: the scroll hint's negative margin (`scroll-hint-b`) needs a flex container. Children still stretch to the width and the default layouts look the same; what does not carry over is a grid class on the content itself (`grid-cols-2`, `col-span-2` on a child), so a grid layout wraps the children in `<div className="grid grid-cols-2 gap-4">`.
- **Overlays scroll, not clip.** SheetContent, DialogContent and AlertDialogContent scroll when their content is taller than the viewport (dialogs stop 1rem from each edge), so the footer stays reachable. A dialog with more than about four fields, or with anything that can grow, puts its content in `DialogBody`, the one scroller between a fixed header and footer (shadcn/ui has no such part; its pattern is `-mx-4 max-h-[50vh] overflow-y-auto px-4`); with a body, the content no longer scrolls as a block. A dialog without one that still outgrows the viewport keeps its header, footer and close button on screen: they stick to the top and bottom on opaque surfaces while the rest scrolls between them. A sheet and a drawer have the same part (`SheetBody`, `DrawerBody`), and FloatingPanelBody fades the same way. A drawer's body sits 16px from its header and its footer, as a dialog's content does. A dialog whose height changes while it is open (tabs or a segmented control with panels of different height) is pinned by its top edge (`placement="top"`, 12% of the viewport down), so the tab strip never moves under the pointer. While the body overflows it is reachable by keyboard: `tabIndex={0}`, `role="region"` named by the dialog's title, the inset focus outline, and a 32px mask fade at the edge it can scroll toward (the region neither animates nor casts a shadow, so the mask is safe, and a line cut at the edge fades out instead of being sliced under a hard edge) (Safari never focuses a scroller on its own, and Base UI's focus trap skips it). Every scrolling popup (those three, menus and submenus, the command list, the combobox list) shows a hint at its bottom edge while more is below: the last 6 spacing units of the scrollport fade into the container's own surface colour (`scroll-hint-b`; `--scroll-hint-surface` names that colour where it is not `popover`). It is a fade and nothing else: no shadow band and no hairline, so where no content lies under it, it cannot be seen, and it never reads as a bar or a disabled footer. It runs the full width of the scroller, ends flush with its bottom edge and is clipped by its corners, whatever padding the scroller has: the hint covers the padding below and beside itself with the surface colour, so no row reappears under the fade. The hint is at full strength at rest however little is hidden, and fades over the last 3rem of scroll. The select list scrolls with arrows instead (Base UI's scroll buttons). A dialog or alert with a footer never paints that content-level hint (at the end of the scroll it would sit on the footer's buttons); while it really scrolls, the footer draws the same fade above its rule instead. The edge fades of a body or a well (`scroll-fade-y`, `-x`, `-t`, `-b`, `-s`, `-e`) ramp in over `--scroll-fade-reveal` of scroll, clamped to the scroll range: a box that overflows by a few pixels still shows its full end fade at rest, so a cut line always reads as cut. DialogBody counts as overflowing only when it hides more than its own 4px end padding: a body that scrolls by a hair (a field's trailing pixels) draws no fade and is no tab stop, so its last row reads at full ink.
- **A toast is a summary.** Its title stops at three lines and its description at four, ending in an ellipsis with the full text as a title (screen readers read all of it). Detail worth reading goes behind the toast's action, not into a scrolling toast. The icon, the text, the action and the close button sit on one row, as in shadcn/ui: the action stays inline at the trailing edge, lined up with the title's first line. Only on a phone-width toast (narrower than 20rem) does it move under the text. The clipped rest of a long title is in its `title` attribute and read by screen readers; a sighted keyboard or touch user reaches it through the action, which is why an error toast with detail should carry one ("Details").
- **Navigation stays on one row.** A horizontal TabsList scrolls sideways without a scrollbar, and fades at the edge it can scroll toward. The fade alone is easy to miss, and a mouse without a sideways wheel cannot scroll the list: where a page's tabs may not fit, `overflow="menu"` puts a button after the list that opens a menu of every tab, the open one checked. Breadcrumb stays on one row: each crumb keeps its full width while there is room, and the longest crumbs shorten first (shadcn's list wraps, which strands separators at line ends).
- **A label that fits has no tooltip.** The ellipsis title appears only while the text is actually cut, and a caller's own `title` always wins.
- **Counts are compact.** SidebarMenuBadge holds up to three characters; pass `99+` or `1.2k`. PaginationLink and AvatarGroupCount grow for long numbers.
- **Tables keep one-line cells** (shadcn) and scroll sideways inside their container. A free-text column opts into wrapping with `whitespace-normal` and a minimum width; an identifier column uses `max-w-* truncate` with a `title`. Row rules are drawn inside the cells (an inset 1px shadow), so a hover or selected fill never breaks the hairline; a control in a header cell (a sort button) is set in the header's own type. Header cells are vertically centred, in Table and in a Markdown table alike; a cell that wraps makes its row taller and its neighbours centre against it.
- An ItemGroup with ItemSeparators is a ruled list: no gap and no separator margin, the rows' padding spaces them.
- Wrapped ItemActions keep the trailing edge. A MetaLine in an EntityCard footer wraps; elsewhere it stays on one line.
- A capped code well (a tool's result, a trace row's output) is 12 whole lines and fades its last line and three quarters where more is below. What a person is asked to approve does not fade: its rows stand at full ink, and a line under them says how many more there are and opens the rest. The dock's tab strip scrolls the selected tab into view and fades at the edge it can scroll toward, as a TabsList does. SidebarContent has no scrollbar and fades at each edge it can scroll toward; a list with sticky heads keeps its top edge solid, so a stuck head is never dimmed.
- A short Chinese status, error or description line (a FieldError, a blocked or allowed outcome, a confirmation description) must not split a word at a line end (未询/问你). Give it `break-keep`, so it wraps only at spaces and punctuation, or reword it so the break falls at a comma.

## Focus and state

- Focus is a 2px glacier ring offset by 2px, visible only for keyboard focus (`:focus-visible`).
  Every focusable control uses the same recipe (`ring-2 ring-ring ring-offset-2 ring-offset-background`), except text fields.
- A text field (input, textarea, input group, combobox chips, tag input, number input, OTP slot, picker search, an EditableText while it is edited) matches `:focus-visible` on a mouse click and on autofocus too, so it takes a quieter recipe: its border turns glacier, a 1px glacier line hugs it, and a 3px glacier halo at 30% sits outside (`border-ring ring-3 ring-ring/30 ring-offset-1 ring-offset-ring`), with no white gap. The border and the line are the indicator: a 2px band that changes by at least 3:1 from the unfocused state (light 3.12:1 against the `input` edge, 3.93:1 against the canvas; dark 3.52:1 or more), as WCAG 2.2's focus appearance asks. The halo alone is 1.4:1 and only softens it. An invalid field swaps glacier for destructive in all three.
  Where an offset ring would be clipped or would run into a neighbour (a tab inside its TabsList, a link inside a NavigationMenu panel), the same 2px ring is drawn inset. A text link in a trail (BreadcrumbLink) has no offset either: it carries a 4px pad, cancelled by a negative margin, and the ring sits on the pad, clear of the neighbouring glyphs. A link inside running text (prose, a paragraph, a typography demo) takes no ring at all: an offset ring paints over the glyphs of the lines above and below, and a box ring breaks apart where the link wraps. Its focus is the underline turning glacier and 2px thick (`focus-visible:decoration-ring focus-visible:decoration-2`) over a 15% glacier tint (`focus-visible:bg-ring/15`, `rounded-xs`); the underline carries the 3:1 contrast, the tint makes it findable at a glance. Links that stand alone (a nav item, a button-like link, a card link) keep the ring. A scroll container that is a tab stop while it overflows (table, attachment row, scroll area) draws it as an inset 2px outline, which its content's fills cannot cover. Its edge fade (`scroll-fade-x`/`-y`) would fade that outline too, so while focused the fade mask leaves the outer 2px band opaque (`--scroll-fade-ring`) and the ring stays whole at the edge it can scroll toward.
- A dialog or sheet opens with focus on its first control outside the footer and outside its own navigation (a settings dialog's section list), passing over a scroll region made tabbable for the keyboard; else on its close button, else (an alert dialog whose controls are all in its footer) on the popup itself, which draws no ring; never on a footer action, where Enter right after opening would confirm. A dialog shown open on load (a block, a preview) passes `initialFocus` its own popup, so no ring appears before anyone has touched the page.
- A popover that holds a Calendar (a date picker) opens with focus on the calendar's selected day, else today, so the arrow keys move through the grid at once (APG date picker). Any other popover keeps Base UI's default, its first tabbable element. A caller's `initialFocus` wins in both cases.
- Invalid is a destructive border at rest, with no halo. In a Field, the control's edge and the FieldError text carry the status; the label and the typed value stay ink (shadcn/ui also turns the label red; we don't, because status color goes on a word, not on everything near it). The ring turns destructive only while the invalid control has focus.
- Hover lays the `accent` wash on a quiet item (black 4% in light, white 6% in dark) and pressed the `accent-pressed` wash (black 8%, black 12% in dark): in dark, hover goes lighter and pressed darker, as in Fluent. A wash, not a solid fill, so it reads on the chrome, the sheet and a popover alike. Hover never moves anything; only an interactive card also lifts (`shadow-4` to `shadow-8`), and the muted shapes inside it (icon tile, secondary tags) take the wash with it, so they keep their step above the card.
- What takes the click is at least 24px each way (WCAG 2.5.8), however small the mark is drawn. A mark smaller than that (an info popover's “?”, a one-line work row, a switch) reaches into the gap around it, out of the flow, and stops before a neighbour's own box.
- Controls (buttons, tabs, menu items, options, rows) keep the arrow cursor; only a link that navigates takes the hand. The hover fill is the signal, so `cursor-pointer` is not added to a control.
- A pressed Toggle or ToggleGroup item takes the `accent` fill with ink text; hovering an unpressed one takes the `muted` fill with `muted-foreground` text, so on and hovered differ by their text in both modes. A slider thumb is white in both modes (shadcn/ui) with a `control-edge` edge at rest; glacier appears on it only as the focus ring.
- A switch that is on is the stronger of the two at a glance, in both modes: a solid track with no edge, far from the plane it sits on, and the knob in the opposite tone. In light that is `primary` with the light knob; in dark it is `foreground` with a `background` knob, not `primary`, whose presets under some packs are mid-tones that no knob stands out on. Off is quiet: in light the `input` fill inside the `control-edge` edge; in dark no fill, an edge and a knob of `foreground` at 50%, which keeps 3:1 on the canvas, the card and a popover and stays well under half the contrast of on. The knob sits 2px inside the track on every side in both states; the track is sized from the knob (twice its width plus the inset, its height plus the inset), so the two stay in step at any spacing unit.
- Press scales the control to 0.98 over 100ms, for a pointer press only. Keyboard activation does not animate. A sidebar row takes its pressed wash in the next frame, without a fade: it opens a page, and the wash is the first answer.
- Selected navigation (docs rows, tree rows) takes the `accent` fill and medium weight (500). In a sidebar the ground is the dark one and the current row lights up on it, in light and in dark, with hover and pressed as weaker steps the same way. The light is `sidebar-accent`, white in some strength, so it is lighter than any ground, the window material and a picture included; the current row has a hairline edge and no shadow, and keeps the row's regular weight. Names and secondary text keep 4.5:1 on all four. With `SidebarMenu indicator` that fill slides between rows, standing on the current row's own button. A dense list (the app sidebar's nav and conversations) takes `SidebarMenuButton size="compact"`: the body size at 6.5 units, 0.5 apart, a 28px pitch at the stock unit (31px under the default `modern` pack). No leading bar, stripe, underline or marker of any color. A table of contents marks its current link with `foreground` text and medium weight, the others `muted-foreground`, with no rail. A header nav marks the current page with `foreground` text only. A tab bar marks its active item with `foreground` icon and label.
- A settings sidebar follows the same rule. Its rows are compact, about 30px a row with no gap (a 16px line icon and a 14px label), under small group headings in the sidebar's ink at 85%, which keep 4.5:1 in every pack and over the macOS material. A section heading (InsetGroupLabel) is an `h2`, under the page's `h1`. Below a 28rem card a row's control moves to its own line under the text, at the text's start; a lone switch stays beside it.
- The highlighted item of a menu, select, combobox or command list takes the `accent` fill, the same as a selected row.
- Disabled is 50% opacity with no pointer events. A Field whose own control (a checkbox, switch, radio, input or textarea directly in it) is disabled dims its label and its text with the control, once.
- Every popup (popover, menu, select, combobox) keeps 16px from the viewport's edges. On a phone (below `sm`) every popup opened from a composer's toolbar opens above the composer, as wide as it and on its edges, whichever control opened it, so the + menu, the pickers and the context card share one footprint.
- An indeterminate checkbox (some of a set selected) takes the checked fill with a dash.
- A failed stage of a StagedProgress is destructive (`status="failed"`); warning is for a stage that was stopped or paused.
- Status text is not a control, so it is never dimmed as disabled. A disabled InputGroup dims its control and its addons one by one, but an addon that reports a status (it holds a Spinner or another `role="status"` element, as in "Validating…") keeps full contrast.

## Menus

A thing (a conversation, a folder, a file, a running app, a message) has one menu. A right-click on it and the "…" at its end open the same entries, from one definition, and the thing keeps its hover fill while the menu is open. Where a hover shows none (a message), it takes the fill then: a menu opened on one line of a reply copies the whole reply.

- **When a thing has one.** When it can be acted on in several ways, or in a way no button on screen offers. The empty space under a list has one when it stands for a place, as a folder does: what goes into it, and Refresh. A place with nothing of its own to offer opens nothing, and a menu is never the only button beside it over again. A text field keeps the system's menu, and so does a link in a browser.
- **Order.** Open, change, move, copy or share, remove, with a line between the groups. What ends the thing stands last, and the destructive entry last of all.
- **Words, no icons.** Menus of actions on a thing have words, groups and keys, no icons; an icon stays where it tells things apart rather than decorates (the apps in "Open with", models and providers, what a + adds), and a check marks a chosen item.
- **Every action has a key** (`hotkey`), one letter at the entry's end, which runs it while the menu is open. A verb has the same letter in every menu, so what is learned on a conversation holds on a file:

  | Key | Verb | Key | Verb |
  | --- | --- | --- | --- |
  | O | Open | M | Move |
  | W | Open in a new window, or tab | F | Fork |
  | N | New, inside the thing | C | Copy |
  | B | Browse | L | Copy the link |
  | P | Pin, unpin | Q | Quote |
  | R | Rename | D | Download |
  | E | Edit | A | Archive |
  | S | Settings | ⌫ | Delete |

  A letter serves a second verb only where the first can't stand: a running app has X Close, F Full screen, R Reload and M Mute; a folder of files has F New folder and U Upload; a terminal has V Paste and A Select all; a reply has T Copy as plain text beside its C; and a conversation has T Remote control. A submenu shows its chevron alone, and an item that is chosen rather than run (a check, a radio) has no letter. A shortcut that works everywhere is shown as it is (⌘N), never as a letter.
- **Off, and why.** An entry that can't be used now is dimmed and says why where its key would stand ("No reply yet"). One that can never be used here is left out.
- **The focus stays with the writer.** A right-click takes it from nobody, and a menu gives it back with the press that closes it, to where it was or to where the entry put it. The kit's menus do this by themselves. A row that leaves by its own menu hands the focus to the next one.
- **A slip costs nothing.** ⌫ asks first. An entry that acts at once and takes the thing out of sight (Archive) can be undone from its toast.

## Motion

Motion in product UI is **productive** (Carbon's term): quick, quiet, there to keep the person oriented, never to perform. **Expressive** motion (visible bounce, longer travel) is for landing pages and a first-run moment, never for a control used every day.

### Springs

Anything that travels, resizes, or can be caught and redirected mid-flight runs on a spring. The kit's springs are Material 3's motion physics tokens, unchanged: M3's *standard* scheme is our productive motion, and its *expressive* spatial springs are kept for expressive surfaces. Stiffness is at mass 1; M3 states damping as a ratio (ζ), `motion` takes the coefficient, c = 2ζ√k.

| Spring | Stiffness | ζ | `motion` damping | Settles | Use |
|---|---|---|---|---|---|
| `spatial.fast` | 1400 | 0.9 | 67.35 | 223ms | Small moves: an indicator sliding to its tab, a row nudged by its neighbour |
| `spatial.default` | 700 | 0.9 | 47.62 | 315ms | Rows inserting, leaving and reordering; a new message entering |
| `spatial.slow` | 300 | 0.9 | 31.18 | 483ms | Moves across most of the screen |
| `effects.fast` | 3800 | 1 | 123.29 | 153ms | A fade that goes with a press or a leave |
| `effects.default` | 1600 | 1 | 80 | 232ms | Fades and colour; a number counting to its value |
| `effects.slow` | 800 | 1 | 56.57 | 328ms | A large surface fading |
| `expressive.fast` / `.default` / `.slow` | 800 / 380 / 200 | 0.6 / 0.8 / 0.8 | | 375 / 435 / 600ms | Landing pages only: they overshoot (9%, 1.5%, 1.5%) |

- **Spatial** springs move and resize. ζ 0.9 overshoots by 0.1%, under a pixel on any UI distance: it lands with weight but never wobbles. **Effects** springs (opacity, colour) are critically damped: a fade past 1 would read as a flash.
- One source, two outputs. `scripts/gen-motion-tokens.mjs` holds the table, simulates each spring, and writes the CSS tokens in `tokens.css` (`--ease-spring-<family>-<speed>`, a CSS `linear()` easing, with `--duration-spring-<family>-<speed>`, the time the spring takes to settle within 0.1%) and the `motion` presets in `src/lib/spring.ts` (`spring.spatial.default`, exported from the kit). Change a spring there and re-run it; `test` fails when the two outputs are stale.
- A CSS transition on a `linear()` spring retargets from where it is when interrupted, like any transition, but starts the new run from zero speed. Where carrying the speed matters (a drag, a value re-targeted many times a second) the spring runs in JS: `motion`, or AnimatedNumber's own integrator.

### Durations on the curve

The bezier tokens stay for what responds to a tap: `--ease-out` `cubic-bezier(0.23, 1, 0.32, 1)` and four durations.

| Token | Value | Use |
|---|---|---|
| `--duration-state` | 150ms | Hover, checked, selected, colour and ring changes; the default of every bare `transition-*` utility, whose default curve is also `--ease-out` |
| `--duration-press` | 100ms | The 0.98 press scale |
| `--duration-enter` | 200ms | An element that enters once with a keyframe |
| `--duration-exit` | 150ms | The same leaving: dismissing is a system response, so it is quicker than opening |

Why both: a spring released from rest starts at zero speed (2.5% of the way after 3% of its time), while `--ease-out` covers 14% in the same moment. Presses and state changes answer a click on an element already on screen, and the first frames are what the person watches, so they keep `--ease-out`. That curve is the critically damped spring's shape compressed into a fixed budget. Things that travel or change size, or move because something else changed (a panel opening, a switch thumb, a row pushed down, an indicator following the selection), take a spring.

Overlays take springs too. An overlay mounts in the frame after the click, and on a slow machine that frame is long. A keyframe starts counting before it, so the entrance was lost; a transition starts after it, so the whole entrance plays.

Other fixed timings, each a token: `--duration-drawer-exit` on `--ease-drawer` (a drawer released by a swipe), and the loops `--duration-caret-blink` (1s) and `--duration-loading-dots` (1.2s).

### CSS or `motion`

Use CSS (a transition, `@starting-style`, Base UI's `data-starting-style`/`data-ending-style`, a keyframe) unless the motion needs one of these, then use `motion`:

1. an element that leaves the React tree and must animate out first (presence);
2. a layout change (insert, remove, reorder) that should slide instead of jump (`layout`);
3. a gesture that hands its release velocity to a spring.

CSS runs on the compositor and costs no JavaScript. Base UI already gives every popup an exit, so overlays never need `motion`.

`motion` rules: it loads only through `LazyMotion`, with the smallest feature set that does the job: `domAnimation` for presence, `domLayout` where `layout` is used, `domMax` only where drag and `layout` combine. It renders `m.*` components (`LazyMotion strict` throws on a full `motion.*`), and lives only in the components listed below. Base primitives (Button, Input, the overlays) stay CSS-only, so an app that imports only them ships none of it. Transitions in `motion` props name a preset (`spring.spatial.default`), never a number.

| Where | What | How |
|---|---|---|
| `MotionList` / `MotionItem` | A list whose rows leave, insert and reorder | `motion`: `AnimatePresence` (`popLayout`) and `layout` on `spatial.default`; a leaving row fades on `effects.fast` |
| `AttachmentGroup`, `Suggestions`, `PlanSteps` | The same, for their keyed children | The same, built in |
| `MessageScrollerItem` | A message added after the conversation has painted rises 8px and fades in | CSS keyframe on `spatial.default`; messages present on load do not animate |
| Line tabs | The indicator slides to the active tab | CSS transition on `spatial.fast` (a shared `layoutId` would run on the main thread, where a tab change competes with the next page's render) |
| Segmented, pill tabs, dock tabs | One chip slides to the chosen option, from a click and from the arrow keys alike; the labels change ink on the same spring | `useIndicator` measures the chosen item and a CSS transition on `spatial.fast` moves the chip (`motion-indicator`); first paint, a resize and a font load snap it |
| `AnimatedNumber` | Counts to a new value; a new value mid-count carries the speed | A JS spring on `effects.default` |
| Drawer | Follows the finger; opens, settles and closes on a spring | Base UI's swipe and CSS (below) |
| Tabs; a popover with `animateSize` | The box glides to the new panel's (the new content's) height, so a dialog or popover around it follows; the panels fade through (Rules, below) | `useSwapAnimation` (Tabs) or `useHeightTween` (popover): height on `spatial.default` with the overflow clipped, the content laid out at its final size; none under reduced motion |
| Accordion, Collapsible, Reasoning, Tool, Plan, the Changes fold | The panel grows to its height as its contents fade in | `motion-panel`: height on `spatial.default`, opacity on `effects.default`; closing on the `fast` pair |
| Disclosure chevrons | Turn with the panel | `motion-chevron`: `rotate` on `spatial.fast` |
| Switch | The thumb slides | `translate` on `spatial.fast` |
| Checkbox, radio | The check draws in; the radio dot grows from half size | `spatial.fast`; the check fades out on `effects.fast`, the old radio empties at once |
| Slider | A click on the track glides the thumb there | `spatial.fast`, for the click only: a drag follows the pointer and arrow keys step at once |
| Progress, StagedProgress, Context ring | The fill moves to the new value | `spatial.default` |
| Sidebar, Dock | Open and close | Width (dock: height) on `spatial.default`; the dock closes on `spatial.fast`; dragging the edge does not animate |
| Tree | A branch's children grow in as they fade in, and fold and fade out before they unmount | `usePresence` with height: height on `spatial.default`, opacity on `effects.default`; closing on the `fast` pair; the chevron turns with them |
| Command palette, model selector dialog | Open and close | Opacity only, on `effects.fast` both ways, the scrim with it; no scale, no travel |
| A conversation's composer (`PromptInput inline`, `expanded`) | One line, the card with a row of controls, the box for long writing | What it holds decides, never the scroll position; expanding is the reader's. By transforms alone, from the drawn frame, growing on the pack's layout lane and shrinking on its exit lane: the card is two pieces, a top edge that travels and a foot that stands still, and the text is carried by `translate`, never rewrapped on the way. The page above goes with the top edge, in the same frames: a transcript at its end the whole way, a centred greeting half of it, a reader further up not at all. It is laid out at the start and at the end, never on the way |
| Its first paint, a restored text, reduced motion | | At once |

### Rules

- **A theme pack times the overlays and disclosures** (§Theme packs): the springs in the tables here are the stock timing, and what a pack's presence and layout timing replace. Everything else keeps its spring under every pack.
- **Exit is faster than enter.** An overlay leaves on the fast spring of each property (`effects.fast`, `spatial.fast`); a leaving list row fades on `effects.fast` (153ms) while the rows around it close the gap on `spatial.default`.
- **A fade-through starts at once.** Where one text takes another's place (a tab's panel, a questionnaire's item), both fades start on the same frame. What leaves goes on `effects.through`: `effects.fast` in a third of its time (51ms), a quarter under reduced motion, derived in `tokens.css`. What arrives fades in on `effects.default`. The exit is that short so that no frame shows both texts at a fifth of their strength or more (`test/fade-through.test.ts` plays the curves). An entrance never waits for an exit: a wait reads as lag.
- **A change of page never passes an empty sheet.** What leaves goes in the same frame, and what arrives is visible from that frame on: it comes up from 60% of its strength to full on `effects.default`. Between two pages of one kind (one conversation for another) nothing fades. The marker on what was clicked answers in the next frame. They change in one frame. A page that is in memory is drawn and laid out unseen first, a frame or two for which the old one stands, so that it is there at its final place. A page that has to fetch its content is never waited for: it is there at once with what is known of it (its title, its panels, its message box), and the rest comes in once, in place, without a fade. A press on the page in the meantime is the new page’s.
- **Interruptible.** Re-opening an overlay mid-exit reverses it from where it is (CSS transitions, and Base UI keeps the popup mounted). A row that comes back while leaving returns from its current opacity (`AnimatePresence`). Nothing uses a keyframe for something the person can trigger repeatedly; the message entrance is a keyframe only because a message enters once.
- **No motion on frequent keyboard actions.** Only the highlight that the arrow keys move through a list (a menu, select, combobox or command list) is instant. The command palette (and the model selector dialog, which is one) is opened many times a day, so it only fades, on `effects.fast` both ways, with no scale and no travel. A menu, popover or hover card opened from the keyboard appears at once, and Escape closes it at once (Base UI's `data-instant`). A context menu still animates on open: Base UI reports a right-click as a keyboard click. Arrow keys through a menu move the highlight with no travel; through a segmented control or a tab bar they move the selection, and its indicator slides as it does for a click, so the two inputs look the same. Arrow keys step a slider at once. A tree row's children grow and fade in, from the keyboard as from a click (the Tree row above); the focus moves at once.
- **Transitions name their properties.** `transition-all` is not used: it animates whatever changes, layout included.
- **Animate `transform` and `opacity`.** The exceptions, each on purpose: measured height for the accordion, the collapsible and a toast's stack height; the sidebar's width when it collapses to icons (the page beside it has to move), or, where a long page must not be laid out on the way, one registered number that the main column's card, the sidebar's rows and the page's columns are all placed from, with the page at its final width from the first frame (the Web App's `--fold`); the slider thumb and fill after a click on the track (Base UI places them with `inset-inline-start` and `width`); the dock's height (bottom) or width (right) as it opens and closes, for the same reason, with its inside laid out at full size so nothing reflows (dragging its edge does not animate); the navigation menu's popup size and position when moving between triggers (a size jump between panels reads worse); the line tabs' indicator width as it slides between tabs of different widths (Base UI gives the tab size only in px, so a unitless scale is not available, and the bar is 2px tall), and the same for the segmented chip, the pill tab and the dock's tab fill (one absolutely placed span that nothing depends on; most rows are equal-width, so the width rarely changes). `layout` animations are transforms: `motion` measures, then scales and translates. The sidebar group label fades as the sidebar collapses to icons; its space closes at once, so the icons do not slide. The progress fill slides with `translate`, not width.
- **No literal timings in components.** A duration or curve in `src/components` or `style-penguin.css` is a token (`duration-(--duration-enter)`, `ease-(--ease-spring-spatial-fast)`) or a preset (`spring.effects.fast`). `scripts/check-motion-literals.mjs`, part of `test`, rejects `duration-[…ms]`, `duration-200`, `ease-[cubic-bezier…]`, a `ms`/`s` time in a `transition`/`animation` value, and a number in a `motion` `transition` prop.
- **Overlays** use four utilities in `tokens.css`. Each is a CSS transition to Base UI's `data-starting-style` / `data-ending-style`, so an interrupted overlay reverses from where it is. No overlay uses a keyframe.

  | Utility | Used by | Enter | Exit |
  |---|---|---|---|
  | `motion-popup` | Popover, dropdown, context and menubar menus and their submenus, select and combobox lists, hover card, tooltip, navigation menu popup, floating panel | Scale from 0.96 at the trigger (`--transform-origin`) on `spatial.fast`, opacity on `effects.default` | Both on `effects.fast`, shrinking only to `--motion-exit-scale` (0.99) |
  | `motion-modal` | Dialog, alert dialog, image lightbox | Scale from 0.96 at the centre on `spatial.default`, opacity on `effects.default` | Scale on `spatial.fast`, opacity on `effects.fast` |
  | `motion-scrim` | The backdrop of every modal, sheet and drawer | Opacity on `effects.default` | `effects.fast` |
  | `motion-sheet` | Sheet, each side | Slides in from its edge, full width or height, on `spatial.default`; it does not fade | `spatial.fast` |

  Popups do not slide: they grow from the trigger. When the navigation menu moves to another trigger, its position and size follow on `spatial.default`, and the panels cross-fade while sliding a quarter of their width.
- Press scales only on a pointer press (`:active:not(:focus-visible)`), so keyboard activation never animates. The known cost: a button that already has keyboard focus does not scale when it is then clicked with the mouse (it is still `:focus-visible`). Mixed use is rare and the press still works, so the kit keeps the pure-CSS rule rather than tracking input modality in JS. A trigger that opens a popup (`aria-haspopup`) does not scale.
- Tooltips wait 500ms before the first one opens (shadcn defaults to 0; a row of icons would fire a tooltip per icon). Once one is open, its neighbours open at once with no animation (Base UI's `data-instant`).
- A tooltip never takes the pointer. What it lies over can be pressed through it, and the press closes it. It still stays while the pointer rests on it, so that its text can be read.
- A select list aligned over its trigger only fades: scaling or sliding it would move the selected item off the trigger. It fades on `effects.fast` both ways, since mid-fade the trigger's value shows through. The popper variant is a normal `motion-popup`.
- The segmented control's chosen chip slides to the new option on `spatial.fast` (owner's call, 2026-12: a chip that only changed fill read as a jump). It slides from the arrow keys too, as the line tabs' underline does: a 2–5-way choice is not arrowed through like a menu, so the travel stays short and rare. The pill tabs and the dock's tabs do the same. Each label changes ink on the same spring, so the new label is fully dark as the chip arrives under it. The chip is placed by measuring (`useIndicator`), and it snaps, never slides, on first paint, on a resize and when a font loads; until it is placed, the chosen option draws its own chip.
- A toast enters and moves in its stack on `spatial.default`, and leaves on `spatial.fast`. While dragged, it follows the finger. The front toast leaves past the edge it came from; one closed behind it fades where it stands (`effects.fast`) and shrinks to `--motion-exit-scale` (0.99), instead of sliding out under the front toast, while the others close the gap.
- The drawer follows the finger. It opens and settles back on `spatial.default` and closes on `spatial.fast`. A swipe that dismisses it leaves on `--ease-drawer` in `--duration-drawer-exit`, shortened by the swipe's strength: that curve starts fast, so the drawer keeps the finger's speed. A CSS spring starts from rest and would stall.
- A streaming message grows at the bottom of a conversation pinned to the end: the scroller keeps the end in view as it grows, and nothing above it moves. A new message enters once, from 8px below, on `spatial.default`; the reply that streams into it does not animate its height.
- A number that changes (`AnimatedNumber`) counts to its new value on `effects.default`. A new value mid-count retargets with the current speed, so typing into a counter does not restart it.
- Nothing animates on page load except a single intentional moment, and nothing loops except a live indicator. Lists render their first rows settled (`AnimatePresence initial={false}`).
- **What never ends is nearly free.** Each frame a live indicator draws costs the whole page again, for as long as it runs. It moves by transform or opacity alone, never by what has to be painted (`check:motion` and the CSS build fail otherwise), and in steps too small to be seen: about 30 a second, 60 for a turning mark. Use `animate-spin`, `animate-pulse` and `shimmer`, which are made that way. Scrolled out of sight, a CSS animation that never ends stands still by itself (`KitProvider`). Nothing carries a `mix-blend-*`: one blend has the page composed apart for every frame that anything on it draws.
- **While a run waits for the person nothing moves**, because nothing runs. What stands for it (its line, its row in the sidebar, its subagent) shows the hourglass and says that it waits.
- Charts render settled on mount: Recharts otherwise draws each series (`<Area>`, `<Bar>`, `<Line>`, `<Pie>`, `<Radar>`, `<RadialBar>`) in for 1.5s. A later change of what a series shows (a series toggle, new figures) tweens from the old marks on `--duration-enter`, `ease-out`: spread `useChartTween(key)` on the series, which keeps animation off until `key` first changes and under reduced motion. A toggle that also changes the colour fades the colour while it tweens, never the marks: the plot (`ChartContainer`) carries the active series colour as its `fill` with `transition-[fill]` on effects.default (effects.fast under reduced motion, with `!` so it outlasts the reduced-motion jump), and the marks take `fill: inherit`. Under reduced motion the layers between the plot and the marks carry no transition (`transition-none!`), so the inherited fill is not delayed layer by layer (a transition of any length on each Recharts layer would bring the colour to the marks a frame per layer, in steps). Recharts redraws every mark each frame, so a mark cannot carry a transition of its own, and fading the marks in empties the plot for a few frames. A series with nothing that changes takes `isAnimationActive={false}`.
- **Reduced motion** (`prefers-reduced-motion: reduce`) turns motion into an instant change: every CSS animation jumps to its end, once, and a transition is not created at all (a 0s transition is no transition, so a style change costs no transition objects or events), except overlays and page changes: an overlay drops the scale or slide and only fades, on `effects.fast`, and an app's change of page keeps its fade, the arriving page on `effects.fast` (a whole window changing in one frame is a flash). Tabs and dock panels are neither, so they cut. `motion` components take a zero-duration transition, so a row leaves and the rows close up at once. Loops stop after one iteration (a skeleton is static); a spinner, the one loop that means "still working", breathes in opacity over 2s instead of rotating.

## Iconography

- Lucide at 16px in controls and 14px in dense rows, with a 1.75 stroke where the size allows.
- Icons accompany labels. An icon-only control has a tooltip and an accessible name.
- **One component, one icon set.** Every icon inside one complete component (a sidebar with its header, footer and collapse button; a toolbar; a menu) comes from the same set. Never mix sets inside one.
- **PenguinHarness's own sidebar uses [Kubai Icons](https://icons.kubai.design/icons/)** (`kubai-icons-react`, MIT), in two of its styles. Destinations (Sessions, Agents, Machines, Settings …) use Kubai's layered colour style, each in its own accent, so places read apart at a glance. Controls (chevrons, more, add, the sidebar toggle, loaders) use Kubai's line style in the text colour, at Lucide's size and stroke: a layered icon in one ink reads as a blob. `NavIcon` picks the style and the accent. By the rule above, every icon in that sidebar is Kubai.
- **App icons are full colour and their own** (owner 2026-12-22, bringing back upstream main’s icons). Every app and plugin PenguinHarness ships wears its crafted drawing from main’s one registry (`packages/ui/src/components/icons/app-tile-icon/`: one object, lit from the top, on a white or saturated tile), drawn by the kit’s `AppIcon` from static SVG files that `scripts/gen-app-icons.mjs` writes and the page loads on first use, never from code in the kit’s bundle; until a file arrives the tile stands in its own colour. The colours and the corner (a fixed 22%, square packs included) are the icon’s, the same in every theme and mode, like a phone’s: an app icon is an identity, like an avatar. The theme gives only the shadow. The forms are main’s: from 28px the tile with the object’s soft shadow, under 28px the same drawing flat, and the disc (the drawing’s simpler mark) only where main draws a disc. An app we don’t ship wears its full-colour picture, else its monochrome mark (a manifest’s Lucide `icon`, or a monochrome SVG) in white on a saturated palette tile, else the default app icon, an app’s window. This settles the earlier sidebar rule: Kubai’s colour style stays for the sidebar’s destinations and its line style for controls, while an app (which is an identity, like an avatar, outside the one-set rule) is its `AppIcon` wherever it appears. How an app picks a declared icon: [App icons](/design/app-icons).
- **Vendor and brand marks come from [Simple Icons](https://simpleicons.org)** (`simple-icons`, CC0): model providers, GitHub, operating systems. Never draw a brand mark by hand or take it from another set. PenguinHarness's own marks may ship with the product. A mark keeps its brand colour from Simple Icons; a brand whose colour is near black or near white (Anthropic, GitHub, Apple, Ollama) follows the text colour instead, so it shows on both themes. A brand mark is content, like an avatar, not a UI icon, so it doesn't count against the one-set rule.
- **Nothing without an image is drawn as a letter from its name.** No component draws an initial, a first character or a monogram as an icon or an avatar. Each kind has one designed default: a person is the person glyph on the muted disc (`AvatarFallback` with no children), a group or "everyone" the people glyph (`AvatarFallback kind="group"`), an Agent its generated penguin (`AgentAvatar`), a provider or model without a Simple Icons mark (OpenAI, for one) the box glyph (`ModelSelectorLogo` with no logo), an app or workbench the default app icon (`AppIcon` with nothing it draws), and a website its Simple Icons mark or the globe glyph. The default glyph is half of an avatar. A count (`AvatarGroupCount`, "+3") is a number, not a fallback, and stays.

## Voice

- English UI copy and prose use typographic quotes and apostrophes (“Refactor auth”, don’t); straight marks only in code. The docs site sets them in MDX prose and in the Markdown it serves to agents; in a TSX string, write them yourself: `check-copy.mjs` fails on a straight mark in an English string of a demo, block or site file.
- Plain verbs and sentence case: "Allow once", "仅本次允许" (glossary: allow). A confirm button under a scope choice is a bare "Allow" / "允许"; the choice names the scope. Site chrome too: "Copy page", "On this page".
- An action keeps its name through the flow: the "Archive" button leads to an "Archived" toast.
- Errors say what happened and what to do, without apologizing.
- Chinese uses full-width punctuation with no spaces around it, and half-width digits.

### Secondary text earns its place

Secondary text is every subtitle, description, lead, hint, info popover, tooltip and empty-state body. The test for each line: **delete it, and keep it only if the reader loses a fact the title, label, value or control doesn't give.** What passes is scope, state, a unit, a constraint, a consequence or a decision. A definition of the title, a narration of the screen and an account of the mechanism do not.

| Rule | Don't | Do |
|---|---|---|
| **R1** A description never defines its title. | **Machines** / "Where sessions run."<br>**机器** /「会话在哪里运行。」 | **Machines** / "2 offline"<br>**机器** /「2 台离线」 |
| **R2** No page subtitle unless it carries state or a decision. Never open one with "This page…", "Here you can…", "Manage your…" or "Welcome…". | **Settings** / "Manage your profile, how the app looks and how agents behave."<br>**设置** /「管理你的个人资料、应用外观以及 Agent 的行为。」 | **System check** / "2 of 5 need you before agents can use this Mac."<br>**系统检查** /「5 项中有 2 项需要你处理，Agent 才能使用这台 Mac。」 |
| **R3** A field hint holds a constraint or a consequence (format, range, unit, the default when empty, irreversibility, who sees it), never the label again. | **Username** / "Choose a unique username for your account."<br>**用户名** /「为你的账号选择一个唯一的用户名。」 | **Agent id** / "2–64 chars, lowercase first; can't be changed later"<br>**Agent id** /「2–64 位，小写字母开头；创建后不可修改」 |
| **R4** An info popover answers a question the control raises, or it doesn't exist. | **Font size** ⓘ "Overall interface font size."<br>**字号** ⓘ「界面整体字号。」 | **Currency** ⓘ "Display only; amounts are stored in USD."<br>**币种** ⓘ「只影响显示；金额始终按美元存储。」 |
| **R5** A tooltip never repeats visible text. It names an icon-only control (and equals its accessible name), gives a truncated label's full text, or adds a shortcut or a disabled reason. | "Upload image" with the tooltip "Attach images to this message"<br>「上传图片」配 tooltip「为本条消息附加图片」 | An icon-only button, tooltip "Upload image ⌘U"<br>图标按钮，tooltip「上传图片 ⌘U」 |
| **R6** An empty state is one line plus the action that fills it. The concept goes in the docs. | **The App Center is empty** / "A workbench is a page an agent hosts beside the chat…"<br>**应用中心是空的** /「Workbench 是由 Agent 托管、嵌在对话旁的页面……」 | **No apps yet** [Build an app]<br>**还没有应用** [构建应用] |
| **R7** An error or not-found body gives the cause the title left out, or what to do. It never restates the title. | **Conversation not found** / "The conversation this link points to is gone."<br>**找不到这个会话** /「这个链接指向的会话已经不在了。」 | **Conversation not found** / "It was deleted, or you no longer have access."<br>**找不到这个会话** /「它已被删除，或你不再有访问权限。」 |
| **R8** How it works belongs in the docs, behind a link. Over two sentences is a docs page, and a disclosure is the last resort, not a place to keep it. | A 660-character ⓘ on DNS, TCP, TLS and why the test sits below Save<br>一段 660 字的 ⓘ，讲 DNS、TCP、TLS 和测速按钮为何在保存下方 | "Applies at once, no restart. [How the test works]"<br>「保存即生效，无需重启。[测速原理]」 |
| **R9** Say it once per screen. A fact in a title, badge, column or control is not repeated in prose, and a lead doesn't list what sits right below it. | **Blocks** / "Whole screens: settings, checks, reviews, file browsers…" above those blocks<br>**区块** /「完整界面：设置、检查、清理确认、文件浏览……」 | **Blocks** / "Copy a whole screen into your app."<br>**区块** /「把整个界面复制到你的应用里。」 |
| **R10** A switch's description gives the consequence, not the state the switch already shows. | **Read files in the project** [on] / "Always allowed."<br>**读取项目内文件** [开] /「始终允许。」 | **Install dependencies** [off] / "Asks every time when off."<br>**安装依赖** [关] /「关闭时每次都会询问。」 |
| **R11** If a title needs a description to make sense, rename the title. | **Permissions** / "What agents may do without asking."<br>**权限** /「Agent 不用问就能做的事。」 | **Allowed without asking**, no description<br>**无需询问即可执行**，不加描述 |
| **R12** Demos and blocks are product copy, because agents copy them. Placeholder copy ported from upstream is replaced or deleted. | **Settings** / "Manage your account preferences and options. Customize your experience…"<br>**设置** /「管理账户偏好和选项，按需定制你的使用体验。」 | **Notifications** / "Muted until 9:00"<br>**通知** /「9:00 前静音」 |
| **R13** A page for people is not a spec. A docs or pattern page shows the thing first, keeps at most five rules on screen (one sentence each, each visible in an example), and no paragraph runs past three sentences. The full rule list, the copy table and the event tables go to the agent's `.md`; a Chinese page shows Chinese only, except component names, which are API and stay English (pair them with the Chinese word the page uses: 弹出层 Popover). A page title is a name that fits the sidebar on one line (12 Chinese characters, 28 English), with the list of what it covers moved to the description. | 15 numbered behaviour rules and a Moment / en / zh table on the page; **选择承载界面：内联、弹出层、侧边面板、对话框、页面** | A hero of the pattern, three one-line rules under it, the full list in the `.md`; **承载界面** / "Open things where they cover the least of the page." |

Budgets: a card or section description and a lead, one sentence and 90 characters (45 in Chinese); a field hint, 80 (40); an empty-state body, one sentence and 90 (45); a tooltip, one sentence and 60 (30); an info popover, two sentences and 160 (80). A description on most cards of a screen, or the same description on sibling cards, means the descriptions are filler; an index whose cards each list what their page covers (R13) is the exception. `packages/kit-site/scripts/check-copy.mjs` checks the kit and the site against these rules. A tooltip, `title` or `aria-label` equal to the visible text fails it, so does a description that opens as R2 forbids, and so does a page that breaks R13 (a list over five items, a paragraph over three sentences, a copy table, a title over the sidebar width); the rest are warnings.

## Things that are wrong here

- Gradients, glows, glassmorphism on content, noise textures.
- Decorative colored lines: an active marker bar, an underline under the current nav item, a colored stripe on a card's edge, a status-colored outline round a whole card or block.
- The brand color anywhere but the logo and at most one primary call to action per view; gold as a fill behind text, or gold text on white.
- Tinted neutrals (a blue or navy cast), tinted shadows, an inner highlight or a shadow on a flat button or a field.
- `color-mix(in oklch, …)`: mix in oklab.
- One radius on everything, or pills on rectangular controls (badges, and the chips and actions of a conversation, are the exceptions).
- All-caps labels, middle-dot meta chains with three or more parts, "→" appended to buttons.
- Colored dots that mean nothing.
- An initial, a first character or a monogram used as an icon or an avatar.
- A ramp used for kinds: a legend or a stacked bar whose parts are strengths of one hue.
- A focus ring in the primary colour, a scrim that hides the page behind a dialog, a chart series in another hue because a theme pack said so.
- A scroll hint that shows as a band, a bar or a slab.
- A description under every card, a hint that restates its label, a tooltip that repeats visible text, a page subtitle that says what the page is.
- A docs or pattern page that reads as a spec: a wall of numbered rules, a copy table, a paragraph of more than three sentences, a title that wraps in the sidebar.
