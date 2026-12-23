# `@prismshadow/penguin-ui`: the sites, the gallery and Workbench pages

Read this when you change the docs (`packages/docs`), the landing page (`packages/landing`), the
component gallery (`packages/ui-gallery`) or the package itself (`packages/ui`). Workbench pages draw
with the same package at run time; how to write one is in the `penguin-plugin` skill.

**It is not for a Web App screen.** The Web App is drawn with `@prismshadow/penguin-kit`; where a
rule here differs from `packages/kit/DESIGN.md` (control sizes, status colours, buttons that keep
one line, icons), that file holds for the Web App and this one for the package.

The package is React 19 with Tailwind CSS 4, with no `clsx`, no `tailwind-merge` and no variants
library. Classes are composed with template literals, and a component's variants are a
`Record<Key, string>` next to it (`button.tsx`'s `VARIANT`, `input.tsx`'s `sizeClass`). Match that
shape; do not introduce a styling dependency.

Import from the package's root entry, `@prismshadow/penguin-ui`. Two more entries exist:
`@prismshadow/penguin-ui/primitives` (shadcn/ui-shaped compound components and a dependency-free
`cn`) and `@prismshadow/penguin-ui/icons` (named icons over `ICONS`, such as `PlusIcon`). They
render the same components, so do not migrate call sites to them, and keep `cn` inside code that
uses `/primitives`. Neither entry is part of the npm package or the Workbench page runtime.

## Start in the shared UI package

Before adding or changing a control on one of these surfaces, inspect `packages/ui/src/index.ts`,
`packages/ui/src/site.ts` and the relevant component under `packages/ui/src/components/`. Reuse its component, hook or class helper. When it
lacks the behavior needed by the app, extend that shared component and update its callers. A
reusable interaction or visual rule belongs in `packages/ui`; each host supplies domain data,
routing, translated labels, preference persistence and actions. Do not copy a shared control into a feature or patch its defaults in
a host's stylesheet.

Extract a common component or hook when the same interaction appears in multiple places. Keep the
abstraction at the concrete behavior being shared; a one-off business rule stays with its feature.
During review, check for duplicated markup, page-local overrides and call sites that bypass the
shared component. Verify the shared change in the gallery and in a representative host surface.

### Rounded surfaces and state fills

Put a control’s background, hover, selected and border on the same element when possible. Its
border radius then paints every state, including a theme’s asymmetric or square corners.

- For a flush card of rows, use `Card padding="none"`. For another closed frame with an
  edge-to-edge header, image, progress fill or moving knob, put `data-clip-surface=""` on the
  element that actually draws the rounded edge. Its `overflow: hidden` establishes a scroll
  container. If a descendant sticks to an outer scrollport, contain the paint on a separate
  layer alongside the sticky content. Keep the existing scrolling element in charge of overflow.
- When a region has an overhanging handle, focus indicator or menu, leave that region open.
  A full-size decorative layer directly inside it can use `rounded-[inherit]` for its own
  background or inset ring. Give that layer `data-clip-surface=""` if its own children also paint.
  The same rule applies to a full-size pseudo-element (`border-radius: inherit`). An inset
  decoration with a different size can have its own shape inside the clipped fill.
- Check the first and last row on hover/selection, the corners during motion, and keyboard
  focus outside the edge. The gallery’s rounded-surface browser test uses contrasting paint and
  a visible-overflow host so a second clipping ancestor cannot hide a regression.

### Landing, docs and gallery chrome

