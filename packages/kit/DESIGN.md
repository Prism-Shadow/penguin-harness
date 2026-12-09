# Penguin Kit design language: Emperor

This is the design language of PenguinHarness. Reviewers check screenshots against it (docs/ui-rewrite/review-loop.md). Tokens live in `src/styles/tokens.css`; the component look lives in `src/styles/style-penguin.css`.

## Brief

PenguinHarness is where developers run, watch and steer AI agents: sessions that stream for minutes, tool calls that wait for approval, machines, models and budgets. People keep it open all day beside their editor, in Chinese and in English.

The interface has one job: **let a person see at a glance what their agents are doing and step in quickly when needed.** Everything else is quiet.

The name gives the material: an emperor penguin on the ice. That means snow and blue-black ink for the large surfaces, with a single warm gold mark like the one at the penguin's neck. It is a cold, clean, precise world where one warm detail stands out because nothing else is warm.

## Principles

1. **Calm by default, loud only when it needs the person.** Running work is quiet. A pending approval, a failure or a finished task is where color and weight go.
2. **Dense, not cramped.** Desktop-first density (32px controls, 13–14px UI text), with whitespace used to group, never to fill.
3. **Hierarchy through structure, not decoration.** Radius, elevation and weight follow how deep a surface sits. No gradients, no glow, no ornamental borders.
4. **One warm thing.** Emperor gold appears in the brand mark, the active marker and "live" moments only. Never on a large fill, never as text on white.
5. **Bilingual by construction.** Every layout holds Chinese and English. CJK text is never squeezed by tracking, never set in all caps, and never truncated without a tooltip.
6. **Agents write this UI.** Prefer the obvious composition over the clever one. If a shadcn/ui-trained agent would build it differently, the agent's way wins unless it breaks a rule here.

## Color

| Role | Light | Dark | Use |
|---|---|---|---|
| Snow `background` | `oklch(0.984 0.003 250)` | `oklch(0.168 0.014 258)` | App canvas |
| Sheet `card` / `popover` | white | one step and two steps above the canvas | Surfaces that sit on the canvas |
| Ink `foreground` | `oklch(0.215 0.022 258)` | snow `oklch(0.945 0.006 250)` | Text |
| Ink `primary` | `oklch(0.245 0.028 258)` | snow `oklch(0.945 0.006 250)` | Primary actions. In light, one step lighter and a touch more chromatic than text ink, so a filled button reads as a raised ink surface rather than a hole beside body text; its snow label stays above 14:1 |
| Ice `muted` / `secondary` / `accent` | cool greys, hue 252 | cool greys, hue 258 | Hover, selected, quiet fills |
| Ice `highlight` | `oklch(0.905 0.014 252)` | `oklch(0.315 0.022 258)` | The active row in a menu, select, combobox or command list; one step deeper than accent so it reads on a popover |
| Hairline `border` | ink at 11% | snow at 9% | Translucent, so it works on any surface |
| Control edge `input` | ink at 52% | snow at 36% | The edge of inputs, selects, checkboxes and outline buttons: 3:1 against the card and the canvas (WCAG 1.4.11), since that edge is what identifies an empty field. Edges only, never a fill |
| Field fill `input-fill` | ink at 17% | snow at 14% | Fills that used to derive from the edge: a disabled field, a dark-mode field well, the active tab in dark, the button-group rule |
| Emperor gold `brand` | `oklch(0.815 0.155 82)` | `oklch(0.83 0.15 84)` | Brand mark, active marker, live state |
| `brand-ink` | `oklch(0.56 0.12 70)` | gold | Gold when it has to be read as text or an icon on light |
| Glacier `ring` / `info` | hue 248 | hue 248 | Focus and information |
| `success` / `warning` / `destructive` | hues 162 / 52 / 25 | lighter | Status only, never decoration |
| `chart-1`…`chart-5` | glacier 248, teal 195, violet 292, magenta 340, slate 258 | lighter | Chart series. Cool and off the brand and status hues, so a chart is never the largest gold area; a live series takes `brand` explicitly |
| Code `code` / `code-foreground` / `code-highlight` / `code-number` | the `surface` / ink / `oklch(0.94 0.012 250)` / muted | `surface` / snow / `oklch(0.27 0.02 255)` / muted | A code block's well, its text, a highlighted line, line numbers |
| Syntax `code-keyword` `code-string` `code-comment` `code-tag` `code-constant` `code-inserted` `code-deleted` `code-warning` | ink, glacier 248, muted, teal 200, violet 292, green 162, destructive, orange 60 | the same roles, lighter (`code-string` is `info`, `code-inserted` `success`) | Syntax colors. Each is at least 4.5:1 on `code` and on `code-highlight`; red appears only on a diff's deleted lines |

