/**
 * Given a long homepage, its pictures are drawn in the page: no second app is loaded behind them.
 * Given a scrolled page, Back to top returns to the heading, restores keyboard focus and hides.
 * Given a phone, nothing floats over the page.
 * Given reduced motion, returning to the top is immediate.
 */
import { test, expect } from "@playwright/test";

for (const [width, lang, label] of [
  [1440, "en", "Back to top"],
  [820, "zh", "回到顶部"],
]) {
  test(`draws its own pictures and offers a return to the heading (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), lang);
    await page.goto("/");
    const top = page.getByRole("button", { name: label, exact: true });
    await expect(top).toHaveCount(0);
    await expect(page.locator("#community")).toBeAttached();
    // Past the RSI Loop, whose tall picture on a narrow screen keeps the button away.
    await page.locator("#adapters").scrollIntoViewIfNeeded();
    await expect(top).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
    await top.focus();
    await top.press("Enter");
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await expect(page.locator("#home-top")).toBeFocused();
    await expect(top).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

test("returns instantly under reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("penguin-site.lang", "zh"));
  await page.goto("/");
  await expect(page.locator("#home-top")).toBeVisible();
  await page.evaluate(() => scrollTo({ top: 2000, behavior: "instant" }));
  const top = page.getByRole("button", { name: "回到顶部", exact: true });
  await expect(top).toBeVisible();
  await top.click();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(page.locator("#home-top")).toBeFocused();
});

test("nothing floats over the page on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator("#community").scrollIntoViewIfNeeded();
  await expect(page.locator("#community")).toBeInViewport();
  const floating = await page.evaluate(
    () =>
      [...document.querySelectorAll("body *")].filter(
        (el) =>
          el.checkVisibility({ visibilityProperty: true }) &&
          getComputedStyle(el).position === "fixed" &&
          getComputedStyle(el).pointerEvents !== "none",
      ).length,
  );
  expect(floating).toBe(0);
});
