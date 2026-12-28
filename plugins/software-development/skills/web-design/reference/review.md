# Look at the first screen again

Imagine the deployment list looks great on a laptop but the user still has to maximise it every time a build fails. Reproduce the split with the log open. Capture the **first viewport** and the actual pane at native size. Put the result beside the nearest working surface at the same scale, language and state. A full-page image is useful for rhythm but hides how far down the first decision sits.

## Measure a reference

Before coding, use Playwright to open a public page or an authorised version of the user's product. Match the [kind of page and task](references.md). Wait for relevant content and fonts. Capture the initial viewport and the result of a safe interaction at native resolution. Keep sensitive information out of captures and keep the files private.

Run this in the project's Playwright environment. Give `capture` a unique visible locator, such as the demo link, then use it on the matching control in your own build. For an embedded view select the element with `page.frameLocator(...)`. Keep the outer page in the screenshot to show how much room the host leaves.

```js
async function capture(page, target, path) {
  await target.waitFor({ state: "visible" })
  await target.evaluate(async el => { await el.ownerDocument.fonts.ready })
  const sample = await target.evaluate(el => {
    function measure(node) {
      const s = getComputedStyle(node)
      const { x, y, width, height } = node.getBoundingClientRect()
      return {
        x, y, width, height, font: s.fontFamily, weight: s.fontWeight,
        size: s.fontSize, line: s.lineHeight, gap: s.gap, margin: s.margin,
        padding: s.padding, radius: s.borderRadius, shadow: s.boxShadow,
        borders: [s.borderTop, s.borderRight, s.borderBottom, s.borderLeft],
        foreground: s.color, background: s.backgroundColor
      }
    }
    return [el, el.parentElement, el.nextElementSibling].map(n => n && measure(n))
  })
  await page.screenshot({ path, scale: "device" })
  return sample
}
```

For example, open `https://plausible.io/` with `page.goto` and pass `page.getByRole("link", { name: "View live demo", exact: true }).first()` to `capture`. The first link is beside the headline. A second link with the same name appears near the bottom. Compare the control and its parent. A button can have no shadow while its wrapper casts one. Read the rendered pixels behind transparent surfaces. For two stacked rows, subtract the bottom of the first from the top of the second to get the actual separation. A CSS gap alone misses margins.

Keep the URL, state, locale, theme and pane size with the evidence. Note which relationship helps the user and implement it with local tokens. If the real view cannot be opened, try an accessible equivalent. Explicitly distinguish a supplied brief, a source-code default and a browser observation.

## Try the record that will expose the problem

Keep a wide window open and drag the real divider slowly in both directions. Watch where two names that differ only at the end become identical, where the primary action leaves the screen or where a second scrollbar appears. Try long translated labels and an unbroken identifier. If the host is unavailable, simulate a short pane such as 320 × 480 inside the page and say that it was a simulation.

Reopen that same record by keyboard. Interrupt the request, retry and go back. Did the action affect the right record exactly once? Did you lose the selection, draft or scroll position? Use Escape to close the top overlay and find the focus indicator again. Try touch independently. A control reachable only by hover or dragging needs another path.

For example, enable touch without resizing the pane. A taller toolbar and larger tap targets can push the bottom of a button past the fold even when its label is visible. Compare the full hit area with the visible bounds. If this is the next action, try moving supporting history below it or removing an extra heading. Keep the target generous. When scrolling is necessary, make sure the entire action can be brought into view.

A different problem may appear when the *window* shrinks. Compare desktop (1440 × 900 and 1024 wide), tablet (768) and phone (390 × 844). Exercise reflow at 320 CSS pixels and text enlarged to 200%. Focus the last invalid field with the phone keyboard open. Compare the weakest text and focus colours against their real backgrounds in the supported themes. Can the user still distinguish selection, focus and error without hue?

## Measure the pane

In DevTools, select the panel document or iframe. Paste this read-only helper in the console, then call it with elements and selectors from the actual page. Use a stable, fully loaded state. The rows selector should match repeated records inside the scrolling region. Insets are the measured parts of that region obscured by sticky content. Leave them at zero for a separate header and footer.