Use `@prismshadow/penguin-ui/site` for the shared `SiteHeader`, `SiteNavLinks`,
`SiteLanguageMenu`, `SiteThemeToggle`, `SiteGitHubLink` and site icons, and for what the sites'
pages share: `SiteFooter`, `SiteCodeCard`, `SiteCopyButton`, `SitePill`, `SiteMarkdown` (article
prose with `SiteCodeBlock` and `SiteCodeTabs`; the docs pass `SITE_DOC_REMARK_PLUGINS` and every
site passes `highlightSiteCode`), `SiteToc` with `useActiveTocEntry`, `SiteSidebarNav`,
`SiteSearchDialog`, `SiteExternalLink`, the preference providers (`SiteThemeProvider`,
`SiteLocaleProvider`, the shared `penguin-site.*` keys) and `useRouteScroll`. Import
`@prismshadow/penguin-ui/site.css` for their scoped appearance and shared cursors; a site's
Tailwind entry also imports `site-page.css` (the `dark` variant, the brand scale, the neutral dark
ramp, body defaults). This entry is independent of the app renderer and full theme; public sites
do not need the app's bundled fonts just to render a page, nor the theme icon sets: a site control
draws line icons (`site-icons`, `CheckLineIcon`) and builds menu rows with `MenuRow`, never
`GlyphIcon`, `MenuItem` or a mark drawn in every set, any of which carries the sets into the
landing and docs bundles. Their wrappers only adapt routes, labels, content and preferences. Do
not restore copied navbar markup, language-menu event handlers, theme cycles, footers, copy
buttons or Markdown typography in a site package.

A site component is held to the package's de-slop rules like any other: its look lives in
`site-content.css` or `site-prose.css` on the `--site-*` palette (Tailwind's values, the neutral
dark ramp), never as palette utilities, `dark:` variants or literal font sizes in its markup.

Public-site controls keep their fixed visual identity through the gallery's theme changes.
Their shared recipes live in `packages/ui/src/site.css`; landing content, marketing sections and
docs prose retain their own layout. Reuse app primitives underneath (the language picker uses
`Dropdown` and `Menu`/`MenuRow` with `role="menuitemradio"` and `CheckLineIcon`, mobile disclosure
uses `Fold`). Native title hints remain allowed on this public-site chrome, which does not mount
the app's `TooltipLayer`. The app conventions below still apply to app-themed controls and previews.

### Cursors belong to the control

`packages/ui/src/cursors.css`, imported by both `theme.css` and `site.css`, owns the arrow cursor for buttons, tabs, menus, option and tree rows,
labels and form selectors. `NavRow` and `RailItem` also keep the arrow when rendered through a
router link. Public-site navigation uses the same arrow policy. Use hover ink or fill to signal these controls; do not add `cursor-pointer` merely
because something is clickable. Content links and `Button variant="link"` keep the hand. Text
entry, drag, resize, zoom and disabled controls keep their operation-specific cursors. Custom
interactive cards and table rows use their shared UI component's cursor behavior.

## Status colour: pick a tone, never a palette class

A status colour is a tone, chosen by **meaning**. The package's components take one by name
(`Pill`, `Badge`, `NoticeStrip`), and `packages/web/src/lib/tone.ts` spells the same six for what a
plugin draws over a page (`toneInk`, `toneSurface` and `toneDot` from `@prismshadow/penguin-web-plugin`):

| tone | meaning | when |
| --- | --- | --- |
| `busy` | executing right now | spinners, live titles, running dots |
| `attention` | unfinished — waiting on time, a queue, or the user | hourglass glyphs, pending-approval marks, near-limit rings, warning strips |
| `success` | finished well, healthy | completed badges |
| `link` | a live connection held right now — in contact, not a verdict | connected machines, a live link |
| `danger` | failed, destructive, over a limit | errors, delete affordances |
| `muted` | settled; the mark should recede | a done row's glyph |

Three maps, by the shape of the thing being coloured: `toneInk` (a glyph or a line of status text),
`toneSurface` (a tinted pill with its own text — badges), `toneDot` (the 6px state dots). A
notice that owns a row is the shared UI package's `NoticeStrip`, which takes the package's tone
names (`busy` → `success`, `link` → `info`, `muted` → `neutral`); toasts render through it.

Rules:

- **Two states may share a tone.** `busy` and `success` resolve to the same emerald on purpose. A
  tone says what a mark *means*, not which state it belongs to. Where two states share a tone,
  separate them by **shape and motion** — that is what the session list's turning hourglass and
  squeezing compress mark do, and it is legible to a reader who cannot separate hues.
