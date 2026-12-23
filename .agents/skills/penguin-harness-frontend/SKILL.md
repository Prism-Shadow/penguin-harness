---
name: penguin-harness-frontend
description: >-
  Use when changing PenguinHarness frontend code: the Web App (packages/web), landing
  page (packages/landing), docs (packages/docs), component gallery (packages/ui-gallery),
  or shared UI package (packages/ui). Always inspect, reuse and extend shared UI first.
  Covers control behavior and cursors, theme tokens, icons, settings commits,
  bilingual copy, popups, layout, motion, gradients, navigation and responsive forms,
  and the mandatory real-browser review of every UI change before it is reported.
---

# Frontend conventions

`packages/web` is React 19 + Vite + Tailwind CSS 4, with no `cn`/`clsx`, no `tailwind-merge`, and no
variants library. Classes are composed with template literals, and a component's variants are a
`Record<Key, string>` next to it (`button.tsx`'s `VARIANT`, `input.tsx`'s `sizeClass`). Match
that shape; do not introduce a styling dependency.

Existing code imports from the package's root entry, `@prismshadow/penguin-ui`. New code may
instead use the two additive entries: `@prismshadow/penguin-ui/primitives` (shadcn/ui-shaped
compound components such as `Dialog` + `DialogContent` + `DialogHeader`, `AlertDialog*`,
`DropdownMenu*`, `Alert*`, `Card*`, `Tabs*`, `Table*`, and the dependency-free `cn`) and
`@prismshadow/penguin-ui/icons` (named icons over `ICONS`, such as `PlusIcon`). They render the same
components, so do not migrate existing call sites to them, and keep `cn` inside code that uses
`/primitives`. Neither entry is part of the npm package or the Workbench page runtime.

This file records the decisions that already exist so they are not re-litigated per PR. Read
`penguin-harness-dev` for the repo-wide contract (verification chain, changelog, two-repo layout).

**Every UI change ends with a real-browser review**: push the PR, shoot the changed pages on vps4
across widths, DPR, light and dark, two or more theme packs, zh and en, look at every shot
yourself, measure each changed control against its nearest sibling page, fix and re-shoot, then
report with the before and after paths in the PR. `reference/ui-review.md` has the process, the
checklist and the failures that made it mandatory. Passing tests are not a UI review.

## Start in the shared UI package

Before adding or changing a control on any frontend, inspect `packages/ui/src/index.ts`,
`packages/ui/src/site.ts` and the relevant component under `packages/ui/src/components/`. Reuse its component, hook or class helper. When it
lacks the behavior needed by the app, extend that shared component and update its callers. A
reusable interaction or visual rule belongs in `packages/ui`; each host supplies domain data,
routing, translated labels, preference persistence and actions. Do not copy a shared control into a feature or patch its defaults in
`packages/web/src/styles.css`.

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

