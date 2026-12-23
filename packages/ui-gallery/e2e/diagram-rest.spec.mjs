/**
 * A diagram a little too wide for its column comes to rest.
 *
 * Its drawing never gets smaller than its labels can be read at (`--mermaid-floor`). In a column
 * where that fits only without the well's padding, the padding gives way. Once, the decision looked
 * at the width the padding itself had just changed: the page then laid itself out 360 times a
 * second, for as long as the diagram was on screen.
 *
 * The component library's content board (`lib.html?topic=content`) holds a diagram in a reply.
 *
 * - Given the smallest, the normal and the largest text size, in every column from narrower than
 *   the drawing to wider than the drawing with its padding, the page does no layout at rest, and
 *   the drawing scrolls sideways only where it is wider than the column.
 */
import { expect, test } from "@playwright/test";

const REST_MS = 200;

for (const size of ["xs", "m", "xl"]) {
  test(`a diagram rests in a column of any width at text size ${size}`, async ({ page }) => {
    await page.goto(`/lib.html?topic=content&theme=modern&mode=light&lang=en&size=${size}`);
    const well = page.locator('[data-slot="mermaid-scroller"]').first();
    // It is drawn when it comes near the screen.
    await page.locator('[data-slot="mermaid"]').first().scrollIntoViewIfNeeded();
    await expect(well.locator("svg")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const layouts = async () => {
      const { metrics } = await cdp.send("Performance.getMetrics");
      return metrics.find((m) => m.name === "LayoutCount").value;
    };
    const { floor, padding } = await well.evaluate((el) => {
      const { paddingLeft, paddingRight } = getComputedStyle(el);
      return {
        floor: parseFloat(getComputedStyle(el).getPropertyValue("--mermaid-floor")),
        padding: parseFloat(paddingLeft) + parseFloat(paddingRight),
      };
    });

    const restless = [];
    const cut = [];
    for (let width = floor - 4; width <= floor + padding + 6; width += 2) {
      const box = await well.evaluate(async (el, width) => {
        const figure = el.closest('[data-slot="mermaid"]');
        figure.style.width = `${width}px`;
        // As wide as asked, borders or not.
        figure.style.width = `${width + width - el.clientWidth}px`;
        for (let n = 0; n < 4; n += 1) await new Promise(requestAnimationFrame);
        return { inner: el.clientWidth, scrolls: el.scrollWidth > el.clientWidth };
      }, width);
      const before = await layouts();
      await page.waitForTimeout(REST_MS);
      const count = (await layouts()) - before;
      // One or two may still be the page's own; a diagram that does not settle takes six a frame.
      if (count > 5) restless.push(`${width} px: ${count} layouts in ${REST_MS} ms`);
      if (box.scrolls !== box.inner < floor) cut.push(`${width} px, the drawing ${floor} px`);
    }
    expect(restless).toEqual([]);
    expect(cut).toEqual([]);
  });
}
