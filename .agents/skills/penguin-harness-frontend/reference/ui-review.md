# UI review: look at the real page before you report

Typecheck, unit tests and the scanners prove that a UI change compiles and follows the written rules.
None of them sees the page. App Center search in
[#2074](https://github.com/Prism-Shadow/penguin-harness/pull/2074) passed every check and still
shipped an oversized search box unlike the Agents page's, beside a 最近使用 row that did not read
as a group. The owner found it in the first screenshot they opened. This page is the step that
would have caught it: **every UI change is reviewed in a real browser by the agent that made it,
before the work is reported done.**

It doesn't replace the rules: `packages/kit/DESIGN.md` and the kit's pattern for the job, `SKILL.md`
beside this folder, and `.agents/skills/penguin-harness-dev/reference/ai-slop.md`. It is how you check
that you followed them, plus the visual questions no rule spells out: does this look like its
neighbours, and does the grouping read at a glance?

## The process (mandatory for any UI change)

1. **Commit first**, so that what you look at is what you hand over, not a local draft. Then run
   `node scripts/check-ui-rules.mjs`: what a script can find is not worth a screenshot.
2. **Start the real app on this machine, on data of its own.** The web end-to-end harness
   (`packages/web/e2e/run.sh`) builds the app, starts a mock model and the server on a temporary data
   folder, and seeds the admin password that `packages/web/e2e/auth.mjs` signs in with. Write a
   throwaway spec in `packages/web/e2e/` that is never committed, and run it with ports nobody else
   uses:

   ```sh
   MOCK_PORT=<free> SRV_PORT=<free> bash packages/web/e2e/run.sh <spec>   # SKIP_BUILD=1 once built
   ```

   To click through by hand, follow the `penguin-harness-manual-test` skill: its own data folder, never
   `~/.penguin`. Seed the data the page needs (Agents, apps, machines) so that it looks like a real
   account, not an empty install. The desktop window's own parts (title bar, window buttons, drag
   regions) are looked at in the desktop shell, not in a browser.
3. **Shoot the changed pages in Chromium**, headless, through Playwright:
   - light and dark;
   - zh and en;
   - **every width**: 1440, 1280, 1024, 768 and 390 px, with the sidebar and the dock open. Between two
     of these, look for the width where something wraps, gets cut or lands on top of something else;
   - **the largest text size** (`textSize: "xl"` through `setAccountPrefs`) at 390 and 1024 px, in both
     languages: that is where a row runs out of room first;
   - **a low window**, down to 640 by 480 px, the smallest the desktop window gets, with the dock open at
     the bottom and ten lines in the message box: what the person needs next stays in view;
   - normal data and the worst case: the longest real name, a hundred items, none;
   - the theme packs the change could break, set through `setAccountPrefs`
     (`packages/web/e2e/account-prefs.mjs`): `github` (Primer), `modern` (Frost) for its colours,
     `geek` (Console) for monospace widths, `doodle` for wider glyphs. All four when the change
     touches `packages/kit`, `packages/ui` or theme CSS.

   Shoot the states a resting page hides: hover, keyboard focus, an open menu or popup, the empty,
   loading and error states. For anything that opens, folds or resizes, record it and look at frames
   from the middle of the motion.
4. **Look at every screenshot yourself, full size.** Open each PNG, not just the test's pass line. Zoom
   (crop 3 to 4 times) wherever two controls meet. Ask whether the owner would call it ugly, and check
   it against the list below.
5. **Compare each changed control with its nearest sibling.** For every control the diff adds or
   restyles, find the closest page that already has the same kind of control. A search box compares
   with the Agents or Models page's search, a list row with the conversation list, a tile with the App
   Center's grid, a menu with a conversation row's menu. They must match: same height, radius, padding,
   font size and weight, icon size, and placement. Measure them; don't judge by eye (see "Measuring a
   sibling" below). A difference must be a decision you can state in one sentence.
6. **Fix, shoot again, and only then report.** Every finding is fixed on the branch, then shot again in
   the same matrix. Name the before shots (the same spec on the branch you started from) and the after
   shots by path. Keep them outside the repo and never commit them. If something stays unfixed, say so
   and why.