Rules:

- Syntax colors reach code through `penguinCodeTheme`, a Shiki `ThemeRegistration` whose colors are these variables, so one theme serves light and dark and follows a theme that redefines the tokens. CodeBlock (through `highlightCode` / `useHighlightedCode`) uses it; pass it to your own Shiki highlighter (`themes: [penguinCodeTheme]`) to highlight code elsewhere in the same colors. To recolor code, override the `--code-*` variables, not the theme.
- Neutrals are always tinted toward hue 250–258. A pure grey (`oklch(x 0 0)`) is a bug.
- Primary actions are ink. There is one primary action per view.
- Status colors appear on an icon, a small badge or a thin bar, never as a large tinted panel unless it is an alert.
- A code well (CodeBlock, Diff, LogView, CodeEditor, HtmlPreview) has the hairline `border`, and CodeBlock the `code` fill. The `input` edge belongs to fields; on a code well it makes read-only text look editable.
- No status stripe on a rounded card's leading edge: it bends round the corners as an ornament. A waiting or failed block tints its hairline instead (`warning/50`, `destructive/50`) and keeps its icon.
- A status alert keeps the card surface and ink text; only its icon takes the status hue. A status badge is a 12% tint with its text mixed 30% toward ink, which keeps it above 4.5:1 in both modes.
- Status text straight on its own 10% tint (`text-success` on `bg-success/10`) is below 4.5:1 in light for success, info, brand-ink and warning; mix the text toward ink as the badge does. `muted-foreground` stays above 4.5:1 on `highlight`, the deepest row fill it sits on. A destructive control's hover deepens the fill, so its text steps 20% toward ink.
- Warning (orange, hue 52) and brand gold (hue 82) must not appear side by side at the same size.

## Typography

| Role | Face | Size / line | Weight |
|---|---|---|---|
| Display | Geist, tracking −0.025em (−0.05em from 48px) | 36–48 / 1.1 | 600 |
| Title | Geist, tracking −0.025em | 20–30 / 1.25 | 600 |
| Heading (card 15, dialog and sheet 16) | Geist | 15–16 / 1.35 | 600 |
| Body | Geist | 15–16 / 1.65 | 400 |
| UI | Geist | 14 / 1.45 | 400 / 500 |
| Dense UI (lists, menus, tables) | Geist | 13 / 1.4 | 400 / 500 |
| Caption | Geist | 12 / 1.35 | 400 |
| Code | Geist Mono | 12.5–13 / 1.6 | 400 |

- The faces are Geist and Geist Mono, the pair ui.shadcn.com uses, so the kit reads like the shadcn/ui it stands in for. A heading is told apart by weight, size and tracking, as there: semibold, and from 20px up `tracking-tight` (`tracking-tighter` on a 48px display line). Component headings (card, dialog, sheet) are 15–16px semibold at normal tracking. Body text is never tracked.
- Chinese falls back to the platform UI face (PingFang SC, HarmonyOS Sans, MiSans, Microsoft YaHei UI). `text-autospace` adds the CJK–Latin gap; nobody types spaces by hand. On a Chinese page the ellipsis, em dash and curly quotes also come from that face (a `unicode-range` alias that leads the stack under `:lang(zh)`): Geist would draw "……" as six small Latin dots. Under `:lang(zh)` the `--tracking-tight`/`--tracking-tighter` values are 0, so a tracked heading class never squeezes Chinese; an element marked `lang="en"` inside a Chinese page gets the Latin stack and the Latin tracking back.
- The font is set in one place: `--font-sans-latin` holds the Latin stack (with the CJK faces behind it), `--font-sans` is that stack on an English page and `"PK CJK Punctuation", var(--font-sans-latin)` on a Chinese one, and `--font-mono` is the code face. An app changes its face by overriding `--font-sans-latin`, which carries to both languages; overriding `--font-sans` alone does not reach Chinese pages (`:root:lang(zh)` outranks `:root`).
- Geist's tabular figures keep its plain zero (no code look), but the 1 grows a flag and a foot and every figure takes the same width, so a static number spaces out loosely ("1,110"). Use `tabular-nums` where digits change in place or line up: a table's number column, a ticking timer or counter, a value that updates while it is read (a slider readout, a live percentage). A static count, page number or price keeps proportional figures.
- No all-caps labels, no tracked-out eyebrows, no monospace for anything that is not code, a path or an ID.