- **Never make colour the only carrier.** Every status mark also names its state in an accessible
  name or in adjacent text.
- **No coloured dot carries a status on its own** (owner, 2026-10-15: 「不要用意义不明的颜色点」,
  after the Machines page's blue dot). A dot whose meaning lives only in its hue and a hover is a
  mark the reader has to decode. A state is a **labelled pill** — `Pill` in the state's tone, its
  word on screen and no glyph, the reason on the pill's `tooltip` (`MachineStatusPill` is the
  pattern) — or, where a row has no room for a word, an **icon** whose shape says the state and
  whose tooltip and `aria-label` name it. A dot stays only as decoration beside words that already
  say the state, or as a pulse on something live.
- **One shape for every short label on a row** (owner, 2026-10-15: 「运行中胶囊和本服务端统一一下，用
  ui 库抽象」). A state, a kind or a fact beside a name ("Running", "this server", "v0.2.16",
  "vision", "CLI") is a `Pill`: the badge at its small size in its soft weight, words only, with
  only the tone to choose. Two labels side by side never differ in height, padding, radius, type
  or border. Reach for `Badge` itself only for what is not a row label: a count, an outline or
  solid weight a design asks for, a superscript mark.
- **Contrast is measured, not assumed.** `packages/ui/test/contrast.test.ts` measures the tones in
  every theme pack, light and dark. A graphical mark needs 3:1, and `muted` (the package's `neutral`) is
  the one tone allowed below it because its meaning is always already in text.
- **What is out of scope**, and must not be folded in: categorical palettes where colour is an
  identity rather than a judgement (the kinds of a chart, the timeline phase bars); the terminal's
  chrome, which resolves light/dark in JS because a subtree cannot opt out of the `dark:` variant
  (`library/terminal/src/web/terminal-appearance.ts`); secondary body text, which is typography; a
  background-only wash on a card section; and hover-only variants, since a tone token is the
  resting ink.

## Icons

These are the package's icons, for the sites, the gallery and Workbench pages. A Web App screen uses
Lucide, Kubai and the kit's `AppIcon` (`packages/kit/DESIGN.md`, Iconography); what it shares with
this section is the app artwork below.

One renderer: `GlyphIcon` from `@prismshadow/penguin-ui`. A 24×24 path stroked at the theme's
`--ui-icon-stroke` (1.7 in Primer), `stroke="currentColor"`, `fill="none"` (or `filled` for an "on"
state); pass `decor="nav|group|menu|empty"` only where a label beside it already says what it says.
Do not hand-write an `<svg>` or a `const *_ICON = "M…"` for a line icon — the paths live in one
registry, `ICONS` (`packages/ui/src/components/icons/icons.ts`), keyed by the drawing (`robot`,
`alarmClock`). A new glyph is a registry entry; `packages/web/test/icon-registry.test.ts` holds
every feature file to the registry, and its `ALLOWLIST` is empty and stays empty.

**A glyph says what the state means, not a metaphor that happens to fit.** "Keep this out of the
fold" is a favorite: `ICONS.star`, outline when off, `filled` when on (nav entries and model groups,
owner 2026-10-03, after a lock read as permission or secrecy). A pin is a Session pinned to the top
of its list. A lock means access or secrecy and nothing else. A new glyph needs an entry in every
theme's set — the line path, an Octicon, a 16×16 pixel grid and a duotone tint — and `filled`
reads each set's filled table, so one key covers both states.

