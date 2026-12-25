# UI review in a real browser

## Try the task before coding

In Playwright, open the product the user already works in. On a board, find a task with a
long title and several PRs. Which PR still needs review? If you lack access, try the same
task in a comparable working product and say which one you inspected. For a landing page,
visit the official marketing site and follow the headline's promise to the demo or download.

Use public pages or authorised views. Keep sensitive data out of captures, recordings
and traces. Store reference PNGs privately outside the PR. Separate
figures the user supplied from browser measurements. Note the pane size and state.

With the deciding label in view and the data settled, pass unique Playwright locators for
the label and its row to this helper. Supply a private PNG path only when capture is allowed.

```js
async function inspectTask(label, row, path) {
  const measure = (locator) =>
    locator.evaluate((el) => {
      const s = getComputedStyle(el);
      const { x, y, width, height } = el.getBoundingClientRect();
      return {
        x, y, width, height,
        font: s.fontFamily, size: s.fontSize, weight: s.fontWeight, lineHeight: s.lineHeight,
        margin: s.margin, padding: s.padding, gap: s.gap, radius: s.borderRadius,
        borders: [s.borderTop, s.borderRight, s.borderBottom, s.borderLeft],
        color: s.color, background: s.backgroundColor, shadow: s.boxShadow,
      };
    });
  await row.waitFor();
  await label.waitFor();
  await label.evaluate(async (el) => { await el.ownerDocument.fonts.ready; });
  const result = { label: await measure(label), row: await measure(row) };
  if (path) await label.page().screenshot({ path, scale: "device" });
  return result;
}
```

Compare adjacent bounds to see how much space the margins and gap actually left. For a
translucent row, sample the rendered backdrop beside the text in the PNG. Compare the
screenshots of the same task side by side. If repeated padding pushes the last PR out of
view in Penguin, try the reference's shared gutter with Penguin's spacing tokens. Count
the complete links still visible before changing the type size.

## Reproduce the work on the pushed branch

**Push the PR first. Review every UI change on the pushed branch before reporting it.**
Use the [component conventions](component-rules.md) and the development skill's
[design guidance](../../penguin-harness-dev/reference/ai-slop.md) as the basis for review.

Use Playwright Chromium on the designated test host. For the app, run a temporary spec
through `env SRV_PORT=<free> MOCK_PORT=<free> bash packages/web/e2e/run.sh <spec>`
with free ports from `ss -tln`. The harness builds the real app, starts the mock model
and server with temporary data, and seeds credentials for `e2e/auth.mjs`. Build
`@prismshadow/penguin-ui` first if it fails to resolve. For a manual run follow
`penguin-harness-manual-test`, isolate the data root and leave the first-login link untouched.

Give the account enough real content to make choices difficult. Run the same task on
`origin/main` and the branch. Put a neighbouring page through the same interaction for
each changed control. Compare header search with Agents or Models, a row and its menu with
the Session list, a tile with App Center. Use matching data, theme, locale and pane dimensions.