## Shape

Radius follows depth. The deeper the surface sits, the rounder it is.

| Surface | Radius |
|---|---|
| Badge, kbd, inline code | `radius-sm` (≈5px) |
| Control: button, input, select, menu item | `radius-md` (≈6.5px) |
| Popover, menu, tooltip | `radius-lg` (8px) |
| Card, preview, code block | `radius-xl` (≈11px) |
| Dialog, sheet | `radius-2xl` (≈14px) |
| Avatar, switch, slider thumb | full |

Pills are reserved for switches, avatars and slider thumbs. Badges are small rounded rectangles, not pills.

## Elevation

Elevation is a hairline plus a cool-tinted shadow, never a grey drop shadow.

| Level | Token | Use |
|---|---|---|
| 0 | none | Canvas, inline content |
| 1 | `shadow-xs` | Outline controls |
| 2 | `shadow-sm` | Cards, tabs' active pill |
| 3 | `shadow-md` | Popovers, menus, select lists |
| 4 | `shadow-lg` | Dialogs, sheets, command palette |

In dark mode, elevation is mostly the surface stepping lighter; the shadow only separates.

A submenu sits one level above its menu, so in dark its surface steps 5% further toward snow than the menu it opens from.

Modal scrims (dialog, alert dialog, sheet, drawer) use the `overlay` token: ink at 16% in light, deep polar night at 55% in dark, with no backdrop blur. Menus and popovers are opaque; frosted glass is not used.

## Density and spacing

- Spacing scale is Tailwind's 4px grid. Card padding is 16px (12px for `size="sm"`), and the gap between related controls is 8px.
- Control heights are 24 (`xs`), 28 (`sm`), 32 (default) and 36 (`lg`).
- List rows are 32–40px. Menus use 28px items.

## Long content

Every part holds Chinese and English, unbreakable paths and emails, one-letter names and huge numbers without widening the page (the `/stress` pages check this). Where that departs from shadcn/ui's look, only classes change; part names, props and defaults stay shadcn's.