Triage what you find the way a design reviewer would. **Blocker** is broken or unreadable. **High**
means it does not match its sibling or the grouping is unclear, and it is fixed before review.
**Medium** can be a follow-up, and **nit** is optional. Describe each problem by its effect ("the
box stands 10px taller than the toolbar beside it") rather than as a CSS patch, so the fix can be
chosen.

### Measuring a sibling

In the throwaway spec, read the computed box of the new control and its sibling at the same theme,
mode and width, then compare the numbers:

```js
const box = (loc) =>
  loc.evaluate((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return { h: r.height, radius: s.borderRadius, pad: s.padding, font: s.fontSize, weight: s.fontWeight };
  });
console.log(await box(page.getByRole("searchbox").first())); // then the same on the sibling page
```

Height, radius, padding and font size should be equal. A mismatch usually means a fixed `h-*`
or a `text-*` class on a control, or another step of the kit's control scale: 24, 28, 32 or 36 px for a
button, 28 or 32 for a field (`packages/kit/DESIGN.md`, "Density and spacing").

## The checklist

Each item says how to check it. Where a general guideline disagrees with the repo's rules, the repo's
rules win; about looks that is `packages/kit/DESIGN.md`.

- **Consistent with sibling pages.** Same kind of control, same look: measure it against the nearest
  sibling (step 5). Same words for the same action across pages (one verb from the button to its
  toast).
- **Visual hierarchy.** Squint at the 1x shot: the one thing the page is for should stand out first.
  Hierarchy comes from scale, weight and muted ink, not from colouring scattered words.
- **Grouping.** Each group needs a visible header or a rule, and more space between groups than
  inside a group. If you cannot tell where one group ends without reading the items, it fails. A
  header row (`最近使用` and the rest) needs a clear heading and a gap that is bigger than the gap
  between rows.
- **Spacing rhythm.** Gaps come from the Tailwind scale (4, 8, 12, 16, 24…), never arbitrary values. In
  the shot, the same relationship (label to field, row to row) has the same gap everywhere on the
  page.
- **Alignment to a grid.** Lay a ruler (or read `getBoundingClientRect().left`) across rows. Icons,
  titles and controls in a column share one x. A new section's left edge meets the page's existing
  edge. Rows in one sidebar section align with the rows of the next.
- **Control sizing.** Inputs, selects and buttons in one toolbar have the same height;
  a search box is as large as its siblings' search boxes, not larger.
- **Every width, nothing covered.** Between 1440 and 390 px, with side panels open, no button wraps its
  row into two for no reason, nothing is cut, and nothing lies over text. A floating button covers
  only itself: no band or mask around it.
- **Nothing jumps.** What opens by itself moves nothing already on screen. Follow the edges of the
  neighbours while it opens.
- **Density.** A pane is sized to its rows. Rows are one line (icon, name, its badges, no raw
  ids). There is no empty half-screen beside short rows and no wall of controls: count the
  controls in the main path and justify each one.
- **Few controls, quiet chrome.** Status is an icon and a word, never red prose or a bare dot, and what
  runs stays quiet. Icon buttons are flat. A menu holds the actions that are actually used, and each
  must work, from the mouse and by its letter. Secondary actions live where they belong (settings, the
  detail page), not in every row.
- **Toggles explain behind the "?".** For every switch and checkbox the diff touches: nothing
  under its name says what it means, changes or when it applies — that is in the "?" beside the
  name, and the only visible line is its current state or a caution. Shoot the "?" open as well as
  closed. `packages/web/test/toggle-explanation.test.ts` catches the hand-built shapes; this catches
  wording that slipped into a `status`. A row of a Settings page is the exception: its meaning stands
  under its name.
- **Empty, loading and error states.** Shoot each one. Empty says what to do. Loading reserves the
  final layout (no skeleton for a local read that answers at once). An error says what happened in
  plain words and offers the report. Local data never waits for a remote read.
- **No text jumping.** Reload the page twice and trigger a refetch: a shown value changes only when
  its data changed. Labels keep a stable width, lists do not reorder, and a hover-revealed control
  does not shift its row.
- **Hover, focus and keyboard.** Tab through the changed area in the browser. Every control is
  reachable, shows a visible `focus-visible` ring, and works with Enter, Space and Esc. Icon-only
  buttons carry an `aria-label` and a tooltip. Hover changes a control's fill and moves nothing.
- **Truncation and overflow, zh and en.** Use the longest real string in both languages. A
  name truncates with an ellipsis inside its row (`min-w-0` on the flex child) and shows whole on hover;
  a button's label wraps where its room ends rather than leaving it. Nothing widens a card or adds a
  second scrollbar.
- **Contrast in dark mode.** Check dark separately; never assume the light values carry over. Body
  text stays readable, muted text is still legible, and dividers and control borders stay visible.
  Selected, hover and disabled states are as distinguishable as in light.
- **Themes.** Every colour, radius and shadow comes from tokens, so the change looks native in each
  pack you shot. Watch Frost's cool grounds, Console's monospace widths and Doodle's wider
  glyphs.
- **Icons.** One set inside one component, one size for one role: Lucide, and Kubai in the sidebar and
  on the Settings pages. An app or a plugin is its own full-colour icon, the same drawing
  everywhere, and nothing without an image is a letter from its name (`packages/kit/DESIGN.md`,
  "Iconography").
- **Gradients and decoration.** If a gradient, glow, blur, shadow or badge is in the shot, name its
  job (data shape, state, the one emphasis). Otherwise remove it. Try removing one more element before
  you finish.
- **Motion.** Slow it to 0.1× and look at the frames in between in
  each theme pack. What opens folds, inner parts too; nothing else moves on load; and reduced motion
  comes to rest in the right place.
- **Fast.** Fill the page with a long real list, then scroll it and type beside it while a trace runs
  (`browser.startTracing`, as `packages/web/e2e/fold-restyle.spec.mjs` does). Do the same for whatever
  opens or moves. No frame's own work passes 3 ms.
- **Console.** The page logs no errors or warnings while you click through it. Read
  `page.on("console")` in the spec.

## Common failures we shipped

- **An oversized search box**
  ([#2074](https://github.com/Prism-Shadow/penguin-harness/pull/2074)). The App Center's search
  was oversized and unlike the Agents page's `Input size="sm"`, and the 最近使用 row had no
  clear separation from the other apps. Tests passed; the sibling comparison and the
  grouping check would have caught both.
- **Monochrome app icons rejected as too restrained.** One neutral tile for every app in the App
  Center was turned down (owner: 「太克制」). Every app keeps a drawing and a colour of its own.
- **Coloured tiles in the sidebar rejected**
  ([#2076](https://github.com/Prism-Shadow/penguin-harness/pull/2076)). Putting the App Center's
  tactile tile into sidebar rows, the "+" and the floating ball made the chrome noisy. That was one
  tint per app. Since 2026-12-22 every app has a drawn icon of its own, and the sidebar and the App
  Center show the same one, so check that a row of them still reads calmly.
- **A ten-item overflow menu** (sidebar app rows, #2076). The `⋯` held minimize, new window,
  move up, reload, history, ZIP, settings and more; some did nothing, and the row also showed
  fullscreen and close all the time. It became Chrome-tab behaviour: close always visible, `⋯` on
  hover with two working items (fullscreen, reload), and the rest left to Agent settings.
- **Text jumping.** The plugin market's per-Agent install status flipped back and forth after a
  remote machine was added. A value changes only when its data changed: a refetch that returns the
  same data renders nothing new, and a slow remote keeps its last known value.

## Sources

The ideas above are distilled in our own words from these. None of their text is copied, and the
repo's own decisions override them where they differ (for example, the Vercel guidelines ask for
Title Case buttons; this repo uses sentence case and zh copy).

- Anthropic, `frontend-design` skill,
  [anthropics/skills](https://github.com/anthropics/skills/tree/main/skills/frontend-design).
  Apache-2.0. Ideas used: screenshot and critique your own build, structure must encode
  information, motion only to show what changed, remove one element before finishing.
- Vercel, `web-design-guidelines` skill
  ([vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)), which bundles the
  [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines). The
  guidelines are MIT. The skills repo states no licence of its own, and only the MIT guidelines'
  ideas are used: visible focus, labelled icon buttons, `min-w-0` truncation, short, average and
  long content, interactive states that raise contrast, and empty states.
- UI UX Pro Max,
  [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill).
  MIT. Ideas used: check dark-mode contrast independently, dividers visible in both modes, state
  changes without layout shift, one icon style per level.
- OneRedOak, `design-review` agent,
  [OneRedOak/claude-code-workflows](https://github.com/OneRedOak/claude-code-workflows/tree/main/design-review).
  MIT. Ideas used: the live environment first, a phased pass over interaction, viewports, polish,
  accessibility and robustness, a blocker-to-nit triage, problems described rather than prescribed,
  and a console check.
- Jakob Nielsen, [10 Usability Heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/)
  (Nielsen Norman Group). All rights reserved; NN/g allows use with credit. Ideas used: consistency
  and standards, visibility of system status, minimalist design, error recovery.
- Adam Wathan and Steve Schoger, [Refactoring UI](https://www.refactoringui.com/) (The UI Company).
  Commercial book, all rights reserved. Ideas used: hierarchy from weight and colour as well as
  size, more space between groups than within, spacing from a constrained scale, fewer borders.
- Apple, [Human Interface Guidelines: Layout](https://developer.apple.com/design/human-interface-guidelines/layout).
  All rights reserved. Ideas used: order by importance, alignment and indentation carry hierarchy,
  group with space or separators, progressive disclosure when choices pile up.
- Google, [Material Design 3: spacing](https://m3.material.io/foundations/layout/understanding-layout/spacing).
  No open content licence was found on the pages read. Idea used: spacing from one base increment.