**Never render a letter monogram as an icon or an avatar; use the default glyph for that kind.**
A first letter on a coloured shape is the fallback this product does not use (owner 2026-12-08).
An app, plugin app or workbench with no artwork of its own wears the default app icon
(`DEFAULT_APP_ART`, its line glyph `DEFAULT_APP_GLYPH`) in its surface's form — the App Center
tile and the sidebar's disc on the white tile (`DEFAULT_APP_HUE`), an app's window (a blue
frame, a white pane holding a pale sidebar and a yellow card; line glyph `ICONS.appLayout`) — a wide
light pane, so it never reads as the App Center's four tiles or the terminal's dark screen, even at
20px in grey — bare elsewhere; `AppTileIcon`, `AppFaviconIcon` and `AppGlyphIcon` draw it
when `art` / `glyph` is left out. A person is `UserAvatar`'s person glyph disc, an Agent its mascot (`AgentAvatar`), a
user-defined provider group the cube on its hashed tint (`ProviderLogo`), a website the glyph of
what it is for. An uploaded picture, where one exists, stays. Where several of a kind stand side
by side, the name beside or over each tells them apart — never a letter.

**App icons are full colour, phone style, and their colours are their own.** After iOS and
ColorOS 17 (owner 2026-12-09: "色调太单一了…像iOS一样的图标风格…更加精致"), about half the apps
sit on a saturated tile with a white object and half on the white tile with a vivid object. The
colours come from one fixed palette, `app-art-palette.ts` — ten pigment ramps of six tones and ten
tiles (white, graphite and eight saturated hues) — and are the same in every theme and mode, like a
phone app's icon; the theme gives only the corner and the shadow the icon casts on the page
(`--ui-app-tile-shadow` / `-sm`). This is the one approved gradient exception (deslop rule 20 lists
the palette as a hex home); never read a theme token for an icon's colour.

