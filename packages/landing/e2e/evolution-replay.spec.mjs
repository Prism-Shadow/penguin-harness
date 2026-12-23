/**
 * Recorded runs of Self-Evolution Mode on the home page, played on the made-up samples.
 *
 * Given the section comes on screen, the conversation plays by itself, can be paused and replayed,
 * and ends with the answer and the card of the run's outcome in view; another case starts from its
 * own first message. Given reduced motion, it is finished from the start. The page around it never moves, and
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

const inView = async (section, locator) => {
  const [box, frame] = [
    await locator.boundingBox(),
    await section.getByRole("region").first().boundingBox(),
  ];
  return box !== null && box.y >= frame.y - 1 && box.y < frame.y + frame.height - 40;
};

/** The card that says how the run ended. The one of the better result comes before it. */
const card = (section) =>
  section
    .locator('[data-floe="Evolution"]', {
      has: section.page().locator('[data-outcome]:not([data-outcome="running"])'),
    })
    .last();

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
  // The better answer takes the first one's place, and its card has the scores.
  await expect(section.getByText("Final answer")).toBeVisible({ timeout: 40_000 });
  await expect(card(section)).toBeInViewport({ timeout: 40_000 });
  const replay = section.getByRole("button", { name: "Replay" });
  await expect(replay).toBeVisible({ timeout: 20_000 });
  await expect(card(section)).toContainText("sample-lesson");
  await expect(passed).toBeVisible();
  // It is much shorter than the run, and says how long that took.
  await expect(section.getByText("Real run time 1:07:23")).toBeVisible();
  expect(await inView(section, section.getByText("Conclusion: the sample figure is 200"))).toBe(
    true,
  );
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
  for (const [tab, outcome, answer] of [
    ["退票客服机器人", "improved", "最终答案"],
    ["离职结算", "rolled_back", "最终答案"],
    ["机票燃油费", "kept", "初版答案"],
    ["苏州无锡一日游", "rolled_back", "初版答案"],
  ]) {
    await section.getByRole("tab", { name: tab }).click();
    await expect(card(section).locator("[data-outcome]")).toHaveAttribute("data-outcome", outcome);
    expect(await inView(section, card(section))).toBe(true);
    expect(await inView(section, section.getByText(answer, { exact: true }))).toBe(true);
    // Only a bot is run against check conversations; the page says how many it passed.
    await expect(section.getByText("通过了 12 段检验对话中的 10 段")).toHaveCount(
      tab === "退票客服机器人" ? 1 : 0,
    );
  }
  expect(asked).toEqual([]);
});

test("a folded answer can be opened and read to its end", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const section = await open(page);
  const last = section.getByText("This is a sample note").last();
  await section.getByRole("button", { name: "Show all" }).last().click();
  await last.scrollIntoViewIfNeeded();
  expect(await inView(section, last)).toBe(true);
  await section.getByRole("button", { name: "Show less" }).click();
  await expect(section.getByRole("button", { name: "Show all" })).toHaveCount(2);
});

test("the cases can be walked with the arrow keys", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const section = await open(page);
  await section.getByRole("tab", { name: "Refund bot" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(section.getByRole("tab", { name: "Final pay" })).toBeFocused();
  await expect(section.getByText("A Los Angeles design studio")).toBeAttached();
});
