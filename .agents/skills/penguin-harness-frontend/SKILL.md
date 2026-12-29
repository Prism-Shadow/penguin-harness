---
name: penguin-harness-frontend
description: >-
  Read when you change how a PenguinHarness Web App screen behaves (packages/web/src,
  library/*/src/web, plugins/*/src/web): saving settings and forms, leaving with unsaved changes,
  errors and their report, menus and undo, popups, layers and Esc, local and remote data, hints and
  explanations, texts in two languages, speed, and the check in a real browser before you report.
  Components and looks are in penguin-kit: read that first. For the docs, landing and gallery sites
  and packages/ui, read reference/penguin-ui.md instead.
---

# Web App behaviour

The Web App is drawn with `@prismshadow/penguin-kit`. The `penguin-kit` skill has the components, the
design rules and the patterns. This file has what the kit can't know: how this app saves, fails,
loads, speaks and is checked. About looks, `packages/kit/DESIGN.md` wins.

| Read | When |
| --- | --- |
| [reference/settings-and-forms.md](reference/settings-and-forms.md) | Any control that stores something |
| [reference/explanatory-text.md](reference/explanatory-text.md) | A hint, a "?", a tooltip, a placeholder or a fold |
| [reference/ui-review.md](reference/ui-review.md) | Before you report any UI change |
| [reference/penguin-ui.md](reference/penguin-ui.md) | The docs, landing or gallery sites, `packages/ui`, or the drawing of a new app icon |

`penguin-harness-dev` has the repo-wide rules: tests, changelog, branches.

## Start from what exists

1. Find the nearest screen that already does this job, and the kit block or pattern it follows.
   Match it. One job looks and works the same everywhere.
2. Reuse the app's own pieces before a bare kit part: the settings rows in
   `library/setting/src/web/settings-kit.tsx`, `ThingMenu` for a row or a card, `ConfirmDialog` in
   the same settings-kit, `TileIcon` for an app's icon
   (`library/workbench/src/web/app-center/app-tile.tsx`).
3. Import components from `@prismshadow/penguin-kit`, icons from `lucide-react` (the sidebar and the
   Settings pages draw with `kubai-icons-react`: take the set of the part you are in), and compose
   classes with the kit's `cn`. The app is leaving `@prismshadow/penguin-ui`: import
   nothing new from it, the check counts every name.
4. Use a part as it is: nothing reaches into it (`[&…]`, `!`, CSS over it). What the kit lacks, a part
   or a prop, is added to the kit first, with its page and test, in a commit of its own; a feature
   never draws it by hand. The same composition in two places is such a part. `AGENTS.md`, "Two
   component libraries", names what a screen may set itself.
5. A comment explains a constraint, not the history, and never cites a design doc: it states the
   constraint itself.

## Saving

- **An instant control commits on the gesture**: a switch, a lone select, a segmented control, a
  swatch. Show the new value at once, write only that value, and on failure put the old one back and
  say why. `useInstantSetting` (`packages/web/src/lib/instant-setting.ts`) does all of it.
- **Typed text commits on Save.** Never on blur, never debounced. Build the form on
  the kit's `useFormDraft` (its page: Unsaved Changes).