`src/lib/tone.ts` is the only place a status colour is spelled. Six tones, chosen by **meaning**:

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
- **Contrast is measured, not assumed.** The ratios in `tone.ts` are WCAG 2.x against the four
  surfaces marks actually sit on — white and gray-50 in light, and the values Primer
  *overrides* for dark (`packages/ui/src/themes/github/tokens.css`: gray-950 is `#121212`, gray-900 is
  `#1a1a1a`, not Tailwind's stock values). Recompute if you change a tone; a graphical mark needs 3:1, and `muted` is the one tone
  allowed below it because its meaning is always already in text.
- **What is out of scope**, and must not be folded in: categorical palettes where colour is an
  identity rather than a judgement (`category-colors.ts`, `token-colors.ts`, the timeline phase
  bars, per-skill avatar tints); the terminal's chrome, which resolves light/dark in JS because a
  subtree cannot opt out of the `dark:` variant (`terminal-appearance.ts` carries its own
  `success`/`attention`/`danger`); secondary body text, which is typography; a background-only wash
  on a card section; and hover-only variants, since a tone token is the resting ink.

## Explanatory text: semantics disclose, formatting stays

Two kinds of prose, and the split decides *whether* it is disclosed.

- **Semantics** — what a section is, what a field means, what it affects, when a change takes
  effect. Read once, then in the way forever. It is disclosed on request.
- **Formatting** — the shape the value must take: "one `KEY=value` per line", "one argument per
  line", "leave empty for unlimited", allowed characters, a `k`/`m` suffix. Read *while typing*.
  It stays on screen, in the field's `hint`. Hiding it turns a glance into a click and raises the
  error rate.

A string that mixes both is a string that should be split, not a judgement call. When you cannot
split it, keep it visible — a visible sentence is never a bug, a hidden format rule is.

One exception: a rule the control already enforces or already shows goes behind the "?". The
Profile nickname's "1–32 characters, blank clears" is the case. `maxLength` stops the 33rd
character, and the placeholder says what blank means, so a visible line would only repeat them
(user decision, 2026-10-03).

Already-disclosed text does not move: `title=` tooltips, the descriptions of a picker's *choices*
(`OptionMenu` rows), confirm dialog bodies (the dialog *is* the disclosure), toasts, and empty
states. A toggle is not a choice in a picker; the next section overrides this list for it.

### A toggle explains itself behind its "?"

Owner, 2026-12-16, on the composer's "Upload original images" row: 「这个文字应该收到问号里面啊,不能放外面,
这种问题最好每次都ci检查一下」. A switch's or a checkbox's explanation — what it means, what it
changes, when it applies — goes behind the circled "?" beside its name, never on screen under it,
in a menu as much as on a settings page. A toggle has no value to type, so the formatting rule
above never keeps a line visible for it. The one line a toggle row may show is its **status**: its
current condition (why it is held, what it is using now) or a caution (beta, security).

The shared rows make that the only shape on offer, at the type level:

- `ToggleRow` (`packages/ui/src/components/forms/toggle-row/`): `info` is the "?", `status` the
  visible line. There is no `hint` or `description` prop.
- `MenuToggleRow` (`components/chat/menu-select/menu-toggle-row.tsx`): a setting in a menu panel's
  footer (the composer's "+" menu) — glyph, name, "?", switch. It takes `info` and nothing visible.
- `SettingRow`'s `description` is for an action row; a row holding a switch passes `info`.
- A plugin manifest's `hint` on a boolean field joins its description behind the "?".

**The Settings route is the one exception** (owner, 2026-12-22, on the reference with icon rows:
「设置的说明放进行里」). On `/settings/…` every row of an InsetGroup card — `SettingsRow`,
`SettingsSwitchRow`, `SettingsSelectRow`, `SettingsLinkRow` in `library/setting`'s settings-kit, a
schema field of a plugin page, and a plugin web half's own rows (`browser-kit.tsx`) — shows what the
setting means as the row's `description`, directly under its name, switches included; its
current condition is the separate `status` line. There is no "?" on those rows and no footnote
carrying a row's meaning; `InsetGroupFootnote` is only for a note on the card as a whole. Every
other surface keeps the rule above.

`packages/web/test/toggle-explanation.test.ts` holds the way around them. It parses the JSX of the
app, the UI package, every library and plugin web half and the gallery, and fails, naming file and
line, on a `<Switch>` set by hand beside its name (inside a `<label>`, or among other elements in
its row) outside the shared rows; on a `SettingRow` with a `description` or a `PrefRow` with a
`hint` that holds a switch or a checkbox; and on a `<Checkbox>` with a `hint`. A hand-built switch
that truly cannot be a shared row, or a checkbox whose hint is a dialog's consequence line, gets a
line in `TITLED_BY_HAND` / `HINTED_CHECKBOXES` there with its reason, in review.

### Placeholders: what blank does, or what to do

A placeholder says what happens if the field is left as it is, or the next step to take (owner,
2026-10-24): 「留空则使用环境变量 DEEPSEEK_API_KEY」 says what blank does, 「请填写 API key」 what
to do, 「留空使用默认 base URL」 both. A field whose blank state means something, or that must be
filled, never has an empty placeholder. No bare status word (「未设置」) and no value dump
(「默认发往 <url>」): the placeholder speaks to the reader's next move, not to the configuration.
A required field with a stored value shows the value itself; the placeholder covers the empty
state only.

### Tooltips: when a mark gets one

A hover hint shows where its words are not on screen (`hintAllowedFor` in the UI package's
tooltip.tsx): an icon-only control, a wordless mark, an input, or text that is cut off. Text that
is not read as words does not count — an SVG's own text (an avatar's initial) and anything
`aria-hidden` — so a letter or a count drawn as an icon (the find bar's `Aa`, a corner count) sits
in an `aria-hidden` span while the control keeps its name in `aria-label` or `sr-only` text. Three
glyphs are read without one — the circled "?" beside a title (`InfoPopover`, whose hover opens
the explanation itself), a close or clear ×
beside the thing it dismisses, and a fold chevron under the rows it folds — so they carry no
`data-tooltip` unless the hint says something the glyph cannot: a shortcut ("Close (Esc)"), a
consequence ("Kill this terminal"), the subject when it is not beside it. That is why `DockTabs`'
close × keeps its hint (the shortcut; on a terminal tab, the consequence) while the password
banner's × and a browser tab's × have none. Either way the mark keeps its `aria-label`; that name
is for assistive technology, not a panel. A hint on text that may truncate shows that text whole
(plus an id when one helps), never the verb of the click — the underline already says it opens.

**No ellipsis hides text for good** (owner, 2026-10-12: "缩略的路径或者文字…至少 hover 可以显示"). A
line shortened by `truncate` or a line clamp needs no attribute: when it is actually cut off and
nothing around it carries a `data-tooltip`, `TooltipLayer` shows its whole text on hover or
focus (the code panel for a monospace line), and a pointer resting on a row control picks the
row's first cut-off line. Write a `data-tooltip` only when the hint should say more than the line
itself. A subtree that decides its own hint opts out with `data-tooltip-owned` — `<Tooltip>`'s
wrapper does, and so does a title while it scrolls its tail into view (`Truncated`). A value the
code shortens before it reaches the DOM (a basename, `…/parent/file`, a short id) is not covered
by this — its whole form is not on the page — so it carries the full value as a marked hint.

**A hint that says what the screen does not is marked, and then shows over visible text** (owner,
2026-10-12): `data-tooltip-extra`, `<Tooltip extra>`, or the `tooltipExtra` / `titleExtra` prop of
a component that takes its hint as a prop (`NavRow`, `Chip`, `FormPickerTrigger`; a `Badge`'s
`tooltip` is always one). Mark only what is not on screen: what a click does or discards ("the
captured output is discarded too"), why a control is disabled, a keyboard shortcut ("New chat
(⌘N)"), the full value behind an abbreviation where nothing else on that screen shows it (a path
behind its last segment, a full id behind a short one, an exact time behind "3 min ago", a model
id behind its name), and what a state means ("Failed" and why, "Blocked" and on what). Mark a
conditional hint conditionally (`data-tooltip-extra={!folder}`; `"false"` reads as unmarked). A
hint that repeats the visible words, or only names the glyph a figure sits beside (`StatChip`),
is never marked and never shows; a data row's detail goes unmarked when it is one click away (the
dialog its title opens).

**A title on screen gets no hint that restates it** (owner, 2026-12-11: 「应用左侧的侧边栏标题不要加悬浮
tooltip,应用中心也是,这种tooltip滥用不好」). A row, tile or nav entry whose visible text is its title
carries no marked hint built from that title plus its Agent, its state or the click's verb ("Board,
from Helper. Running; a click brings its window back"), nor one repeating a count its previews
already show. Those words go in the accessible name, which starts with the visible title, for a
screen reader. A marked hint stays only for what the eye cannot get: why a building tile does not
open, what a failed tile's mark means, what a dot is waiting on (then the hint is that sentence
alone, not the title again). The collapsed rail and icon-only controls keep their names as hints,
and a cut-off title still shows whole through `TooltipLayer`'s truncation rule with nothing
written. So `AppRow` takes no hint at all; the App Center's tiles, folders and the remote-machine
folder carry one only for those states; the column's nav rows carry one only for a dot. Test it
with `test/helpers/hover-hint.ts`, which hovers through the real `TooltipLayer`.