**Each app is one drawing, designed on its own.** An `AppArt`
(`packages/ui/src/components/icons/app-tile-icon/`) names its tile and its main pigment and stacks
path layers on a 48-unit grid: one crafted object, large and centred, two or three tones of one or
two hues plus at most one small accent, lit from the top. A layer names its paint — one colour, a
top-to-bottom pair or a `{ radial }` pair for a sphere (helpers in `art-paints.ts`: `lit`, `deep`,
`pale`, `porcelain`, `gloss`) — and may bleed to the tile's edge. No stroke under 2 units; one
metaphor per app; silhouettes stay apart at 16–20 px and in greyscale. The tile (`AppTileIcon`, the
object casting a soft shadow in the tile's shade from 28 px up) and the sidebar disc
(`AppFaviconIcon`, compact: `fine` layers drop out, or the artwork's own bolder `mark` where it
would still blur at 14 px) draw the same artwork; every other surface draws its line glyph
(`art.glyph`, or a system app's contribution glyph). A plugin without a screenshot cover wears the
same icon, large on a field tinted with its hue (`Cover`'s `art`). The artwork lives in one
registry, `app-art-registry.ts` — `APP_ART` by app id, `PLUGIN_ART` by our plugin's short name. A new app or plugin of ours gets a drawing there with a
one-line brief above it; check it on the gallery's contact sheet (Foundations › Icons) at every
size, in all three forms, light and dark, and the greyscale row. A third party's app or plugin
gets no drawing: a monochrome SVG icon (`tint`) is its mark in white on a saturated tile picked
from its id by a stable hash (`markTileOf`), anything else wears the default.

**In the Web App the same drawings are the kit's `AppIcon`.** The registry above stays
the one source; `pnpm --filter @prismshadow/penguin-kit gen:app-icons` writes each drawing as static
SVG files (`packages/kit/src/assets/app-icons/`: a tile form and a small form, plus the mark tiles),
which `AppIcon` loads with an `<img>` on first use, so the art never enters the kit's JavaScript
(kit `test` fails on stale files). Draw an app with `<AppIcon app={appId} />` (main's app ids:
`terminal`, `models`, `<plugin>/<workbench>`) or `<AppIcon plugin={packageName} />`; a third
party's Lucide or monochrome mark is `mark` + `hue`, its colour picture `image`. In the Web App every
App Center surface goes through `TileIcon` (`library/workbench/src/web/app-center/app-icon-of.tsx`
maps an entry to its app id and fallbacks). A grid of places to open (the App Center, the dock's start
page) is the kit's `DestinationGrid`. The sidebar's destinations keep Kubai's colour style and its
controls Kubai's line style; an app is its `AppIcon` wherever it appears.

Two marks deliberately live off that grid, because a two-stroke mark aliases when its grid and its
render size disagree: `ChevronDown` (12×12, stroke 1.5) and `CloseIcon` (14×14, stroke 1.5). Charts,
sparklines, the topology view, the ring gauges and the login background draw their own geometry and
are outside the family entirely.

Sizes come from `ICON_SIZE` (`packages/ui/src/icon-scale.ts`), named by role, not by number —
`rowMark` 12, `inlineGlyph` 13, `rowLead` 14, `iconButton` / `groupHeaderGlyph` 15,
`navRow` / `groupHeaderAction` 16, `groupHeaderAvatar` / `sectionMark` 18, `siteTile` 24, `launcherBall` 22 /
`launcherEntry` 19 / `launcherDismiss` 10 / `launcherHandle` 12, `chevron` 14 / `chevronDense` 12,
`caret` 12 / `caretDense` 10. Pick the rung whose role matches; if none does, the honest move is to
add a rung with a sentence saying what it is for, not to type a bare number. An avatar sits one
rung above a line glyph in the same slot, because a tile fills its box and a glyph only draws
inside it.

Gaps come from `ICON_GAP` in the same module and track text size: `tight` (`gap-1`) for a glyph
welded to a number, `row` (`gap-1.5`) for a list row, `menu` (`gap-2`) for menu/nav rows and
banners, `card` (`gap-3`) for a card row led by an avatar.

`packages/web/test/icon-scale.test.ts` fails on a stroke weight outside the chosen set and on a second copy of
the caret, the close cross or the collapse chevron.

## Control sizes

The package's scale. The kit sizes its own controls (24, 28, 32 and 36px), so none of this applies to
a Web App screen.

One record: `sizeTextClass` in the UI package's `components/forms/input/input.tsx`. Two rungs —
`sm` is `text-xs`, `base` is `text-base` — and `sizeClass` pairs each with its padding. `Select`'s
menu rows, `OptionMenu`'s row titles, `Textarea` and `FormPicker` all read it, so a rung moves the
whole family at once.

The rungs are **relative, not the pixel values their names suggest**. `TEXT_SIZE_PX` (in
`@prismshadow/penguin-ui/boot`, applied before first paint and by `theme.tsx`) sets the root font
size in five tiers — 14/15/16/18/20px, default `m` at 16px — and `theme.css` bridges `--text-xs`
and `--text-sm` to the theme's own small and body sizes, so `text-xs` is 12–13px at the default
tier rather than a fixed px, and every rung tracks the user's setting.

**A call site passes `size`; it never spells a `text-*` class.** The caller's class and the
component's own rung are both single-class font-size utilities of equal specificity, so which one
wins depends on the order the CSS was generated in, not the order of classes in the string: the
built sheet emits `.text-base` before `.text-sm` before `.text-xs`, so a caller's `text-sm` silently
loses to an `sm` control's `text-xs`, and a bracket value beats all three. (`input.tsx`'s
`errorClass` meets the same hazard on the border and the focus ring and forces past it with `!`. A
font size has a `size` prop instead, so it does not need to.)

**No `text-[Npx]` on a control**: fixed px opts it out of the user's font-size setting altogether.
There is no exception: an `OptionMenu` row's description at the `sm` tier shares the `text-xs` rung
with its title (there is no rung below it) and stands apart by its muted ink (`rowDescClass`).

A form field takes `sm`: dense forms, dialogs and filter bars.
`base` is for a standalone page holding two controls and nothing else, and is **passed by name**.
Every control defaults to `sm` so a forgotten prop lands where its neighbours already are (the old
`base` default put it at the roomiest rung in the densest place), but **name the rung anyway**:
the default is the safety net, not the habit. The two full-height typing
surfaces, the package's composer and its file editor, are outside the family entirely.

**A toolbar is one height.** `Button`'s `sm` and `base` rungs are the controls' own heights, so a
search box, a `Select` and a button of one rung line up. A choice in a toolbar is the package's
`Select` at that rung, never a button dressed as a select with a fixed `h-*`: one with `h-8` stood
about 5px above the controls beside it.

**A button takes the rung of whatever it stands beside.** `Button` defaults to `md`
(`text-sm px-3 py-1.5`), the page rung, and that is for an action standing on its own, such as an
empty state's. Wherever a button sits next to form
controls it takes theirs — `sm`:

- a `Modal` footer, on every button, as `ConfirmModal` always did. `Modal` owns the footer's wrapper
  but not the buttons inside it, so this cannot be set in one place.
- a dialog *body*, next to the fields it belongs with.
- a page header's toolbar that also holds a search box. A `md` button beside a `sm` box reads as a
  mistake rather than as emphasis.

`packages/web/test/control-size.test.ts` parses the JSX and fails, naming file and line, on a
font-size class in a `className` passed to the package's `Input` / `Textarea` / `Select` /
`OptionMenu` / `PasswordInput` / `FormPicker`, on a `Modal` footer Button that does not ask for `sm`,
and on a font size spelled in a control module outside the two records. It skips every control
imported from the kit.

## A button keeps its label on one line

This is the package's `Button`. The kit's does the opposite: it stops at its container's width and its
label wraps there (`packages/kit/DESIGN.md`, Long content).

A button's label never wraps and is never truncated. A squeezed button breaks a CJK label between
any two characters, down to one character a line, which reads as broken rather than as tight.
`Button`, `buttonClass` and `Segmented`'s options carry `whitespace-nowrap` in their base, and
`Segmented`'s columns are a bare `1fr` (`minmax(auto, 1fr)`; Tailwind's `grid-cols-N` is
`minmax(0, 1fr)`, which lets a column squeeze its label). A hand-rolled `<button>` with a text
label carries `whitespace-nowrap` itself.

Nowrap moves the pressure to the row: a button that cannot shrink pushes against its neighbours.
The layout around it makes the room, chosen per site:

- **the row wraps** — `flex-wrap` with a gap: the `Modal` foot, `ConfirmModal`, `CreateButtons`
  do, and so does a settings row's control group that can run out of room at phone width (a wrapped
  line keeps `justify-end`);
