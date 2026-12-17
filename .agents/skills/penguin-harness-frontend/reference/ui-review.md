# UI review: look at the real page before you report

Typecheck, unit tests and the de-slop scanner prove that a UI change compiles and follows the
written rules. None of them sees the page. App Center search in
[#2074](https://github.com/Prism-Shadow/penguin-harness/pull/2074) passed every check and still
shipped an oversized search box unlike the Agents page's, beside a 最近使用 row that did not read
as a group. The owner found it in the first screenshot they opened. This page is the step that
would have caught it: **every UI change is reviewed in a real browser by the agent that made it,
after the PR is up and before the work is reported done.**

It does not replace the rules in `SKILL.md` or `penguin-harness-dev/reference/ai-slop.md`. It is
how you check that you followed them, plus the visual questions no rule spells out: does this
look like its neighbours, and does the grouping read at a glance?

## The process (mandatory for any UI change)

1. **Push the PR first.** Review the code that the owner will see, not a local draft. The
   screenshots below are taken from the pushed branch.
2. **Start the real app on vps4.** Do not start it on the local box. Use the web e2e harness
   (`packages/web/e2e/run.sh`). It builds the app, starts the mock LLM and the server on a temp data
   root, and seeds the admin password that `e2e/auth.mjs` signs in with. Write a throwaway spec
   that is never committed (name it after your topic) and run it through
   `vps3-vitest.sh <wt> <name> -- env SRV_PORT=<free> MOCK_PORT=<free> bash packages/web/e2e/run.sh <spec>`
   (pick free ports with `ss -tln`; the defaults may be taken on the shared box, and if the web
   build cannot resolve `@prismshadow/penguin-ui`, build that package first). To click through the app by
   hand instead, follow the `penguin-harness-manual-test` skill: use its own data root, never
   `~/.penguin`, and never open the first-login link. Seed the data the page needs (Agents, apps,
   machines) so it looks like a real account, not an empty install.
3. **Shoot the changed pages in a real browser.** Use Playwright Chromium, headless or headed, at
   these settings:
   - widths 1440 and 1024 (plus 390 if the page is responsive), at `deviceScaleFactor` 1 and 2;
   - light and dark;
   - at least two theme packs, set through `setAccountPrefs` (`e2e/account-prefs.mjs`).
     `github` (Primer) is required, plus the pack the change is most likely to break: `modern`
     (Frost) for translucency and pill radii, `geek` (Console) for monospace widths, `doodle` for
     the pen edge and wider glyphs. Use all four when the change touches `packages/ui` or theme CSS;
   - zh and en.

   Shoot the interaction states a resting page hides: hover, keyboard focus, an open menu or popup,
   the empty, loading and error states, and the longest real string. For anything that opens, folds
   or resizes, also follow "Check motion in motion" in `SKILL.md`.
4. **Look at every screenshot yourself, full size.** Open each PNG with the Read tool, not just the
   test's pass line. Zoom (crop 3–4×) wherever two controls meet. Ask whether the owner would call
   it ugly, and check the result against the checklist below.
5. **Compare each changed control with its nearest sibling.** For every control the diff adds or
   restyles, find the closest page that already has the same kind of control. A search box compares
   with the Agents or Models header search, a list row with the Session list, a tile with the App
   Center grid, a menu with the Session row's menu. They must match: same height, radius, padding,
   font size and weight, icon rung, and placement. Measure them; do not judge by eye (see
   "Measuring a sibling" below). A difference must be a decision you can state in one sentence in
   the PR.
6. **Fix, re-shoot, and only then report.** Every finding gets fixed on the branch, then shot again
   in the same matrix. List the before shots (the same spec run on `origin/main`) and the after
   shots in the PR description, by path. Keep them in a durable folder outside the repo, such as
   the round's `_coord/` folder when there is one, and never commit them. If something stays
   unfixed, the PR says so and why.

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

Height, radius, padding and font size should be equal. A mismatch usually means a fixed `h-*`, a
`text-*` class on a control, or a `base` rung where `sm` belongs (`SKILL.md`, "Control sizes").

## The checklist

Each item says how to check it. The repo rules it leans on are in `SKILL.md` and `ai-slop.md`.
Where a general guideline disagrees with them, the repo rules win.

- **Consistent with sibling pages.** Same kind of control, same look: measure it against the nearest
  sibling (step 5). Same words for the same action across pages (one verb from the button to its
  toast).
- **Visual hierarchy.** Squint at the 1x shot: the one thing the page is for should stand out first.
  Hierarchy comes from scale, weight and muted ink, not from colouring scattered words.
- **Grouping.** Each group needs a visible header or a rule, and more space between groups than
  inside a group. If you cannot tell where one group ends without reading the items, it fails. A
  header row (`最近使用` and the rest) needs a clear heading and a gap that is bigger than the gap
  between rows.
- **Spacing rhythm.** Gaps come from the Tailwind scale and `ICON_GAP`, never arbitrary values. In
  the shot, the same relationship (label to field, row to row) has the same gap everywhere on the
  page.
- **Alignment to a grid.** Lay a ruler (or read `getBoundingClientRect().left`) across rows. Icons,
  titles and controls in a column share one x. A new section's left edge meets the page's existing
  edge. Rows in one sidebar section align with the rows of the next.
- **Control sizing.** Inputs, selects and buttons in one toolbar have the same height (`sm` rung);
  a search box is as large as its siblings' search boxes, not larger.
- **Density.** A pane is sized to its rows. Rows are one line (logo, name, the library's pills, no
  raw ids). There is no empty half-screen beside short rows and no wall of controls: count the
  controls in the main path and justify each one.
- **Few controls, quiet chrome.** Status is an icon plus a tooltip or a labelled pill, never red
  prose or a bare dot. Icon buttons are flat. A menu holds the actions that are actually used, and
  each must work. Secondary actions live where they belong (settings, the detail page), not in
  every row.
- **Toggles explain behind the "?".** For every switch and checkbox the diff touches: nothing
  under its name says what it means, changes or when it applies — that is in the "?" beside the
  name, and the only visible line is its current state or a caution. Shoot the "?" open as well as
  closed. `test/toggle-explanation.test.ts` catches the hand-built shapes; this catches wording
  that slipped into a `status`.
- **Empty, loading and error states.** Shoot each one. Empty says what to do. Loading reserves the
  final layout (no skeleton for a local read that answers at once). An error says what happened in
  plain words and offers the report. Local data never waits for a remote read.
- **No text jumping.** Reload the page twice and trigger a refetch: a shown value changes only when
  its data changed. Labels keep a stable width, lists do not reorder, and a hover-revealed control
  does not shift its row.
- **Hover, focus and keyboard.** Tab through the changed area in the browser. Every control is
  reachable, shows a visible `focus-visible` ring, and works with Enter, Space and Esc. Icon-only
  buttons carry an `aria-label` and a tooltip, and hover raises contrast rather than adding a fill.
- **Truncation and overflow, zh and en.** Use the longest real string in both languages. Text
  truncates with an ellipsis inside its row (`min-w-0` on the flex child), buttons keep their label
  on one line, and nothing widens a card or adds a second scrollbar.
- **Contrast in dark mode.** Check dark separately; never assume the light values carry over. Body
  text stays readable, muted text is still legible, and dividers and control borders stay visible.
  Selected, hover and disabled states are as distinguishable as in light.
- **Themes.** Every colour, radius and shadow comes from tokens, so the change looks native in each
  pack you shot. Watch Frost's pill radius on non-square boxes, Console's monospace widths, and
  Doodle's pen edge and wider glyphs.
- **Icons.** Glyphs come from `GlyphIcon` at an `ICON_SIZE` rung, one stroke weight, and one style
  (outline or filled) per level. App icons take their form by place: the tactile tile on a system
  colour in the App Center, and the bare line glyph in the sidebar, the "+", the floating ball and
  the dock.
- **Gradients and decoration.** If a gradient, glow, shadow or badge is in the shot, name its job
  (data shape, state, the one emphasis). Otherwise remove it. Try removing one more element before
  you finish.
- **Motion.** Slow it to 0.1× and look at the frames in between in each theme pack. What opens
  folds through `Fold`, what resizes moves through layout motion, nothing else moves on load, and
  reduced motion comes to rest in the right place.
- **Console.** The page logs no errors or warnings while you click through it. Read
  `page.on("console")` in the spec.

## Common failures we shipped

- **An oversized search box**
  ([#2074](https://github.com/Prism-Shadow/penguin-harness/pull/2074)). The App Center's search
  was oversized and unlike the Agents page's `Input size="sm"`, and the 最近使用 row had no
  clear separation from the other apps. Tests passed; the sibling comparison and the
  grouping check would have caught both.
- **Monochrome app icons rejected as too restrained.** One neutral tile for every app in the App
  Center was turned down (owner: 「太克制」). The App Center tile keeps a per-app system colour from
  the one curated palette.
- **Coloured tiles in the sidebar rejected**
  ([#2076](https://github.com/Prism-Shadow/penguin-harness/pull/2076)). Putting the App Center's
  tactile tile into sidebar rows, the "+" and the floating ball made the chrome noisy. Those places
  use the bare line glyph. The App Center is the one place for the tile.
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