A total's breakdown is never a marked hint: the token total's and the cost's three usage parts and
the elapsed time's API / tool components go behind a circled "?" right of the total (`StatHint` in
`components/ui/stat-hint.tsx`, whose rows the Trace overview and the chat details card share), and
only totals carry one: a per-round reading shows its total alone, and a reading that is itself a
button (the chat header's chips) gets no "?" — its breakdown lives in what it opens. A rate is a
reading, not a part: the cache hit rate stays inline beside the token total. Nor does a marked hint
earn a "?" of its own: the "?" stays with titles and totals.

### Which disclosure — the "?" or the fold

Two forms, and **a title decides between them, not taste**:

> **The circled "?" may only appear beside a title, or right of the total it breaks down. It
> must never stand alone on its own line. Where it would stand alone, use the fold.**

- **A title is present** → `InfoPopover` (`@prismshadow/penguin-ui`). A circled "?"
  immediately after the section heading, the table column header, or the field label — the last of
  those via `Field`/`Input`/`Textarea`/`PasswordInput`/`Select`'s `info` prop. The "?" is an
  *anchored* mark: it reads as help only because it modifies the title it sits against, and it
  borrows that title's meaning instead of restating it.
- **No title on the surface** → `HelpFold` (`@prismshadow/penguin-ui`). A compact row that
  names itself and expands its explanation inline underneath. This is the Agent settings tabs:
  their name lives in the tab bar and the panel does not repeat it, so a "?" at the top of the
  panel would be a mark modifying nothing. A neighbouring `<Button>` does not rescue it — a
  control is not a title.

The fold is **not** a popover in another shape: it is inline flow, so it takes no portal. Do not
reach for `usePortalPanel` there for symmetry — that hook exists to keep a *floating* panel clear
of an ancestor's overflow and to close it on outside click, Esc or scroll, and a fold does none of
those things. It follows the WAI-ARIA disclosure pattern instead: the panel stays in the DOM and
is `hidden` while collapsed, so its `aria-controls` always resolves.

**The "?" opens on hover** (owner, 2026-10-03: a help mark that needs a click to say anything is
one click too many). `InfoPopover` takes its behaviour from the UI package's `useHoverDisclosure`:
a mouse resting on the "?" opens the panel after the tooltip's own delay (`HOVER_OPEN_DELAY_MS`,
one hover timing in the app), leaving it closes after a short grace unless the pointer moves into
the panel, which stays open while hovered so its text can be selected and a link in it clicked. A
click pins it open (a second click, an outside click, Esc or a scroll closes it), which is also the
whole story on touch, where `pointerType` filters hover out. The keyboard toggles with Enter/Space;
focus alone opens nothing, or tabbing through a form full of "?" would spray panels. Anything new
that reveals a floating panel on hover uses the same hook rather than its own timers — and never a
`data-tooltip` on the trigger, since the panel *is* the hover content. `HelpFold` stays a click:
it is inline flow, and a fold that opened under a passing pointer would shove the page around.