- **Save stays pressable.** An edit form's Save waits only for a change; a create form's is live from
  the start. Pressing it checks the whole form, shows each error under its field, moves the caret to
  the first and sends nothing. From then on the errors follow the draft (owner's ruling, 2026-12-14).
- Optional fields say so (`<FieldLabel optional>`). Required ones carry no mark.
- **Leaving a dirty form asks once**, through one card. A dialog closes through `useGuardedClose`;
  anything else that would replace the form goes through `guardLeave`. Never build a second discard
  dialog.
- A switch with a serious consequence confirms first and shows the stored state until then.

## Failing

Every failure the app shows offers 「[报告问题]」; a refusal does not. A refusal is a 4xx the server
named (invalid input, no permission, not found, a name taken, a limit) or a check the page made
before any request. The helpers decide, so a call site never does:

- A caught error goes through `toastApiError(err, ctx)` for a toast (`packages/web/src/lib/toast-api-error.ts`),
  or `failureNode(err, ctx)` for text on the page (`packages/web/src/lib/failure.tsx`). Pass the
  screen's own words in `ctx.text`.
- A result or a record that says something failed (a test, a plugin that did not load, a job's step)
  goes through `toldFailure` / `toldNode`, with what happened in English.
- `toastError(text)` is only for a check before any request.
- A report is masked: secrets, addresses and home paths by itself. Words that name the person's
  machines (ssh's output, a job's log) go in `detail` with `mask: { hosts: true }`, private values the
  page knows in `mask.values`, a directory in `privatePaths`.
- After a failure, keep what the person typed and offer the next step. An Agent's own failed tool
  output, and an echo of a failure said in full elsewhere, carry no report. A Workbench page that fails
  to load does, and its window adds "Fix with AI"
  (`library/agent/src/web/ai-create/workbench-repair.tsx`).

## Loading

- **Local first, remote lazy** (owner principle, 2026-10-26): a page and the sidebar's local list
  render from this server's answer alone. A machine (connected, connecting or offline) and the public
  internet are asked after that, only by the part that shows them, each with its own loading state and
  timeout (`packages/web/src/lib/local-first.ts` gates the shell's own remote reads). Never put a local
  and a remote read in one `Promise.all` or behind one skeleton, and never make a route await a machine
  before it answers with local data.
- A shown value changes only when its data changed. A refetch that returns the same renders nothing
  new, and a slow machine keeps its last known value.

## Menus and undo

- **A thing has one menu.** A right-click on it and its "…" open the same entries from one definition:
  `ThingMenu` and `ThingMenuButton` in `packages/web/src/components/ui/thing-menu.tsx`. Words, no icons.
- **Every entry has its letter** from `MENU_KEY` in `packages/web/src/lib/menu-keys.ts`; a verb has the
  same letter in every menu, unless `packages/kit/DESIGN.md`, Menus, says otherwise. The order and the
  letters are there.
- An entry that can't be used now stays, dimmed, and says why where its key would stand.
- **What can come back is done at once and offers Undo** (`offerUndo` in
  `packages/web/src/lib/offer-undo.tsx`). Only what can't come back asks first, and the question counts
  what is lost: the destructive-actions pattern has the words.

## Marks and labels

- **A status is an icon and a word**, the kit's `Status`, or `StatusIcon` with its name where a row has
  no room for the word. Running stays quiet; colour goes to what failed or waits for the person.
- **No coloured dot carries a status on its own** (owner, 2026-10-15: 「不要用意义不明的颜色点」, after the
  Machines page's blue dot). `packages/web/test/no-bare-dot.test.ts` lists the few that stand beside
  words.
- **One shape for every short label on a row** (owner, 2026-10-15: 「运行中胶囊和本服务端统一一下，用 ui
  库抽象」). Then both were pills. A status has since become the icon and word above, so this holds for
  what is left: a kind or a fact beside a name ("This server", "v0.2.16", "CLI") is one `Badge`, words
  only. Two labels side by side never differ in height, padding, radius, type or border.
- **Parts of a whole and entries of a legend take `kind-1` to `kind-7`**, one hue per kind. The `chart-*`
  ramp is only for how much of one thing.
- **A glyph says what the state means.** A star is a favorite, outline when off and filled when on
  (owner, 2026-10-03, after a lock read as permission or secrecy). A pin keeps a conversation at the
  top. A lock means access or secrecy and nothing else.

## Words

- Every text is in both languages, in the same shape: `packages/web/src/lib/strings.ts` (Chinese, and
  the type) and `packages/web/src/lib/strings-en.ts`, or the module's own `src/web/strings.ts` (the
  terminal and the plugins have one). A key missing on one side is a type error; a parameter used on
  only one side is not, so look for it.
- Read `S` when you render; never store `S.x.y` in a module constant.
- Chinese belongs only in the Chinese dictionary, `titleZh` fields, `*.zh.md` and fixtures. Comments and
  test names are English.
- Use the glossary's word for a thing: `docs/ui-rewrite/glossary.md`.
- On a Settings page, what a row means stands under its name, switches included. Everywhere else a
  toggle's explanation goes behind the "?" beside its name, and only its current state stays on screen.
- A tooltip names an icon-only control or says what the screen does not. It never repeats visible words.
- **Example and template cards show one line** saying what they are; the full text lands in the field
  they fill. Examples stand where the choice is made, not again under that field (company landing,
  2026-10-03).

## Layout that holds still

- **Every width.** Try the screen from 1440 down to 390 px, with the sidebar and the dock open, not only
  at the two ends. Decide by the room the part has (`@container`), not by the window's width.
- **Nothing covers text.** A floating button covers only itself: no band, mask or fade made for it.
- **What opens by itself moves nothing.** Only the person's own press may take room away: a panel that
  comes with its conversation, or opens by itself, waits behind its button when the sidebar would have
  to fold for it (`keepDockBack` in `packages/web/src/web-app/app-layout.tsx`). A figure that arrives or
  grows pushes no button aside.
  A notice about the whole app stands above the page only if the sign-in already knows it
  (`accountPrefsRead`), so it is there in the first frame. One that comes with a later answer lies over
  the page in the strip (`packages/web/src/web-app/page-strip.tsx`).
- **A folded sidebar keeps its column of icons** (owner, 2026-12-24, later the same day than "gone
  completely", which it replaces). The top bar stays as it is and only the start edge of the page's
  surface moves; a dot on an icon says that something waits there, and one on the sidebar button that
  a conversation does.
- **Every scroll container is a containing block** (`packages/web/src/styles.css`). Leave it so, or an
  absolute child gives the shell a second scrollbar. That bug shipped three times.

## Overlays and layers

- Menus, popovers, dialogs and sheets are the kit's. They own their portal, focus, Esc and stacking. A
  layer of your own that Esc closes registers with `useEscLayer`.
- **Escape takes back the innermost thing**: an open list, then the editor open inside a dialog or a sheet
  (a rule in its row, a section with its own Cancel), then the dialog. Put the kit's `EscapeStep` beside
  such an editor, with what its Cancel does.
- **What a page opens goes with that page.** Pages stay in memory, so open it inside the page and the kit
  does the rest: a dialog or a sheet is hidden with its page and is there again when the page comes back,
  with its words and its caret; a menu, a popover, a list or a hint closes. Don't close one by hand
  because the address changed. A dialog the shell draws because a page asked for it takes that page with
  `useAskingPage` (`packages/web/src/lib/page-overlays.ts`). The sidebar's own menus close whenever a
  page is left, and so does a dialog opened there (`useCloseOutsidePages`), unless it has unsaved words. A form that looks for "the dialog" uses
  `focusFirstInvalid` or `inOpenDialog`, never `document.querySelector`: a waiting dialog is in the
  document too.
- **Nothing blurs what is behind it** (owner, 2026-12-22): a menu or a bar is solid, and the page behind a
  dialog is dimmed. `packages/web/test/no-backdrop-blur.test.ts` holds it.
- A z-index is a layer with a name, never a number: `z-sticky`, `z-raised`, `z-handle`.
  `packages/kit/src/themes/layers.css` lists them with what each is for. Pick by what the element is for, not by
  what it should beat. The kit's own dialogs, sheets and popovers stand at 50, its toasts, menus, lists and hints at 60, outside that list:
  what you fix over the whole app and a dialog must cover takes `z-handle` or a lower layer, never
  `z-menu`.
- The chat and each Workbench window are their own stacking contexts, so nothing inside one rises over
  another. Something drawn over a window from outside it must be told when that window hides. A hidden
  Workbench window stays mounted: what it holds asks `useWindowShown` from
  `library/workbench/src/web/app-window.tsx` for what doesn't stop by itself. The hook of the same name in
  `@prismshadow/penguin-ui` always answers "shown" here.

## Motion

- The kit's components and its `motion-*` utilities bring their timing. Never write a duration, an easing
  or a keyframe in a screen (`packages/kit/DESIGN.md`, Motion).
- **What opens folds, the inner ones too**, through the kit's `Fold`. A group that folds while the step
  inside it snaps open reads as half a job (owner, 2026-10-03: "只有外层的有动画，里面还是没有"). A body that
  mounts open does not animate.
- What changes size lays its content out at the final size from the first frame, so text doesn't rewrap
  on the way.
- **Full screen is the end of the resize range, inside the surface's own region.** The dock covers its
  row, keeps its header and leaves the navigation alone; its header button or a drag takes it there and
  back. No second, floating way out (owner, 2026-10-03, three rounds on #961).
- No gradient for atmosphere (owner, 2026-10-11: "UI 里面使用渐变一定要保持克制").

## Fast

- **Every frame's own work fits in 3 ms, with the animations kept.** Never drop or shorten a motion to win
  time: make its frames cheaper. Measure with a long conversation and a full list, not an empty account.
- What follows the hand (a scroll, a drag, a resize) renders no React per frame. Write a `transform` or
  an attribute on the element, and read the layout before you write it.
- A key press renders the field and what shows its value, never the list or the conversation beside it.
- A change renders only what shows it. Setting a value to what it already is, or a refetch that returns
  the same, renders nothing.
- What is closed or unchanged asks for no render from a layout effect, its cleanup or a ref: React then
  runs that render and the arriving page's late effects in the same frame.
  `packages/web/e2e/switch-quiet-commit.spec.mjs` names who asked.
- A long list draws what is in view: `content-visibility` with the height its rows will have
  (`library/session/src/web/session-list/gradual-rows.tsx`), or the kit's `MessageScroller` and `LogView`.
- An attribute that turns on a large wrapper can have everything below it styled again.
  Count that in a trace: `elementCount` of each `UpdateLayoutTree` event (`devtools.timeline`).
- `:has()` stands on the element it styles, never on something around it. After `.row:has(.menu) .title` the
  browser goes through all that is in the row with each word that arrives; in a reply of 3,000 lines that
  took 3 ms a frame. Write `.title:has(~ .menu)`, or let the row set a variable that the title reads.
- The `animation-performance` skill finds what drops a frame. Its budget is the screen's; ours is 3 ms.

## Before you report

```sh
node scripts/check-ui-rules.mjs          # 22 rules; each problem says what to write instead
node scripts/check-ui-rules.mjs --fix    # px font sizes to rem, the one change it makes itself
pnpm exec oxlint --config packages/kit/oxlint.consumers.json <the folders you changed>  # the kit's public entry only; boot, themes and credits are the themes' code
pnpm --filter @prismshadow/penguin-web typecheck
pnpm --filter @prismshadow/penguin-web exec vitest run <the test files for what you changed>
```

A real exception to a rule is a comment on the line above with the rule's name and a reason:
`{/* ui-allow <rule>: <reason> */}`. A reviewer agrees to it before it goes into
`library/ui-rules/baseline.json`.

Kit Checks draws every page of the demo app and compares it with the commit your branch stands on. If
your change alters how a page looks, name the page in a commit message of the branch, on a line of
its own: `Pages: chat, settings`, or `Pages: all` for a token. The names are the ids in
`packages/ui-gallery/src/app/surfaces.ts`. A page that changed without its name makes the job
"Gallery and pictures" red; its log says where to look and prints the line to copy. On a topic branch
that job runs only for a commit with `Final: yes` or `Check: yes` on a line of its message. Open each
page it lists: one you did not mean to change is a fault, not a name to add.

A green comparison does not see everything: an icon a little smaller or turned may pass, and so may
the ground of one card a few levels off. It sees nothing of what lies outside the window, or shows on
hover, in motion or in a state without a picture.

Then look at it: open every changed surface in a real browser, in light and dark, Chinese and English,
at every width, at the largest text size and in a low window, with its empty, loading and error states
and the longest real text.
[reference/ui-review.md](reference/ui-review.md) has the process and the checklist. For anything that
opens, folds or moves, look at frames from the middle of the motion.
