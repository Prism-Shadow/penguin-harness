/** How it runs, and taking part, on the Harness Map's page: measured, not looked at. */
import { expect, test } from "@playwright/test";

const runs = (page) => page.locator(".runs");
const drawing = (page) => runs(page).locator(".runs-drawing:visible");
const step = (page, name) => runs(page).locator(".runs-steps").getByRole("button", { name });
const route = (page, name) => runs(page).getByRole("tab", { name, exact: true });
const agent = (page, index) => drawing(page).locator(".runs-agent").nth(index);

async function open(page, { locale = "en", width = 1440, path = "/map/" } = {}) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(page.locator(".runs-steps li").first()).toBeVisible();
  await expect(page.locator(".take-task").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** What is wrong with the drawing: texts that touch, are cut, or are crossed by a line. */
const untidy = (page) =>
  page.evaluate(() => {
    const root = [...document.querySelectorAll(".runs-drawing")].find((one) => one.offsetWidth > 0);
    const origin = root.getBoundingClientRect();
    const faults = [];
    const texts = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      const badge = walk.currentNode.parentElement.closest(".runs-number");
      const rect = (badge ?? range).getBoundingClientRect();
      if (rect.width > 0) texts.push({ rect, badge, text: walk.currentNode.textContent });
    }
    const apart = (a, b) =>
      a.right <= b.left + 1 ||
      b.right <= a.left + 1 ||
      a.bottom <= b.top + 1 ||
      b.bottom <= a.top + 1;
    texts.forEach((a, i) =>
      texts.slice(i + 1).forEach((b) => {
        if (!apart(a.rect, b.rect)) faults.push(`"${a.text}" lies on "${b.text}"`);
      }),
    );
    for (const box of root.querySelectorAll(".runs-box, .runs-station, .runs-computer-name")) {
      const edge = box.getBoundingClientRect();
      for (const inner of box.querySelectorAll("b, small, svg")) {
        const { left, right } = inner.getBoundingClientRect();
        if (left < edge.left + 6 || right > edge.right - 6)
          if (!box.matches(".runs-computer-name")) faults.push(`"${box.textContent}" is too tight`);
      }
    }
    for (const line of root.querySelectorAll(".runs-lines [data-line]")) {
      const path = line.querySelector(".runs-way");
      const length = path.getTotalLength();
      const tips = [...line.querySelectorAll(".runs-head")].map((head) =>
        head.getBoundingClientRect(),
      );
      for (const { rect, badge, text } of texts) {
        if (badge && tips.some((tip) => !apart(tip, rect)))
          faults.push(`${text} lies on a head of ${line.dataset.line}`);
        if (badge) continue;
        for (let at = 0; at <= length; at += 2) {
          const point = path.getPointAtLength(at);
          const [x, y] = [point.x + origin.left, point.y + origin.top];
          if (x > rect.left - 4 && x < rect.right + 4 && y > rect.top && y < rect.bottom) {
            faults.push(`${line.dataset.line} runs through "${text}"`);
            break;
          }
        }
      }
    }
    return [...new Set(faults)];
  });

for (const width of [1920, 1440, 1024, 768, 390, 360])
  for (const locale of ["zh", "en"])
    test(`no text is touched, cut or crossed on any route, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, { locale, width });
      const tabs = runs(page).getByRole("tab");
      for (let index = 0; index < 5; index++) {
        await tabs.nth(index).click();
        expect(await untidy(page)).toEqual([]);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    });

test("one route is always chosen, and its numbers are those of its sentences", async ({ page }) => {
  await open(page);
  await expect(route(page, "Write on the page")).toHaveAttribute("aria-selected", "true");
  for (const name of ["Write on the page", "Use a remote machine", "Start on a schedule"]) {
    await route(page, name).click();
    const told = await runs(page).locator(".runs-steps .runs-number").allTextContents();
    const drawn = await drawing(page).locator(".runs-number").allTextContents();
    expect(drawn.sort()).toEqual(told);
    expect(told[0]).toBe("1");
  }
});

test("from Feishu, the work is on the remote machine and your computer is faint", async ({
  page,
}) => {
  await open(page);
  await route(page, "Feishu to remote machine").click();
  const computer = (on) => drawing(page).locator(`[data-computer="${on}"]`);
  await expect(computer("there")).toHaveAttribute("data-state", "works");
  await expect(computer("here")).toHaveAttribute("data-state", "off");
  await expect(agent(page, 1).locator(".runs-number")).toHaveCount(3);
  await expect(agent(page, 0).locator(".runs-number")).toHaveCount(0);
  await expect(runs(page).getByText("Your own computer may be off.")).toBeVisible();
});

test("the arrow keys go from route to route, and Enter opens a step", async ({ page }) => {
  await open(page);
  await route(page, "Write on the page").focus();
  await page.keyboard.press("ArrowRight");
  await expect(route(page, "Write in Feishu")).toBeFocused();
  await expect(step(page, /Your computer gets it/)).toBeVisible();
  await page.keyboard.press("Tab");
  // Past the drawing's boxes to the first sentence.
  await step(page, /You write to a bot/).focus();
  await page.keyboard.press("Enter");
  await expect(step(page, /You write to a bot/)).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/at=runs:chat(\/|%2F)write/);
  await page.keyboard.press("Escape");
  await expect(route(page, "Write in Feishu")).toHaveAttribute("aria-selected", "true");
});

test("a link to a step shows its route, also after Back and a reload", async ({ page }) => {
  await open(page, { path: "/map/?at=runs:chat-remote/fetch" });
  await expect(route(page, "Feishu to remote machine")).toHaveAttribute("aria-selected", "true");
  // The details lie over the sentences; the numbers in the drawing stay in reach.
  await drawing(page).locator(".runs-number", { hasText: "6" }).click();
  await expect(step(page, /The answer goes back/)).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await expect(step(page, /The machine gets it/)).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(route(page, "Feishu to remote machine")).toHaveAttribute("aria-selected", "true");
  await expect(step(page, /The machine gets it/)).toHaveAttribute("aria-pressed", "true");
});

test("the setup prompt is copied whole, as it can be read below", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page);
  const take = page.locator(".take");
  await take.getByRole("button", { name: "See what it says" }).click();
  const shown = await take.locator("pre").textContent();
  expect(shown.length).toBeGreaterThan(500);
  await take.getByRole("button", { name: "Copy setup prompt" }).click();
  await expect(take.getByText("Copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shown);
});

test("a task names its Skill, and says what it is mixed up with only when asked", async ({
  page,
}) => {
  await open(page);
  const take = page.locator(".take");
  await take.getByRole("tab").nth(1).click();
  const row = take
    .locator(".take-task")
    .filter({ has: page.locator(".take-more") })
    .first();
  await expect(row.locator(".take-unlike")).toHaveCount(0);
  await row.locator(".take-more").click();
  await expect(row.locator(".take-unlike code").first()).toBeVisible();
  await row.locator(".take-skill").click();
  await expect(row.locator(".take-skill")).toHaveAttribute("aria-pressed", "true");
});