Both are collapsed by default, both are real `<button>`s with `aria-expanded` and `aria-controls`,
and both fold the subject into the accessible name ("More info: Vault") rather than repeating it,
so a "?" inside a heading does not make that heading announce its own title twice. The fold's
visible text is a prefix of that name, so "label in name" holds.

`test/disclosure-anchor.test.ts` enforces the rule: it parses the real JSX with the TypeScript
parser and fails, naming file and line, on any `InfoPopover` with no title among its preceding
siblings (text, `FieldLabel`, or a `<label>` naming its control by `htmlFor`). Extend
`TITLE_ELEMENTS` there if you add a component whose job is to be a title.

**The HTML trap this forces.** A `<button>` is a labelable element, and a wrapping `<label>` names
its first labelable descendant — so a "?" nested inside `Field`'s usual `<label>` would silently
retarget the field's title from the input to the button. `Field` therefore has two layouts: without
`info` it wraps in `<label>`; with `info` it splits the title out and associates it by `htmlFor`,
which is why the control needs an id. The UI package's `test/field.test.ts` guards this.

### How long

Text that stays on the page is one sentence, about 160 characters: the fact the reader needs (a
command, a path, a limit, a number), not the reasoning behind the design or the motivation for
the feature. The rest goes behind the "?" or the fold, or to a docs page; a variant appears only
where the behaviour really differs (the sign-in footer's desktop line is the reference). Never
explain why the UI is laid out the way it is, and never close with an appeal.

`test/copy-length.test.ts` fails on any dictionary entry past 300 characters (a CJK character
counts 2.5), so a wall does not ship even behind a disclosure. Agent prompts are exempt by key
name. Long text that is long because the behaviour is precise (a destructive confirm, a
permission, a data location, a platform's delivery rules) goes on its `PRECISE` list with a
reason; shorten such text only by linking to a docs page, never by deleting the precision.

## Icons

One renderer: `GlyphIcon` from `@prismshadow/penguin-ui`. A 24×24 path stroked at the theme's
`--ui-icon-stroke` (1.7 in Primer), `stroke="currentColor"`, `fill="none"` (or `filled` for an "on"
state); pass `decor="nav|group|menu|empty"` only where a label beside it already says what it says.
Do not hand-write an `<svg>` or a `const *_ICON = "M…"` for a line icon — the paths live in one
registry, `ICONS` (`packages/ui/src/components/icons/icons.ts`), keyed by the drawing (`robot`,
`alarmClock`), and the app's manifests say which drawing stands for what (`lib/nav-icons.ts`,
`lib/stat-icons.ts`, `GROUP_MODE_ICONS`). A new glyph is a registry entry; `test/icon-registry.test.ts`
holds every feature file to the registry, and its `ALLOWLIST` is empty and stays empty.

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
registry, `app-art-registry.ts` — `APP_ART` by app id, `PLUGIN_ART` by our plugin's short name;
`packages/web/src/lib/app-marks.ts` only turns an entry into its app id. A new app or plugin of ours gets a drawing there with a
one-line brief above it; check it on the gallery's contact sheet (Foundations › Icons) at every
size, in all three forms, light and dark, and the greyscale row. A third party's app or plugin
gets no drawing: a monochrome SVG icon (`tint`) is its mark in white on a saturated tile picked
from its id by a stable hash (`markTileOf`), anything else wears the default.

**On the kit (ui-rewrite), the same drawings are the kit's `AppIcon`.** The registry above stays
the one source; `pnpm --filter @prismshadow/penguin-kit gen:app-icons` writes each drawing as static
SVG files (`packages/kit/src/assets/app-icons/`: a tile form and a small form, plus the mark tiles),
which `AppIcon` loads with an `<img>` on first use, so the art never enters the kit's JavaScript
(kit `test` fails on stale files). Draw an app with `<AppIcon app={appId} />` (main's app ids:
`terminal`, `models`, `<plugin>/<workbench>`) or `<AppIcon plugin={packageName} />`; a third
party's Lucide or monochrome mark is `mark` + `hue`, its colour picture `image`. In the Web App every
App Center surface goes through `TileIcon` (library/workbench `app-center/app-icon-of.tsx` maps an
entry to its app id and fallbacks). A grid of places to open (the App Center, the dock's start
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

`test/icon-scale.test.ts` fails on a stroke weight outside the chosen set and on a second copy of
the caret, the close cross or the collapse chevron.

## Control sizes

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

A form field takes `sm`: dense forms, dialogs and filter bars, which is near enough the whole app.
`base` is for a standalone page holding two controls and nothing else, and is **passed by name** —
the login card is its only caller, and an unopted `base` is what four dialog fields had drifted into.
Every control defaults to `sm` so a forgotten prop lands where its neighbours already are (the old
`base` default put it at the roomiest rung in the densest place), but **name the rung anyway**:
the default is the safety net, not the habit. The two full-height typing
surfaces are outside the family entirely: the chat composer is `text-base` because it holds prose,
the file editor `font-mono text-xs` because it holds code.

**A toolbar is one height.** `Button`'s `sm` and `base` rungs are the controls' own heights, so a
search box, a `Select` and a button of one rung line up. A choice in a toolbar is the package's
`Select` at that rung (the machine picker is one), never a button dressed as a select with a fixed
`h-*`: the old machine picker, a button with `h-8`, stood about 5px above the controls beside it.

**A button takes the rung of whatever it stands beside.** `Button` defaults to `md`
(`text-sm px-3 py-1.5`), the page rung, and that is for an action standing on its own: an empty
state's, the login card's submit, a list's "add a custom model". Wherever a button sits next to form
controls it takes theirs — `sm`:

- a `Modal` footer, on every button, as `ConfirmModal` always did. `Modal` owns the footer's wrapper
  but not the buttons inside it, so this cannot be set in one place.
- a dialog *body*, next to the fields it belongs with. The settings dialog's pages are separate
  modules and nothing in one says it renders inside a Modal, which is how four of them kept the `md`
  default and stood a rung above their own fields.
- a page header's toolbar that also holds a search box. The Models and Agents headers pair an
  `Input size="sm"` with a `size="sm"` action; their search wrappers differ (`w-full shrink-0
  sm:w-56` on Models, `min-w-0 flex-1 sm:w-56 sm:flex-none` on Agents), but the box and the button
  share the `sm` rung. A `md` button beside a `sm` box reads as a mistake rather than as emphasis.

`test/control-size.test.ts` parses the JSX and fails, naming file and line, on a font-size class in
a `className` passed to `Input` / `Textarea` / `Select` / `OptionMenu` / `PasswordInput` /
`FormPicker`, on a `Modal` footer Button that does not ask for `sm`, on a Button in one of the
declared dialog-body modules (`DIALOG_BODY_MODULES`, the settings dialog's pages) that does not ask
for `sm`, and on a font size spelled in a control module outside the two records. Its reach is what
a parser sees without types: a footer handed over as a component or built in a variable, and a
dialog body outside those declared modules, follow the same rule but are on you. Adding a module to
`DIALOG_BODY_MODULES` is how a new settings page joins the check.

## Settings controls: a switch commits, a form saves, leaving asks

Owner rule (2026-10-10), the same on every settings surface — the Settings dialog, the Agent
settings tabs, project settings, the model and provider dialogs, plugin cards, messaging, company
mode, machines, workflows:

- **Instant controls commit on the gesture.** `Switch`/`ToggleRow`, a standalone `Checkbox`,
  swatches, pin/star marks, the shortcut recorder — and a `Segmented`, `RadioGroup`,
  `Select`/`OptionMenu` that is the only control in its `PrefRow`. Render the new value at once,
  write only that value, settle on the server's answer; on failure roll back **and**
  `toastApiError(e)` (or the row's hint slot) — `useInstantSetting`
  (`lib/instant-setting.ts`) does all three. The one exception is a personal preference that
  follows the account (`lib/account-sync`: theme, language, background, notifications…): it is
  written to the browser's cache through `writeCached` and applies at once, and its server write
  is batched and retried in the background — a failed write is neither rolled back nor toasted.
  A consequential switch asks first through
  `ConfirmModal` and shows the stored state until confirmed — and joins
  `test/consequential-confirms.test.ts`. A switch that acts on a typed value acts on the *saved*
  value: while that value has unsaved edits (or is missing, where the switch means nothing
  without it), disable it with a status line that says what to save (`S.settings.saveProxyAddressFirst`,
  `S.messaging.saveBeforeEnable`). Instant controls are never part of a draft and never dirty.
- **Typed controls commit on Save.** `Input`, `Textarea`, `PasswordInput`, numbers, URLs,
  key-value and lines editors, `TagInput`, table/list editors, prompt editors. Never on blur, never
  debounced, and never on Enter in a form of more than one field — Enter may submit a form whose
  only field it is (an API key's name, a rename), and that is still the Save. Build the form on `useFormDraft(loaded, { scope })` from `@prismshadow/penguin-ui`:
  bind `draft`/`patch`, compute `errors` from the draft, and render
  `<Button size="sm" variant="primary" disabled={!dirty || busy}>{S.common.save}</Button>`
  plus Cancel (a dialog) or Reset (`S.common.reset` on a page; `disabled={!dirty}`, no confirm).
  Save never waits for validity (the kit's Forms pattern, `packages/kit-site/src/content/patterns/forms.mdx`;
  owner's ruling 2026-12-14): pressing it sets a `submitted` flag, shows each error under its
  field (`FieldError` + `aria-invalid`) saying what to type, moves the caret to the first, and
  sends nothing; after that the errors follow the draft as it changes. A create dialog's submit
  is pressable from the start (an empty form is not "unchanged", it is incomplete). Mark the
  optional fields with `<FieldLabel optional>`; a required field carries no mark (no red "*").
  After a successful save call `adopt(response)`; after a failed one do nothing — the draft stays
  dirty and the error sits under its field. Save writes at once: no "save changes?" confirm before
  an ordinary Save; a `ConfirmModal` precedes a save only when it overwrites or destroys something
  else (a file on disk, an imported snapshot, restoring defaults, a delete, a price change that
  clears a promotion). A select, segmented control or radio inside such a form is a field of the
  form. A create-or-edit dialog of one record (an MCP server, a key, a schedule, a model, a
  provider group, a messaging binding, a machine, a user, an Agent) is one form, its switches
  included; so is a table whose rows are added in the draft (command-policy rules, plugin tables).
- **Leaving a dirty form asks, once, through one card.** `useFormDraft` registers the form while
  it is dirty; the app's `NavigationGuard` (a `useBlocker` on the data router) catches every route
  change, `?tab=` switches, sidebar links and browser back/forward included; a dialog passes
  `useGuardedClose(onClose, form.scope, { locked: busy })` as its `onClose` **and** to its Cancel
  button, which covers Esc, the ×, the scrim and Cancel — and while its save is in flight
  (`locked`) none of them does anything, since a close then would "discard" what the request is
  about to store. A dialog whose pages save on their own (the Settings and Project settings
  dialogs) cannot see those saves: each page registers its Save in flight with
  `useSaving(busy, scope)` on the dialog's scope (a switch's write holds nothing), and that holds
  the close and the dialog's rail or tab switch alike. Any other state switch that would replace a
  form (a rail, a local tab strip, a machine picker, a document switch) goes through
  `guardLeave(action, scope)`, which does nothing while a save is registered in `scope`; a route
  change and a page unload are never held. The card is `UnsavedChangesHost` in `App`:
  「放弃未保存的修改？」, danger 「放弃修改」, 「继续编辑」. Never render a second discard dialog,
  never offer "save and leave", never ask when the form is clean, and never make a switch count
  as dirty. Mount a dialog's form only while the dialog is open — a closed dialog that keeps a
  dirty draft keeps the router asking about a form nobody can see. `beforeunload` is the host's
  job (the browser's own words); the desktop shell answers `will-prevent-unload` with a native
  box.

Checklist for a new settings surface:

1. Sort every control: instant or typed. A switch beside typed fields is still instant (write
   it alone, adopt the response; the typed draft stays) unless the dialog creates or edits one
   record.
2. Typed → `useFormDraft` with the surface's `scope` (one shared scope per dialog or rail, none
   for a record dialog, which gets its own); Save gated on dirty **and** valid; Reset or Cancel;
   errors inline; `adopt` on success only.
3. Dialog → `useGuardedClose` on `onClose` and Cancel, `locked` while its save is in flight; a
   page inside a dialog it shares a scope with → `useSaving(busy, scope)` around its Save, which
   holds the dialog's close and its rail or tab switch.
   Page tabs in `?tab=` need nothing more. Non-router switches → `guardLeave`. A dialog whose
   success hands off to a navigation (open the new record, switch Project, re-read the session)
   calls `discardUnsaved(form.scope)` once the write lands: its form is still mounted and dirty
   when the caller navigates, and the router would hold that navigation behind the prompt.
4. Nothing to register: `test/form-commit-guard.test.ts` derives `FORM_MODULES` by scanning the
   web modules that call `useFormDraft` / `useUnsavedChanges` / `useGuardedClose`. It fails on an
   `onBlur` save, a Save form that does not register, a `Modal` in a form module whose `onClose`
   is not the guarded one, and a Save form in the Settings or Project settings scope without
   `useSaving`. A module that closes a dialog without the guard needs an `EXCUSED_DIALOGS` entry
   with its reason.
5. Scenarios (a `@vitest-environment jsdom` suite on `test/helpers/dom.ts`): asks on each leave
   path when dirty, not when clean; Save held while clean or invalid; a failed save stays dirty;
   the switch beside the form writes alone and rolls back with a toast.
6. Strings in both dictionaries; buttons `size="sm"` in dialog bodies and footers.

## A button keeps its label on one line

A button's label never wraps and is never truncated. A squeezed button breaks a CJK label between
any two characters, down to one character a line, which reads as broken rather than as tight.
`Button`, `buttonClass` and `Segmented`'s options carry `whitespace-nowrap` in their base, and
`Segmented`'s columns are a bare `1fr` (`minmax(auto, 1fr)`; Tailwind's `grid-cols-N` is
`minmax(0, 1fr)`, which lets a column squeeze its label). A hand-rolled `<button>` with a text
label carries `whitespace-nowrap` itself.

Nowrap moves the pressure to the row: a button that cannot shrink pushes against its neighbours.
The layout around it makes the room, chosen per site:

- **the row wraps** — `flex-wrap` with a gap: the `Modal` foot, `ConfirmModal`, `CreateButtons`
  and `SettingsSection`'s action row do, and so does a settings row's control group that can run out
  of room at phone width (a wrapped line keeps `justify-end`);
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
`shortLabel` for phone width (the full label stays the option's name), as the finance page's
period switch does.

Check a change at 390 and 1024 px with the XL text size (`penguin.textSize` = `xl`), in both
languages — that is where a row runs out of room first.

## Motion: what opens folds, what resizes moves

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
wash. The five that stay, each with its job:

- the running step's label sweep (`ui-activity`, Frost): the one signal that a step is in progress;
- the streaming reply's veil (`ui-stream`, Frost): the newest lines are the faintest;
- a chart area's fade towards its baseline (`ui-chart`, a mask): the data's shape;
- the sweep across the brand name in the models page's TokenDance banner (`.banner-shimmer`): a
  deliberate emphasis on the sponsor's name, the one emphasis the banner carries (owner,
  2026-10-12: "这个是着重的"). An emphasis is allowed only like this: asked for, one word, one
  surface, nothing else moving beside it;
- an app icon's tile (`appTileMaterial`, the App Center tile and the sidebar's disc): a soft
  top-to-bottom light falloff that makes the tile read as a material (owner, 2026-12-08), kept to
  that one component.

Rule 18 of the de-slop guard (`packages/ui/src/testing/deslop.ts`) fails a gradient in any other
hook recipe, as a background or a mask. A gradient in app CSS outside a hook is review: name its job
in the PR, or leave it out. Product logos keep their own artwork.

## Every user-facing string is bilingual

Two dictionaries: `src/lib/strings.ts` is zh (and defines the `Strings` type), `src/lib/strings-en.ts`
is en and is typed `const en: Strings`. That type is the whole guard: a key added to one and not
the other, or a signature that changed on one side, is a **type error** rather than a runtime
surprise. What it cannot see is whether a function-valued string uses the parameter it is handed —
`(n: number) => "items"` typechecks while the other side interpolates `n`. Add both, in the same
shape, in the same PR.

`S` is a live binding swapped on locale change, so read it at render time; never hoist `S.x.y` into
a module-level constant.

Chinese belongs only in the zh dictionary, `titleZh` fields, `*.zh.md` documents, and fixtures that
exercise CJK behaviour. Comments, test names and every other string are English.

## Failures offer the report

Every failure the app shows offers 「[报告问题]」; a refusal does not. A refusal is a 4xx the server
named (invalid input, a wrong password, no permission, not found, a name taken, a limit) or a check
the page made before any request. The one rule is `isReportable` in `packages/ui`'s report kit, and
the helpers in `src/lib/failure.tsx` and `src/lib/toast-api-error.ts` apply it, so a call site never
decides:

- A caught error goes through `toastApiError(err, ctx)` for a toast, or `failureNode(err, ctx)` for
  inline text (the state that held `apiErrorText(err)` holds the node instead). Pass the surface's
  own words in `ctx.text`, never `toastError(apiErrorText(err))`.
- A result or a record that says something failed (a test that failed, a plugin that did not load, a
  job's failed step) goes through `toldFailure` / `toldNode`, with what happened in English.
- `toastError(text)` is for a check before any request only.
- A report carries as much as it can, masked: every report's text goes through `maskPrivate`
  (secrets, e-mail and IP addresses, home paths). Words that name the person's machines (ssh's
  output, a job's log, an MCP server's error) go in `detail` with `mask: { hosts: true }`, plus the
  values the page knows are private (a machine's alias) in `mask.values`. A surface over a
  directory passes it as `privatePaths`.
- The Agent's own work (a tool's failed output), a state, and an echo of a failure said in full
  elsewhere (a tooltip, a badge) carry no action. A workbench that fails to load is not its Agent's
  private failure: `FailureText` reports it (`workbench-page-status.tsx`), and the window adds
  "Fix with AI" (`workbench-repair.tsx`).

## Popups: portal, do not absolutely position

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
  under it: close the popover first (the chat toolbar's details card does, before its stop
  confirmation).

Modals, drawers, sheets, the lightbox and `Dropdown` additionally register in the Esc-layer stack
(the UI package's `esc-layers.ts`: `useEscLayer`, or `pushEscLayer` / `isTopEscLayer`), so Escape
only acts on the topmost layer. A portal panel does not need to — capture plus `stopPropagation`
already gets there first.

A menu's rows are the package's Menu family, never a hand-built row: `Menu` (the list, `role="menu"`,
density `md` for account and project menus, `sm` for a row's overflow and context menus) holding
`MenuItem` (glyph, label, description, trailing note, `danger`, `checked`, `href`),
`MenuRadioItem`, `MenuSeparator` and `MenuLabel`. The panel around them stays a `Dropdown`. A row
outside a `Menu` is a plain button, for a panel that mixes rows with a search box or a listbox.

## Layers: name one, never a number

Every z-index is a layer of one scale, `packages/ui/src/layers.css`, the only file where a z-index
is a number. A class names it (`z-sticky`, `z-modal`), a stylesheet reads it
(`z-index: var(--layer-dock)`), and an inline style or a frame loop writes `layer("dock")`
(`layers.ts`). In paint order:

| layer | for |
| --- | --- |
| `behind` | a decoration under its own box's content: a wallpaper copy, a connector line |
| `sticky` | a row pinned to its scroller: a tool row, a timeline label, a code gutter |
| `sticky-head` | a head pinned over the sticky rows it passes: an activity group's head, the Trace toolbar |
| `raised` | a mark or control floating over a list or scroller: a drop line, jump-to-newest, a chart readout |
| `handle` | a resize handle straddling the edge it resizes |
| `window-overlay` | what floats over a window and belongs to it: the dock launcher, a drop veil, a site header |
| `dock` | a dock surface lifted to fullscreen |
| `dock-handle` | the handle on a lifted surface's leading edge |
| `menu` | an in-place menu, and a floating panel a dialog must cover (the find bar) |
| `modal` | dialogs, drawers, sheets, the lightbox, the command palette, with their scrim |
| `popover` | a portaled menu, select, picker or popover |
| `toast` | toasts and progress cards |
| `window-controls` | the desktop window's own title-band buttons, above every dialog so the window can always be minimized, maximized or closed |
| `tooltip` | the hover hint |
| `drag-preview` | what follows the pointer through a drag |

**Windows are stacking contexts.** The Chat window and a Workbench window share the area under the
chat page's tab strip (`WindowStack`, `AppWindow`), and the full-page workbench is a window too:
each is `isolation: isolate`, so `behind` through `menu` order things only inside their window, and
nothing inside one rises over the other window, the navigation column or an overlay. A hidden
window stays mounted, `invisible` and `inert`; what it holds reads `useWindowShown()` for whatever
a hidden ancestor does not stop by itself. `modal`, `popover`, `toast`, `tooltip` and
`drag-preview` live in the one portal root, `document.body`, where they order against each other
above every window; `window-controls` is the window's own chrome, fixed inside the shell above
every dialog.

So: a popup that may cross its window's edge or sit over a dock portals (`popover`); something laid
over a window from outside it by coordinates (the built-in browser's page) paints over the whole
window and must be told when its slot is hidden or covered. Pick the layer by what the element is
for, not by what it should beat: if two things on one layer collide, one of them is on the wrong
layer. `test/layer-scale.test.ts` in the UI package fails on a raw `z-<n>`, `z-[…]`, `zIndex` or
`z-index` in `packages/ui/src`, `packages/web/src` and `packages/ui-gallery/src`, and on a layer
name the scale does not declare. A new layer is a line in `layers.css` and `layers.ts` with a
sentence saying what it is for.

## The rest of the house style

- **Local first, remote lazy** (owner principle, 2026-10-26): a page and the sidebar's local
  Session list render from this server's answer alone. A machine (connected, connecting or
  offline) and the public internet are asked after that, and only where the part that shows
  them is needed (`lib/local-first.ts` gates the shell's own remote reads); each joins with its
  own state and timeout. Never put a local read and a remote one in one `Promise.all` or behind
  one skeleton, and never make a route await a machine or the network before it answers with
  local data.
- **Stacking**: see "Layers" below; chrome creates no stacking context.
- **Every scroll container is a containing block** (`styles.css`, `@layer base`). Do not undo it: an
  absolutely positioned descendant of a `static` scroller escapes to the initial containing block
  and gives the whole shell a second scrollbar. That bug shipped three times.
- **Presence animations move `translate`/`scale`, never layout**, so reduced motion stills them into a
  correct resting state; size and place changes go through `data-layout-motion` (see Motion).
- **The collapsed rail carries navigation only.** No mode switch on it (the 开发 | 公司 switch lives
  in the expanded sidebar), and in company mode its top slot is the all-hands channel, not the
  development "last conversation" (owner, 2026-10-03).
- **Example and template cards show a short summary**, one line saying what it is; the full text
  (a mission, a prompt) lands in the field it fills, and examples live where the choice is made,
  not again under that field (company landing, 2026-10-03).
- **What a message carries is an attachment tile.** An image or a file attached to a message —
  staged in the composer, sent, or inside a steer — is the UI package's `AttachmentImage` /
  `AttachmentFile` in an `AttachmentList`, never a hand-built thumbnail or a chip. An image box
  takes a box radius (`rounded-md`), never `rounded-control`: Frost's controls are pills at
  9999px, and that radius on a box that is not square draws a stadium (owner, 2026-10-17:
  「图片传上去不知道为啥变成椭圆了」). The gallery's attachments board and its browser spec
  (`packages/ui-gallery/e2e/attachments.spec.mjs`) hold the shapes.
- **Comments explain constraints, not history**, and never cite a design doc — inline the constraint.

## Verify

```sh
pnpm --filter @prismshadow/penguin-web typecheck
pnpm --filter @prismshadow/penguin-web test
pnpm format && pnpm format:check
```

Playwright (`packages/web/e2e/`) only when selectors or flows move. On a shared machine, probe with
`ss -tln` before picking ports, and never point `PENGUIN_HOME` at `~/.penguin`.

A change to what a page looks like also takes new Gallery pictures, in the same branch and before
the merge; Kit Checks compares every page with its picture and fails without them. A job there takes
them, since another system's fonts break lines elsewhere. Push the branch, then:

```sh
gh workflow run kit-checks.yml -R mizorewww/penguin-harness --ref <branch> -f pictures=true
gh run download <run> -R mizorewww/penguin-harness -n gallery-pictures -D .   # at the repo's root
```

Only the pictures the app no longer matches are in it. Look at each: one you did not mean to change
is a fault, not a refresh. If a merge conflicts on a picture, take either side, finish the merge and
take them again.

Then the real-browser review in `reference/ui-review.md`, on the pushed branch, before you report.