Capture native PNGs at **1440 and 1024 CSS pixels wide**, adding **390** for responsive
layouts. For boards capture **390, 768, 1024 and 1440**. Also measure the actual host
after the shell takes its share. The [routing dashboard](product-layout.md#deciding-what-needs-you-in-a-routing-dashboard)
has **380–390 × 850–900 CSS pixels** available inside its frame. At each width, cross **deviceScaleFactor 1
and 2** with **light and dark, zh and en**.

In the app use `setAccountPrefs` from [account-prefs.mjs](../../../../packages/web/e2e/account-prefs.mjs)
after login and before navigation. Include `github` (Primer) and at least the other pack
most likely to break. Frost (`modern`) exposes translucency and pill radii, Console (`geek`)
monospace widths, and Doodle (`doodle`) pen edges and wide glyphs. Use **all four** for
`packages/ui` or theme CSS changes. Public sites use their own appearance controls.

Keep the window still while dragging a split. Capture the narrow and expanded panes and
look on either side of each layout change. Repeat at 390 and 1024 with XL app text
(`textSize: "xl"`) in both languages. Higher screenshot resolution leaves the layout
unchanged, so check [text enlargement](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html)
separately.

## Read each screenshot beside its neighbour

Open every PNG at original size yourself. At 1×, see where your eye lands first. Does the
page give the most useful thing the most attention? A search box taller than the adjacent
controls can look like the purpose of a page. In [App Center](product-layout.md), the
heading and alignment tell you where the recent apps end and the catalogue starts.
Check that related labels and actions [share edges](https://developer.apple.com/design/human-interface-guidelines/layout),
with [less space inside a group](https://www.refactoringui.com/) than between groups. Look for a
redundant border, badge or [gradient](component-rules.md#gradients-only-where-they-have-a-job)
competing with the content. Inspect tight joins and corners at 3–4×.

Use the helper in the spec to measure each changed control and its Penguin counterpart.
Match the icon size, position and wording as well as the computed styles. Explain any
deliberate difference in the PR.

Measure inside the frame. Subtract padding and fixed controls from the pane's `clientHeight`.
Compare the resulting visible area with the complete rows or values the task needs. A second
result under a sticky footer can make comparison impossible even with no horizontal overflow.
Check a long translation and an unbroken ID. Keep a truncated name available in full, button
labels whole and recovery text readable. Trace an unexpected `scrollWidth > clientWidth` to
its source. Pan wide content inside its table, canvas or dedicated strip. Scroll the active
pane without moving the shell.

## Try to interrupt the task

Capture hover, keyboard focus and the menu or popup open. Move between them with Tab and
exercise Enter, Space and Escape where applicable. Focus should remain visible and return
when the popup closes. Check icon-only actions for an accessible name and tooltip, then use
each action. For switches and checkboxes, shoot the explanation open and closed. Keep
[meaning behind the question mark](component-rules.md#explanatory-text-semantics-disclose-formatting-stays)
and leave only state or caution visible. Watch for an action moving the label as it appears.

Measure [text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
over the actual surface in each mode, including muted hints on wallpaper. Aim for 4.5:1 or
better for ordinary text, 3:1 for large text and [essential visual cues](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).
Distinguish selected, hover, focus and disabled states. Check the [clickable area and spacing](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
against the 24 × 24 CSS pixel minimum or an applicable exception.

Try the same short pane with touch enabled. A coarse pointer can change target sizes
and wrap the toolbar while the viewport stays exactly the same. Compare the bottom of
the action with the visible scroll area. If only the label fits, move secondary detail
or let the controls scroll fully into view. Preserve the clickable area.

Capture empty, loading and failed states. An empty view should suggest a useful next step.
Try the long task again with a missing reviewer and a broken PR link. Can you still find
and open the other PRs?

Reload twice and refetch. A slow remote once made installed plugins flicker between states.
Show local data immediately and keep the last known value in place until it changes,
preserving a [clear system status](https://www.nngroup.com/articles/ten-usability-heuristics/).
Reserve space for a slow result and skip skeletons for instant reads.
Follow [the failure policy](component-rules.md#failures-offer-the-report),
retry and check the draft survives. Listen to `page.on("console")` throughout and resolve
errors and warnings.

Try a background refresh halfway through editing. Pass a text input or textarea locator
in a test account and a callback that triggers the refresh and waits for a visible change
elsewhere in the results. The next keystroke should still replace the selected word.

```js
import { expect } from "@playwright/test";

async function checkDraft(field, refresh) {
  await field.fill("review diff");
  await field.evaluate((el) => el.setSelectionRange(7, 11));
  await refresh();
  await expect(field).toBeFocused();
  await field.page().keyboard.type("changes");
  await expect(field).toHaveValue("review changes");
}
```

Inspect [motion](component-rules.md#motion-what-opens-folds-what-resizes-moves) at 0.1× in
every pack, including frames during a nested fold or resize. Confirm the resting layout
with reduced motion.

## Finish the review

Describe the effect on the person using the page. Pair the screenshot with the file and line,
as in [Vercel's review skill](https://github.com/vercel-labs/agent-skills/blob/main/skills/web-design-guidelines/SKILL.md).
Follow [OneRedOak's design review](https://github.com/OneRedOak/claude-code-workflows/tree/main/design-review)
in judging severity by the effect on the task. Broken or unreadable work blocks delivery.
Resolve unclear grouping and unintended differences from sibling controls before review.
Minor polish may follow up.

When someone says “the last PR disappears”, reproduce it at their pane width. If the
toolbar wraps, measure the visible pane and the last link's bounds, then assert the
whole link stays in view. Fix it on the branch, push and repeat the same measurements,
screenshots and assertions. Keep the temporary spec and PNGs out of git. Put durable paths
to shareable Penguin before and after shots in the PR and explain any remaining issue
there before reporting.

## Further reading

For the visual choices behind that review, see Anthropic's [frontend-design](https://github.com/anthropics/skills/tree/main/skills/frontend-design)
(Apache-2.0) on giving a page its own identity and [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill)
(MIT) on contrast and layout stability. The [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines)
(MIT) and [OneRedOak's design review](https://github.com/OneRedOak/claude-code-workflows/tree/main/design-review)
(MIT) inform the interaction and browser review above. For spacing, compare
[Material's layout guidance](https://m3.material.io/foundations/layout/understanding-layout/spacing)
with the active theme's spacing unit. Follow Penguin's own conventions where advice differs.
