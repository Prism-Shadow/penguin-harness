/**
 * Recorded runs of Self-Evolution Mode on the home page, played on the made-up samples.
 *
 * Given the section comes on screen, the conversation plays by itself, can be paused and replayed,
 * and ends with the card of the run's outcome in view; another case starts from its own first
 * message. Given reduced motion, it is finished from the start. The page around it never moves, and
 * nothing is asked of a model or another host.
 */
import { expect, test } from "@playwright/test";

const open = async (page, lang = "en") => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), lang);
  await page.goto("/?replay-sample");
  const section = page.locator("section", { has: page.locator("#evolution-cases") });
  await section.getByRole("tabpanel").scrollIntoViewIfNeeded();
  // The renderer is many modules on a cold dev server.
  await expect(section.getByRole("region", { name: /Replay of a run|运行回放/ })).toBeVisible({
    timeout: 45_000,
  });
  return section;
};
test.setTimeout(120_000);

/** The card that says how the run ended. A run in progress shows cards too. */
const card = (section) =>
  section.locator('[data-floe="Evolution"]', {
    has: section.page().locator('[data-outcome]:not([data-outcome="running"])'),
  });

test("a run plays to its result by itself, and can be paused and replayed", async ({ page }) => {
  const section = await open(page);
  await expect(section.getByText("Write a refund bot")).toBeVisible();
  await expect(card(section)).toHaveCount(0);
  // How the delivered bot did is not told before there is one.
  const passed = section.getByText("passed 10 of 12 check conversations");
  await expect(passed).toBeHidden();
  const height = await section.evaluate((node) => node.getBoundingClientRect().height);

  await section.getByRole("button", { name: "Pause" }).click();
  const messages = section.locator(".md-body");
  const shown = await messages.count();
  // Longer than any wait between two messages.
  await page.waitForTimeout(2500);
  expect(await messages.count()).toBe(shown);

  await section.getByRole("button", { name: "Play", exact: true }).click();
  await expect(card(section)).toBeInViewport({ timeout: 40_000 });
  const replay = section.getByRole("button", { name: "Replay" });
  await expect(replay).toBeVisible({ timeout: 20_000 });
  await expect(card(section)).toContainText("sample-lesson");
  await expect(passed).toBeVisible();
  expect(await section.evaluate((node) => node.getBoundingClientRect().height)).toBe(height);

  await replay.click();
  await expect(card(section)).toHaveCount(0);
});

test("reduced motion shows each run finished, whatever came of it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const asked = [];
  page.on("request", (request) => {
    if (!/^(GET|HEAD)$/.test(request.method())) asked.push(request.url());
  });
  const section = await open(page, "zh");
  await expect(section.getByRole("button", { name: /播放|暂停|重播/ })).toHaveCount(0);
  for (const [tab, outcome] of [
    ["退票客服机器人", "improved"],
    ["离职结算", "rolled_back"],
    ["机票燃油费", "kept"],
  ]) {
    await section.getByRole("tab", { name: tab }).click();
    await expect(card(section).locator("[data-outcome]")).toHaveAttribute("data-outcome", outcome);
    await expect(card(section)).toBeInViewport();
    // Only a bot is run against check conversations; the page says how many it passed.
    await expect(section.getByText("通过了 12 段检验对话中的 10 段")).toHaveCount(
      tab === "退票客服机器人" ? 1 : 0,
    );
  }
  expect(asked).toEqual([]);
});

test("the cases can be walked with the arrow keys", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const section = await open(page);
  await section.getByRole("tab", { name: "Refund bot" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(section.getByRole("tab", { name: "Final pay" })).toBeFocused();
  await expect(section.getByText("A Los Angeles design studio")).toBeAttached();
});