```js
function inspectPane(pane, scroller, rows, action, coveredTop = 0, coveredBottom = 0) {
  const rect = el => el.getBoundingClientRect()
  const box = rect(scroller)
  const start = box.top + scroller.clientTop
  const top = Math.max(0, rect(pane).top, start + coveredTop)
  const bottom = Math.min(innerHeight, rect(pane).bottom,
    start + scroller.clientHeight - coveredBottom)
  const items = [...scroller.querySelectorAll(rows)].map(rect).filter(r => r.height > 0)
  const a = rect(action)
  const hit = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2)
  const style = getComputedStyle(action)
  return {
    paneClient: [pane.clientWidth, pane.clientHeight],
    usableHeight: Math.max(0, bottom - top),
    completeRowsY: items.filter(r => r.top >= top && r.bottom <= bottom).length,
    firstRowHeight: items[0]?.height,
    extraWidth: [document.documentElement, pane, scroller].map(el => el.scrollWidth - el.clientWidth),
    actionBox: [a.width, a.height],
    actionCentreExposed: !!hit && action.contains(hit),
    actionType: [style.fontSize, style.lineHeight, style.fontWeight],
    actionSpace: [style.padding, style.borderRadius]
  }
}
```

For example, adapt `inspectPane(document.querySelector('aside'), document.querySelector('.runs'), '[data-run]', document.querySelector('aside button.retry'))`. Compare the result with the [worked example](layout.md) and a sibling. A nonzero width delta deserves inspection, including clipped content under `overflow: hidden`. Local horizontal scrolling can be correct for a wide table. A centre hit cannot prove label visibility, focusability or delivery of an action. Verify all edges, sticky overlaps and the resulting state by hand. For a virtual keyboard, also inspect the visual viewport.

## Interrupt a refresh

In the [routing board](layout.md#a-routing-dashboard-beside-chat), select an option and begin a reply. Delay a background response, then change another task while the cursor is mid-word. Check during the wait as well as after it. A screenshot once the request ends can hide a blank frame and a lost selection.

In a Playwright test import `expect` from `@playwright/test`. Pass a text input or textarea locator, a callback that starts the delayed refresh and waits until it is pending, and one that releases the response and waits for a visible update elsewhere. Neither callback should move focus.

```js
async function duringRefresh(field, start, finish) {
  await field.fill("Review both links")
  await field.evaluate(el => el.setSelectionRange(7, 11))
  const original = await field.elementHandle()
  try {
    for (const step of [start, finish]) {
      await step()
      await expect(field).toBeVisible()
      await expect(field).toBeFocused()
      await expect(field).toHaveValue("Review both links")
      expect(await field.evaluate((el, previous) => el === previous, original)).toBe(true)
    }
    await field.page().keyboard.type("all")
    await expect(field).toHaveValue("Review all links")
  } finally {
    await original.dispose()
  }
}
```

Assert that copying the answer writes the expected text and sends nothing. Use a test account and synthetic links. Check a long task with several PRs, no outstanding work, a missing field and a malformed response. A failed refresh must leave the usable tasks accessible.

For this board, compare the actual sidebar and native screenshots at 390, 768, 1024 and 1440px in Chinese and English, light and dark. Review each beside the previous version and a neighbouring page. Test the first dark frame on a cold load. If feedback says the board is noisy, remove one competing treatment, repeat the same task and check whether the next action stands out. Rerun the assertions and retake the affected views after each revision.

## Make one change you can judge

If very little fits, inspect the repeated line boxes, margins and frames before shrinking text. Disable the outer wrapper or turn off one row's padding in DevTools. If width is the issue, try allowing the text track to shrink and moving the rare action into details. If both scrollbars move, trace the height through the flex or grid ancestors. Fix the cause in the component and reopen the exact same view.

Repeat the visual comparison after the fix. Also render the empty and failed states, since removing data can remove the only route back. A useful review note says what the person could not do, what changed and what happened on the second attempt. Report only what you observed.

## Browser options

Use the project's dev server or serve a static directory locally. Keep captures in scratch space. When `penguin browser status` reports `available`, the user can see the tab. It runs on their machine. If it cannot reach your address, use a local headless browser.

```sh
penguin browser open <url>
penguin browser screenshot -o shots/desktop.png
penguin browser cdp Emulation.setDeviceMetricsOverride --params '{"width":390,"height":844,"deviceScaleFactor":2,"mobile":true}'
penguin browser cdp Emulation.setEmulatedMedia --params '{"features":[{"name":"prefers-color-scheme","value":"dark"}]}'
penguin browser screenshot -o shots/phone-dark.png
penguin browser cdp Emulation.clearDeviceMetricsOverride
penguin browser cdp Emulation.setEmulatedMedia --params '{"features":[]}'
```

Alternatively use the project's Playwright or an installed Chromium. For example, `npx playwright screenshot --viewport-size=390,844 --color-scheme=dark <url> shots/phone-dark.png`. Add `--full-page` for a separate view of the whole page.

Open each capture with `read_file`. If the Project's vision model describes it, ask where the eye lands, whether labels clip and what looks unfinished. Check the console and the tail of the dev server log and fix errors. If rendering is unavailable, review the code, name the specific unverified interaction and say what remains to be seen.
