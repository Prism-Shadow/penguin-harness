/**
 * The RSI Loop section of the home page.
 *
 * Given no recorded run says what it came to at each step, the five steps stand alone, with no
 * figure and no word of a run. Given one does (here a made-up sample), its figures appear step by step
 * without moving anything. Given reduced motion, the picture is finished from the start.
 */
import { expect, test } from "@playwright/test";

const open = async (page, path) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("penguin-site.lang", "en"));
  await page.goto(path);
  return page.locator("section", { has: page.locator("#rsi-loop") });
};
const height = (section) => section.evaluate((node) => node.getBoundingClientRect().height);

test("the five steps stand complete without a recorded run", async ({ page }) => {
  const section = await open(page, "/");
  const steps = section.getByRole("listitem");
  await expect(steps).toHaveCount(5);
  await expect(section.getByText("One real run")).toHaveCount(0);
  await expect(section.getByRole("link", { name: "Watch the recorded runs" })).toHaveCount(0);
  await expect(section.getByRole("link", { name: "How each step works" })).toBeVisible();
});

test("a run's figures appear with their steps, and nothing moves", async ({ page }) => {
  const section = await open(page, "/?replay-sample");
  const score = section.getByRole("listitem").filter({ hasText: "Score" }).getByText("52 of 100");
  await expect(score.locator("..")).toHaveCSS("opacity", "0");
  const before = await height(section);
  await section.getByRole("list").scrollIntoViewIfNeeded();
  await expect(score.locator("..")).toHaveCSS("opacity", "1");
  expect(await height(section)).toBe(before);
  await section.getByRole("link", { name: "Watch the recorded runs" }).click();
  await expect(page.locator("#evolution-cases")).toBeInViewport();
});

test("with reduced motion the picture is finished from the start", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const section = await open(page, "/?replay-sample");
  const score = section.getByRole("listitem").filter({ hasText: "Score" }).getByText("52 of 100");
  await expect(score.locator("..")).toHaveCSS("opacity", "1");
  await expect(section.getByRole("listitem").filter({ hasText: "Upgrade" })).toContainText(
    "v1 → v2",
  );
});

for (const width of [1440, 900, 899, 390]) {
  test(`at ${width} px there is one list of five steps, and nothing sticks out`, async ({
    page,
  }) => {
    const section = await open(page, "/?replay-sample");
    await page.setViewportSize({ width, height: 900 });
    await expect(section.getByRole("listitem")).toHaveCount(5);
    await expect(section.getByText("v1 → v2").filter({ visible: true }).first()).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });
}
