# Explanatory text: hints, "?", tooltips, folds

Read this before you add a line that explains something, a "?", a tooltip or a fold. First ask
whether the line earns its place at all: `packages/kit/DESIGN.md`, "Secondary text earns its
place" (R1 to R13) decides that, with the length budgets. This page decides where a line that
stays goes. The part names are the kit's; the sites and the gallery use the ones in
[penguin-ui.md](penguin-ui.md#hover-hints-data-tooltip-and-tooltiplayer).

## Semantics disclose, formatting stays

- **Semantics**: what a section is, what a field means, what it affects, when a change takes
  effect. Read once, then in the way forever. It goes behind the "?" (`InfoPopover`, or
  `<FieldLabel info={…}>`).
- **Formatting**: the shape the value must take ("one `KEY=value` per line", allowed characters, a
  `k`/`m` suffix). Read while typing. It stays on screen, in the field's `FieldDescription`. Hiding
  it turns a glance into a click and raises the error rate.

Split a string that mixes both. When you cannot split it, keep it visible: a visible sentence is
never a bug, a hidden format rule is.

One exception: a rule the control already enforces or already shows goes behind the "?". The Profile
nickname's "1–32 characters, blank clears" is the case. `maxLength` stops the 33rd character, and the
placeholder says what blank means, so a visible line would only repeat them (user decision,
2026-10-03).

Text that is already asked for does not move: tooltips, the descriptions of a picker's *choices*,
the body of a confirm dialog, toasts and empty states. A toggle is not a choice in a picker; the next
section overrides this list for it.

## A toggle explains itself behind its "?"

Owner, 2026-12-16, on the composer's "Upload original images" row: 「这个文字应该收到问号里面啊,不能放外面,
这种问题最好每次都ci检查一下」. A switch's or a checkbox's explanation (what it means, what it changes,
when it applies) goes behind the circled "?" beside its name, never on screen under it, in a menu as
much as in a dialog. A toggle has no value to type, so the formatting rule above never keeps a line
visible for it. The one line a toggle row may show is its **status**: its current condition (why it
is held, what it is using now) or a caution (beta, security).

`SwitchField` in `library/setting/src/web/settings-kit.tsx` is that row: `info` is the "?",
`description` the state line. In a form's own field layout it is a `FieldLabel` with `info` beside
the `Switch`.

**The Settings route is the one exception** (owner, 2026-12-22, on the reference with icon rows:
「设置的说明放进行里」). On `/settings/…` every row of an InsetGroup card (`SettingsRow`,
`SettingsSwitchRow`, `SettingsSelectRow` and `SettingsLinkRow` in the same settings-kit, a schema
field of a plugin page, and a plugin web half's own rows in
`plugins/browser-automation/src/web/browser-kit.tsx`) shows what the setting means as the row's
`description`, directly under its name, switches included; its current condition is the separate
`status` line. There is no "?" on those rows and no footnote carrying a row's meaning;
`InsetGroupFootnote` is only for a note on the card as a whole. Every other surface keeps the rule
above.

`packages/web/test/toggle-explanation.test.ts` holds the way around them. It parses the JSX of the
app, the UI package, every library and plugin web half and the gallery, and fails, naming file and
line, on a `<Switch>` set by hand beside its name outside the shared rows, and on a `<Checkbox>` with
a `hint`. A hand-built switch that truly cannot be a shared row, or a checkbox whose hint is a
dialog's consequence line, gets a line in `TITLED_BY_HAND` / `HINTED_CHECKBOXES` there with its
reason, in review.

## Placeholders: what blank does, or what to do

A placeholder says what happens if the field is left as it is, or the next step to take (owner,
2026-10-24): 「留空则使用环境变量 DEEPSEEK_API_KEY」 says what blank does, 「请填写 API key」 what
to do, 「留空使用默认 base URL」 both. A field whose blank state means something, or that must be
filled, never has an empty placeholder. No bare status word (「未设置」) and no value dump
(「默认发往 <url>」): the placeholder speaks to the reader's next move, not to the configuration. A
required field with a stored value shows the value itself; the placeholder covers the empty state
only. The format a value must take is never only in a placeholder, which disappears on the first key:
it goes in the `FieldDescription`.

## Tooltips: when a mark gets one

- **An icon-only control has one**, naming the control, and its `aria-label` says the same. It may add
  the shortcut or the reason the control is off. Three glyphs are read without one: the "?" beside a
  title (its hover opens the explanation itself), a close or clear × beside the thing it dismisses,
  and a fold chevron. They get one only for what the glyph cannot say: a shortcut ("Close (Esc)"), a
  consequence ("Kill this terminal"), the subject when it is not beside it.
- **No ellipsis hides text for good** (owner, 2026-10-12: "缩略的路径或者文字…至少 hover 可以显示"). A line
  cut by `truncate` or a line clamp needs nothing: the app shows it whole on hover and on focus
  (`packages/web/src/lib/content-hint.ts`). Write a tooltip only when it should say more than the line. A value the code shortens before it reaches the page (a basename, a
  short id, "3 min ago") is not covered by this, so it carries the full value as a tooltip.
- **A tooltip never repeats what is on screen.** Over visible text it says only what is not there
  (owner, 2026-10-12): what a click discards, why a control is disabled, a shortcut, the full value
  behind an abbreviation, why something failed.
- **A title on screen gets no tooltip that restates it** (owner, 2026-12-11: 「应用左侧的侧边栏标题不要加悬浮
  tooltip,应用中心也是,这种tooltip滥用不好」). A row, tile or nav entry whose visible text is its title
  carries none built from that title plus its Agent, its state or the click's verb, nor one repeating a
  count its previews already show. Those words go in the accessible name, which starts with the visible
  title. The collapsed rail and icon-only controls keep their names as tooltips.
- **Never a native `title` on a DOM element**: it waits a second, ignores the theme and never shows on
  keyboard focus. `packages/web/test/no-native-title.test.ts` fails on one.

A total's breakdown is never a tooltip: the token total's and the cost's three usage parts and the
elapsed time's API / tool components go behind a circled "?" right of the total (`StatHint` in
`packages/web/src/components/ui/stat-hint.tsx`). Only totals carry one: a per-round reading shows its
total alone, and a reading that is itself a button gets no "?", since its breakdown lives in what it
opens. A rate is a reading, not a part: the cache hit rate stays inline beside the token total.