- **the text beside it shrinks** — `min-w-0` + `truncate` on a name or a status sentence, or prose
  that wraps;
- **the button is `shrink-0`** where its neighbour can give;
- **the column widens** — fewer columns once the column itself is too narrow: a container query
  (`@container` around the grid, `@xl:grid-cols-4` on it) or
  `repeat(auto-fit, minmax(min(100%, 12rem), 1fr))`. Measure the column, not the viewport: the
  sidebar and the reader's text size both take from it.

Never let a button overflow its container or scroll the page sideways, and never truncate the
label instead. A width passed to `Input` or `Select` through `className` loses to the control's own
`w-full` (the built sheet emits `.w-full` after `.w-44`), and a full-width field beside a button is
what squeezes it: put the width on a box around the field.

**A row's text gives way; its actions never do.** Items with actions are `ListRow` rows: text
`min-w-0` + `truncate` (whole on hover, no attribute), actions keep their width and wrap under the
text, never clipped. A box that sizes to its content (a grid's `auto` column, a fold body) holds
its child with `min-w-0`, or one long line widens every row past the card (ui-gallery `test:e2e`).

The trap is a `Segmented` with long labels in a `PrefRow`: the row's control column is
`minmax(0, max-content)` and its slot is `justify-end`, so a control that no longer fits overflows
leftward over the row's label instead of wrapping. Keep such labels short, or give the options a
`shortLabel` for phone width (the full label stays the option's name).

Check a change at 390 and 1024 px with the XL text size (`penguin.textSize` = `xl`), in both
languages — that is where a row runs out of room first.

## Hover hints: `data-tooltip` and `TooltipLayer`

When a mark gets a hint, and when it must not, is in
[explanatory-text.md](explanatory-text.md#tooltips-when-a-mark-gets-one). The package shows them
like this:

- An element carries its hint in `data-tooltip`; `TooltipLayer` draws it on hover and on focus. It
  shows only where its words are not on screen (`hintAllowedFor` in
  `packages/ui/src/components/overlays/tooltip/tooltip.tsx`): an icon-only control, a wordless mark,
  an input, or text that is cut off. An SVG's own text and anything `aria-hidden` don't count as
  words, so a letter or a count drawn as an icon sits in an `aria-hidden` span.
- A hint that says what the screen does not is marked, and then shows over visible text:
  `data-tooltip-extra`, `<Tooltip extra>`, or the `tooltipExtra` / `titleExtra` prop of a component
  that takes its hint as a prop. Mark a conditional hint conditionally
  (`data-tooltip-extra={!folder}`; `"false"` reads as unmarked).
- A line shortened by `truncate` or a line clamp needs no attribute: `TooltipLayer` shows its whole
  text. A subtree that decides its own hint opts out with `data-tooltip-owned`.
- A "?" (`InfoPopover`) takes its behaviour from `useHoverDisclosure`, with `HOVER_OPEN_DELAY_MS` as
  the one hover timing. `Field` splits its title from its `<label>` when it has `info`, because a
  `<button>` inside a `<label>` would take the label for itself; `packages/ui/test/field.test.ts`
  guards that.
- The shared toggle rows are `ToggleRow` (`info` is the "?", `status` the visible line) and
  `MenuToggleRow` for a menu panel's footer. Neither has a `hint` or `description` prop.

The public sites don't mount `TooltipLayer`; native `title` hints are allowed on their chrome.

## Motion: what opens folds, what resizes moves

The package's motion. A Web App screen takes its motion from the kit's components and utilities
(`packages/kit/DESIGN.md`, Motion); the owner's rules below hold there too.

Components declare motion; the theme times it. Never write a duration, an easing or a keyframe in
a component — put `data-presence` / `data-reveal` / `data-layout-motion` on the element and let
`theme.css` and the theme's tokens decide (Frost long and soft, Primer short, Console in steps,
Doodle 320 ms with a springy enter curve; reduced motion instant). Three rules the owner has had
to repeat:

- **Every disclosure body folds through `Fold`, the inner ones too.** A work group folding while the
  tool call, thinking step or settings section inside it snaps open (`{open && <div>…}`) reads as
  half a job (owner, 2026-10-03: "只有外层的有动画，里面还是没有"). `DisclosureRow`, nav and session
  groups all fold through `Fold`; `CollapsibleSection` draws the same grid fold itself; a new
  collapsible uses `Fold` from day one.
  A body that mounts open does not tween (a page load moves nothing), and content growing inside an
  open fold is not a transition.
- **A surface that changes size or place moves through the theme's layout motion**, with its content
  laid out at the destination size from the first frame (the dock's `contentSize`, the fullscreen
  box's anchored inner wrapper): text does not rewrap and xterm does not refit on every frame.
- **Maximize is the end of the resize range, inside the surface's own region.** The dock's full
  screen covers its row (or grows up to the toolbar), keeps the toolbar with the title and
  statistics, leaves the navigation column alone (it folds itself), and is reached by its header
  toggle or by dragging past the maximum; dragging back snaps out. No second, floating way out next
  to an in-place toggle (owner, 2026-10-03, three rounds on #961).

Check motion in motion. A resting screenshot proves nothing about a fold: slow every transition
with CDP (`Animation.enable` + `Animation.setPlaybackRate` 0.1) or pause and seek
`document.getAnimations()`, and look at the frames in between in every built-in theme pack (all
four) — and walk the interaction states a resting shot never shows (drag previews, hover hand-offs
between a badge and a toggle, nested radii, an edge painted over by a neighbour), zoomed 3–4×.

## Gradients: only where they have a job

A gradient carries the data's shape, a state transition, or — deliberately, and once — the one
emphasis a surface carries; it is never atmosphere, a glow or a wash behind content (owner,
2026-10-11: "UI 里面使用渐变一定要保持克制"). A surface that must stand apart does it with a flat
token fill and its rule — Frost's navigation column is a light fill over one flat field, with no
wash. The ones the owner has decided, each with its job:

- the running step's label sweep (`ui-activity`, Frost): the one signal that a step is in progress;
- the streaming reply's veil (`ui-stream`, Frost): the newest lines are the faintest;
- a chart area's fade towards its baseline (`ui-chart`, a mask): the data's shape;
- the brand name in the models page's TokenDance banner: a deliberate emphasis on the sponsor's name,
  the one emphasis the banner carries (owner, 2026-10-12: "这个是着重的"). It was a sweep across the
  name (`.banner-shimmer`, gone from the code); on the kit the name is set in medium weight and
  nothing moves. An emphasis is allowed only like this: asked for, one word, one surface, nothing
  else moving beside it;
- an app icon's tile (`appTileMaterial`, the App Center tile and the sidebar's disc): a soft
  top-to-bottom light falloff that makes the tile read as a material (owner, 2026-12-08), kept to
  that one component.

Rule 18 of the de-slop guard (`packages/ui/src/testing/deslop.ts`) fails a gradient in any other
hook recipe, as a background or a mask. A gradient in app CSS outside a hook is review: name its job
in the PR, or leave it out. Product logos keep their own artwork.

## Popups: portal, do not absolutely position

The kit's menus, popovers and dialogs do this by themselves. On the package:

Anything that overlays — a menu, a picker, an info popover — uses `usePortalPanel`
(`@prismshadow/penguin-ui`) and `createPortal` to `document.body`, positioned `fixed`
against viewport coordinates. An in-place absolute panel is a DOM descendant of its trigger, so any
ancestor with `overflow-x-auto` clips it vertically (the CSS spec forces the visible axis to `auto`
when the other is not visible), and auditing every call site's ancestor chain is not a plan.

Three behaviours there are load-bearing:

- **Esc uses capture and stops propagation.** `Modal` listens during the window bubble phase and
  registers earlier, so without stopping propagation one Esc would close the panel *and* the dialog.
- **Scroll uses capture**, because scroll does not bubble; the panel closes the moment its position
  would go stale rather than floating out of place. Its own internal scroll is exempted.
- **`z-popover`**, above a dialog's `z-modal`: a portaled node sits in the root stacking context
  and may be opened from inside a dialog. A dialog opened from inside a popover therefore lands
  under it: close the popover first.

Modals, drawers, sheets, the lightbox and `Dropdown` additionally register in the Esc-layer stack
(the UI package's `esc-layers.ts`: `useEscLayer`, or `pushEscLayer` / `isTopEscLayer`), so Escape
only acts on the topmost layer. A portal panel does not need to — capture plus `stopPropagation`
already gets there first.

A menu's rows are the package's Menu family, never a hand-built row: `Menu` (the list, `role="menu"`,
density `md` for account and project menus, `sm` for a row's overflow and context menus) holding
`MenuItem` (glyph, label, description, trailing note, `danger`, `checked`, `href`),
`MenuRadioItem`, `MenuSeparator` and `MenuLabel`. The panel around them stays a `Dropdown`. A row
outside a `Menu` is a plain button, for a panel that mixes rows with a search box or a listbox.

## Attachments

An image or a file attached to a message is the package's `AttachmentImage` / `AttachmentFile` in an
`AttachmentList` (the kit's `Attachment` in the Web App), never a hand-built thumbnail or a chip. An
image box takes a box radius (`rounded-md`), never `rounded-control`: Frost's controls are pills at
9999px, and that radius on a box that is not square draws a stadium (owner, 2026-10-17:
「图片传上去不知道为啥变成椭圆了」). The gallery's attachments board and its browser spec
(`packages/ui-gallery/e2e/attachments.spec.mjs`) hold the shapes.
