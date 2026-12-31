/** The market's category strip pages without changing the selected tab or clipping its label. */
import { expect, test } from "@playwright/test";

const inView = (tab) =>
  tab.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [box.left + 2, box.right - 2].every((x) =>
      el.contains(document.elementFromPoint(x, box.top + box.height / 2)),
    );
  });

const hasInsetFocus = (target) =>
  target.evaluate((el) => {
    const style = getComputedStyle(el);
    const width = parseFloat(style.outlineWidth);
    return el.matches(":focus-visible") && width > 0 && parseFloat(style.outlineOffset) <= -width;
  });

for (const lang of ["en", "zh"]) {
  test(`overflow tabs page, follow keyboard selection and drop both arrows when they fit (${lang})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/lib.html?topic=tabs&theme=github&mode=light&lang=${lang}`);
    const example = page.getByTestId("scroll-tabs");
    const tabs = example.getByRole("tab");
    const back = example.getByRole("button", { name: /Show earlier tabs|向左查看更多标签/ });
    const forward = example.getByRole("button", { name: /Show more tabs|向右查看更多标签/ });
    await example.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    await expect(forward).toBeVisible();
    await expect(back).toHaveCount(0);
    await expect.poll(() => inView(tabs.first())).toBe(true);

    await forward.click();
    await expect(back).toBeVisible();
    await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
    await back.focus();
    await page.keyboard.press("Enter");
    await expect(back).toHaveCount(0);

    await tabs.first().focus();
    await page.keyboard.press("ArrowLeft");
    await expect(tabs.last()).toHaveAttribute("aria-selected", "true");
    await expect(forward).toHaveCount(0);
    await expect.poll(() => inView(tabs.last())).toBe(true);
    await expect.poll(() => hasInsetFocus(tabs.last())).toBe(true);
    await back.focus();
    await expect.poll(() => hasInsetFocus(back)).toBe(true);
    await tabs.last().focus();

    await example.evaluate((box) => (box.style.maxWidth = "none"));
    await expect(back).toHaveCount(0);
    await expect(forward).toHaveCount(0);
    await expect.poll(() => inView(tabs.first())).toBe(true);
    await expect.poll(() => inView(tabs.last())).toBe(true);
    await example.evaluate((box) => (box.style.maxWidth = "240px"));
    await expect(back).toBeVisible();
    await expect.poll(() => inView(tabs.last())).toBe(true);
    await page.keyboard.press("ArrowRight");
    await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
    await expect.poll(() => inView(tabs.first())).toBe(true);
  });
}

test("one oversized label cannot block the tabs that follow it", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 840 });
  await page.goto("/lib.html?topic=tabs&theme=modern&mode=light&lang=en&size=xl");
  const example = page.getByTestId("scroll-tabs");
  await example.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const tabs = example.getByRole("tab");
  const long = tabs.nth(1);
  const label = "Software Development";
  await long.locator("span").evaluate((el, text) => (el.textContent = text), label);
  const forward = example.getByRole("button", { name: "Show more tabs" });
  await forward.click();
  await expect.poll(() => inView(long)).toBe(true);
  await long.hover();
  await expect(page.getByTestId("tooltip")).toHaveText(label);
  await forward.click();
  await expect.poll(() => inView(tabs.nth(2))).toBe(true);
});