## The "?" or the fold

**A title decides between them, not taste.** The circled "?" may only appear beside a title, or right
of the total it breaks down. It never stands alone on its own line. Where it would, use the fold.

- **A title is present**: `InfoPopover` immediately after the section heading or the table column
  header, `<FieldLabel info={…}>` on a field. It reads as help because it modifies the title it sits
  against, and it borrows that title's meaning instead of restating it. Pass `subject`, so its name is
  "More info: Vault" and a "?" inside a heading does not make the heading announce itself twice.
- **No title on the surface**: `Fold`, a compact row that names itself and opens its text underneath
  (`HelpFold` in `library/agent/src/web/agents/kit-parts.tsx` is one). The Agent settings tabs are the
  case: their name is in the tab bar, so a "?" at the top of the panel would modify nothing. A
  neighbouring button does not rescue it; a control is not a title.

**The "?" opens on hover** (owner, 2026-10-03: a help mark that needs a click to say anything is one
click too many). A click pins it open, which is the whole story on touch; focus alone opens nothing,
or tabbing through a form of "?"s would spray panels. `InfoPopover` does all of it: don't write a
second one, and don't put a tooltip on it. A fold opens on a click: under a passing pointer it would
shove the page around.

`packages/web/test/disclosure-anchor.test.ts` fails, naming file and line, on an `InfoPopover` with no
title among its preceding siblings. Extend `TITLE_ELEMENTS` there if you add a component whose job is
to be a title.

## How long

Text that stays on the page is one sentence: the fact the reader needs (a command, a path, a limit, a
number), not the reasoning behind the design. The rest goes behind the "?" or the fold, or to a docs
page; a variant appears only where the behaviour really differs. Never explain why the UI is laid out
the way it is, and never close with an appeal. The budgets are at the end of `packages/kit/DESIGN.md`,
"Secondary text earns its place".

`packages/web/test/copy-length.test.ts` fails on any dictionary entry past 300 characters (a Chinese
character counts 2.5), so a wall does not ship even behind a disclosure. Agent prompts are exempt by
key name. Text that is long because the behaviour is precise (a destructive confirm, a permission, a
data location, a platform's delivery rules) goes on its `PRECISE` list with a reason; shorten such text
only by linking to a docs page, never by deleting the precision.