- **Text that may wrap breaks long words.** Titles and descriptions of Card, Dialog, AlertDialog, Sheet, Alert, Toast and Empty, and FieldDescription and FieldError, use `overflow-wrap: break-word` (`wrap-break-word`), which splits a word only when it cannot fit a line on its own. Not `anywhere`: that also lowers the element's min-content width to one character, so a title in a flex row or a grid `auto` track would collapse to a sliver instead of claiming its width.
- **Buttons wrap, they do not truncate.** A Button stops at its container's width and its label wraps there; sizes set a minimum height (24/28/32/36), so a one-line button is unchanged. Buttons stay `shrink-0`, so a button beside a `w-full` input is not squeezed. To make a button smaller, use `size`, not `h-*`.
- Wrapped button labels and the titles of Card, Dialog, AlertDialog and Sheet use `text-pretty`, so no line ends on a single character.
- **Rows of buttons wrap.** CardFooter wraps (shadcn's does not); DialogFooter and AlertDialogFooter wrap on wide screens and stack on narrow ones (shadcn's `flex-col-reverse sm:flex-row`, plus `sm:flex-wrap`). The wrap is a plain `flex-wrap`: an action that no longer fits moves to the next line, still at the trailing edge. It is not reversed, because `flex-wrap-reverse` swaps the cross axis and a caller's `flex-col items-start` would then align to the right. Any other row of Buttons uses `flex-wrap` too: a Button is `shrink-0` and `max-w-full`, so a row that cannot wrap overflows its box. In EmptyContent, wrapped actions share one width.
- **Popup items wrap.** Dropdown, context-menu, menubar, select, combobox and command items wrap a label that does not fit the popup; shortcuts and check indicators keep their space. Items use `overflow-wrap: anywhere` (`wrap-anywhere`), not `break-word`: the label is an anonymous flex item, whose min-content under `break-word` stays a whole unbroken path (`a/b/c.tsx` has no break opportunity), so it would run past the popup. Inside a popup with a fixed maximum width the lower min-content does no harm, and text still breaks at spaces and hyphens first. A menu that fits is still sized to its widest item.
- **One-line labels end in an ellipsis and carry a title** (principle 5, api-spec 7.2): ItemTitle (ItemDescription after two lines), Badge, ComboboxChip, SidebarGroupLabel, SidebarMenuBadge, breadcrumb crumbs and the select trigger's value.
- **A badge does not shrink** (`shrink-0`, up to `max-w-full`, then an ellipsis), so in a row a `flex-1 truncate` label beside a long badge needs a floor: `min-w-16 flex-1 truncate`, or the label is squeezed to nothing. A percentage cap on the badge cannot do this: inside a shrink-to-fit parent (ItemActions, a button) it would truncate even short badges. An empty Badge still renders, as in shadcn/ui: the status dot `<Badge className="size-2 rounded-full p-0" />` has no text. Where a badge's text can be missing, render the Badge only when it has some. `test/badge.test.tsx` fails if the kit hides an empty badge again.
- **Corner actions get their own space.** AlertAction takes a column beside the alert title, at most half the alert, instead of shadcn's absolute corner; in an alert narrower than 28rem it moves to its own row under the description. CardAction takes at most half the card header; a dialog or sheet header leaves room for the close button.
- **Dialog content is a flex column.** DialogContent and AlertDialogContent are `flex flex-col` with `gap-4` where shadcn's are grids: the scroll hint's negative margin (`scroll-hint-b`) needs a flex container. Children still stretch to the width and the default layouts look the same; what does not carry over is a grid class on the content itself (`grid-cols-2`, `col-span-2` on a child), so a grid layout wraps the children in `<div className="grid grid-cols-2 gap-4">`.
- **Overlays scroll, not clip.** SheetContent, DialogContent and AlertDialogContent scroll when their content is taller than the viewport (dialogs stop 1rem from each edge), so the footer stays reachable. A dialog whose body scrolls inside a fixed header and footer (shadcn's `-mx-4 max-h-[50vh] overflow-y-auto px-4` pattern; there is no DialogBody part, in shadcn or here) makes that scroller reachable by keyboard: `tabIndex={0}`, `role="region"` with an `aria-label`, the inset focus outline, and `scroll-hint-b` (Safari never focuses a scroller on its own, and Base UI's focus trap skips it). Every scrolling popup (those three, menus and submenus, the command list, the combobox list) shows a hint at its bottom edge while more is below: a short fade into the surface with a soft shadow along the edge (`scroll-hint-b`), so a cut that lands on a separator or blank padding still reads as "more below". The shadow is the elevation shadow color (`--shadow-soft`), near-black in dark mode, so it reads as depth and not as a light band. The hint is at full strength at rest however little is hidden, and fades over the last 3rem of scroll. The select list scrolls with arrows instead (Base UI's scroll buttons).
- **A toast is a summary.** Its title stops at three lines and its description at four, ending in an ellipsis with the full text as a title (screen readers read all of it). Detail worth reading goes behind the toast's action, not into a scrolling toast. The icon, the action and the close button line up with the title's first line; in a toast narrower than 25rem (a phone, and the default 384px desktop toast) the action moves to its own row under the text, as AlertAction does, so the text keeps the width; beside an action, a 384px toast's title column was about 170px, and three lines of that cut most titles before their subject. A toast made wider keeps the action inline. The clipped rest of a long title is in its `title` attribute and read by screen readers; a sighted keyboard or touch user reaches it through the action, which is why an error toast with detail should carry one ("Details").
- **Navigation stays on one row.** A horizontal TabsList scrolls sideways without a scrollbar, and fades at the edge it can scroll toward. Breadcrumb stays on one row: each crumb keeps its full width while there is room, and the longest crumbs shorten first (shadcn's list wraps, which strands separators at line ends).
- **A label that fits has no tooltip.** The ellipsis title appears only while the text is actually cut, and a caller's own `title` always wins.
- **Counts are compact.** SidebarMenuBadge holds up to three characters; pass `99+` or `1.2k`. PaginationLink and AvatarGroupCount grow for long numbers.
- **Tables keep one-line cells** (shadcn) and scroll sideways inside their container. A free-text column opts into wrapping with `whitespace-normal` and a minimum width; an identifier column uses `max-w-* truncate` with a `title`.
- An ItemGroup with ItemSeparators is a ruled list: no gap and no separator margin, the rows' padding spaces them.

## Focus and state

- Focus is a 2px glacier ring offset by 2px, visible only for keyboard focus (`:focus-visible`).
  Every focusable control uses the same recipe (`ring-2 ring-ring ring-offset-2 ring-offset-background`); no translucent halos.
  Where an offset ring would be clipped or would run into a neighbour (a tab inside its TabsList, a link inside a NavigationMenu panel), the same 2px ring is drawn inset. A text link in a trail (BreadcrumbLink) has no offset either: it carries a 4px pad, cancelled by a negative margin, and the ring sits on the pad, clear of the neighbouring glyphs. A link inside running text (prose, a paragraph, a typography demo) takes no ring at all: an offset ring paints over the glyphs of the lines above and below, and a box ring breaks apart where the link wraps. Its focus is the underline turning glacier and 2px thick (`focus-visible:decoration-ring focus-visible:decoration-2`) over a 15% glacier tint (`focus-visible:bg-ring/15`, `rounded-xs`); the underline carries the 3:1 contrast, the tint makes it findable at a glance. Links that stand alone (a nav item, a button-like link, a card link) keep the ring. A scroll container that is a tab stop while it overflows (table, attachment row, scroll area) draws it as an inset 2px outline, which its content's fills cannot cover. Its edge fade (`scroll-fade-x`/`-y`) would fade that outline too, so while focused the fade mask leaves the outer 2px band opaque (`--scroll-fade-ring`) and the ring stays whole at the edge it can scroll toward.
- A dialog or sheet opens with focus on its first control outside the footer, else on its close button; never on a footer action, where Enter right after opening would confirm.
- A popover that holds a Calendar (a date picker) opens with focus on the calendar's selected day, else today, so the arrow keys move through the grid at once (APG date picker). Any other popover keeps Base UI's default, its first tabbable element. A caller's `initialFocus` wins in both cases.
- Invalid is a destructive border at rest, with no halo. The ring turns destructive only while the invalid control has focus.
- Hover changes the fill one step. It never moves anything.
- A pressed Toggle or ToggleGroup item takes `highlight` with ink text, one step deeper than the hover fill (`muted`), so on and hovered differ in both modes. A slider thumb's edge is ink at rest; glacier appears on it only as the focus ring.
- Press scales the control to 0.98 over 100ms, for a pointer press only. Keyboard activation does not animate.
- Selected items in navigation get the **gold marker**: a 2px gold bar on the leading edge, plus the `accent` fill. The marker is decorative: the fill and the medium weight carry the selected state on their own, so the gold bar is exempt from the 3:1 non-text contrast rule (it measures 1.5:1 on the accent in light) and is never the only cue.
- Disabled is 50% opacity with no pointer events.
- Status text is not a control, so it is never dimmed as disabled. A disabled InputGroup dims its control and its addons one by one, but an addon that reports a status (it holds a Spinner or another `role="status"` element, as in "Validating…") keeps full contrast.

## Motion

One curve, `--ease-out` `cubic-bezier(0.23, 1, 0.32, 1)`, and four durations, all tokens in `tokens.css`:

| Token | Value | Use |
|---|---|---|
| `--duration-state` | 150ms | Hover, checked, selected, color and ring changes; the default of every bare `transition-*` utility, whose default curve is also `--ease-out` |
| `--duration-press` | 100ms | The 0.98 press scale |
| `--duration-enter` | 200ms | An overlay appearing |
| `--duration-exit` | 150ms | The same overlay leaving: dismissing is a system response, so it is quicker than opening |

- Overlays (dialog, alert dialog, popover, menus and submenus, select, combobox, hover card, tooltip, sheet, navigation menu) use the `motion-overlay` utility: they fade and scale from 0.97, growing from their trigger (`--transform-origin`), in `--duration-enter` and leave in `--duration-exit`. The sheet slides 2.5rem instead of scaling; its backdrop runs on the same timing.
- Transitions name their properties. `transition-all` is not used: it animates whatever changes, layout included.
- Animate `transform` and `opacity`. The exceptions, each on purpose: measured height for the accordion, the collapsible and a toast's stack height; the sidebar's width when it collapses to icons (the page beside it has to move); the dock's height (bottom) or width (right) as it opens and closes, for the same reason, with its inside laid out at full size so nothing reflows (dragging its edge does not animate); the navigation menu's popup size and position when moving between triggers (a size jump between panels reads worse); the line tabs' indicator width as it slides between tabs of different widths (Base UI gives the tab size only in px, so a unitless scale is not available, and the bar is 2px tall). The sidebar group label fades as the sidebar collapses to icons; its space closes at once, so the icons do not slide. The progress fill slides with `translate`, not width.
- Press scales only on a pointer press (`:active:not(:focus-visible)`), so keyboard activation never animates. The known cost: a button that already has keyboard focus does not scale when it is then clicked with the mouse (it is still `:focus-visible`). Mixed use is rare and the press still works, so the kit keeps the pure-CSS rule rather than tracking input modality in JS. A trigger that opens a popup (`aria-haspopup`) does not scale.
- Tooltips wait 500ms before the first one opens (shadcn defaults to 0; a row of icons would fire a tooltip per icon). Once one is open, its neighbours open at once with no animation (Base UI's `data-instant`).
- A select list aligned over its trigger only fades: scaling or sliding it would move the selected item off the trigger. It fades in `--duration-press` both ways, since mid-fade the trigger's value shows through the selected item.
- The line tabs' underline is one indicator that slides to the active tab.
- No animation on keyboard toggles used many times a day: the command palette appears and leaves at once.
- Toasts move in 400ms (Sonner's budget) and leave in 200ms. The drawer, which follows a finger, has its own pair, 300ms in and 250ms out (scaled by swipe strength), on `--ease-drawer`, the iOS sheet curve.
- A number that changes (`AnimatedNumber`) counts to its new value in `--duration-enter` on `--ease-out`.
- Nothing animates on page load except a single intentional moment, and nothing loops except a live indicator.
- Charts render settled: every Recharts series (`<Area>`, `<Bar>`, `<Line>`, `<Pie>`, `<Radar>`, `<RadialBar>`) takes `isAnimationActive={false}`, since Recharts otherwise draws each series in for 1.5s on mount and again on every data change. If a data update should tween, set `animationDuration={200}` and `animationEasing="ease-out"` on that series only, never on mount.
- `prefers-reduced-motion` turns motion into an instant change: every animation and transition jumps to its end, once. Loops stop after one iteration (a skeleton is static); a spinner, the one loop that means "still working", breathes in opacity over 2s instead of rotating.

## Iconography

- Lucide at 16px in controls and 14px in dense rows, with a 1.75 stroke where the size allows.
- Icons accompany labels. An icon-only control has a tooltip and an accessible name.

## Voice

- Plain verbs and sentence case: "Allow once", "允许一次".
- An action keeps its name through the flow: the "Archive" button leads to an "Archived" toast.
- Errors say what happened and what to do, without apologizing.
- Chinese uses full-width punctuation with no spaces around it, and half-width digits.

## Things that are wrong here

- Gradients, glows, glassmorphism on content, noise textures.
- Gold as a fill behind text, or gold text on white.
- Grey (`hue 0`) neutrals, `rgba(0,0,0,.1)` shadows.
- One radius on everything, or pills on rectangular controls.
- All-caps labels, middle-dot meta chains with three or more parts, "→" appended to buttons.
- Colored dots that mean nothing.
