/** How it runs, and taking part, on the Harness Map's page: measured, not looked at. */
import { expect, test } from "@playwright/test";

const runs = (page) => page.locator(".runs");
const drawing = (page) => runs(page).locator(".runs-drawing:visible");
const told = (page) => runs(page).locator(".runs-body:not([inert])");
const step = (page, name) => told(page).locator(".runs-steps").getByRole("button", { name });
const route = (page, name) => runs(page).getByRole("tab", { name, exact: true });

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
      for (let index = 0; index < 3; index++) {
        await tabs.nth(index).click();
        await expect(tabs.nth(index)).toHaveAttribute("aria-selected", "true");
        expect(await untidy(page)).toEqual([]);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    });

test("one route is always chosen, and its numbers are those of its sentences", async ({ page }) => {
  await open(page);
  await expect(route(page, "Write on the page")).toHaveAttribute("aria-selected", "true");
  for (const name of ["Write on the page", "Write in Feishu", "Start on a schedule"]) {
    await route(page, name).click();
    await expect(route(page, name)).toHaveAttribute("aria-selected", "true");
    const listed = await told(page).locator(".runs-steps .runs-number").allTextContents();
    const drawn = await drawing(page).locator(".runs-number").allTextContents();
    expect(drawn.sort()).toEqual(listed);
    expect(listed[0]).toBe("1");
  }
});

test("there is one computer with one circle, and what a route does not use is faint", async ({
  page,
}) => {
  await open(page);
  await expect(drawing(page).locator(".runs-computer")).toHaveCount(1);
  await expect(drawing(page).locator(".runs-agent")).toHaveCount(1);
  await route(page, "Write in Feishu").click();
  const box = (name) => drawing(page).locator(`[data-box="${name}"]`);
  await expect(box("chat")).toHaveAttribute("data-state", "on");
  await expect(box("page")).toHaveAttribute("data-state", "off");
  await expect(box("clock")).toHaveAttribute("data-state", "off");
});

test("every route says that a remote machine is the same, and leads there", async ({ page }) => {
  await open(page);
  for (const tab of await runs(page).getByRole("tab").all()) {
    await tab.click();
    await expect(told(page).getByText("the page reaches it over SSH")).toBeVisible();
  }
  await told(page).getByRole("link", { name: "remote machine" }).click();
  await expect(page).toHaveURL(/\/map\/capabilities\/machines\/$/);
});

test("the addresses of the two routes that are gone lead to the same story", async ({ page }) => {
  await open(page, { path: "/map/?run=remote" });
  await expect(route(page, "Write on the page")).toHaveAttribute("aria-selected", "true");
  await page.goto("/map/?at=runs:chat-remote/fetch");
  await expect(route(page, "Write in Feishu")).toHaveAttribute("aria-selected", "true");
  await expect(step(page, /You write to a bot/)).toHaveAttribute("aria-expanded", "true");
});

test("the whole part fits in 480 pixels at 1440", async ({ page }) => {
  for (const locale of ["zh", "en"]) {
    await open(page, { locale });
    const { height } = await page.locator("#runs").boundingBox();
    expect(height).toBeLessThan(480);
  }
});

test("the arrow keys go from route to route, and Enter opens a step", async ({ page }) => {
  await open(page);
  await route(page, "Write on the page").focus();
  await page.keyboard.press("ArrowRight");
  await expect(route(page, "Write in Feishu")).toBeFocused();
  await page.keyboard.press("Tab");
  // Past the drawing's boxes to the first sentence.
  await step(page, /You write to a bot/).focus();
  await page.keyboard.press("Enter");
  await expect(step(page, /You write to a bot/)).toHaveAttribute("aria-expanded", "true");
  await expect(page).toHaveURL(/at=runs:chat(\/|%2F)write/);
  await page.keyboard.press("Escape");
  await expect(step(page, /You write to a bot/)).toHaveAttribute("aria-expanded", "false");
  await expect(step(page, /You write to a bot/)).toBeFocused();
  await expect(route(page, "Write in Feishu")).toHaveAttribute("aria-selected", "true");
});

test("a link to a step shows its route, also after Back and a reload", async ({ page }) => {
  await open(page, { path: "/map/?at=runs:chat/check" });
  await expect(route(page, "Write in Feishu")).toHaveAttribute("aria-selected", "true");
  await drawing(page).locator(".runs-number", { hasText: "5" }).click();
  await expect(step(page, /The answer goes back/)).toHaveAttribute("aria-expanded", "true");
  await page.goBack();
  await expect(step(page, /The AI checks/)).toHaveAttribute("aria-expanded", "true");
  await page.reload();
  await expect(route(page, "Write in Feishu")).toHaveAttribute("aria-selected", "true");
  await expect(step(page, /The AI checks/)).toHaveAttribute("aria-expanded", "true");
});

test("a step opens where it stands, with its links and its code, and is marked in the drawing", async ({
  page,
}) => {
  await open(page);
  await step(page, /The AI acts/).click();
  const item = told(page).locator("li", { has: page.locator('[aria-expanded="true"]') });
  await expect(item.getByText("A new conversation allows everything.")).toBeVisible();
  await item.getByText("For developers").click();
  await expect(item.locator(".map-source").first()).toBeVisible();
  await expect(drawing(page).locator(".runs-number[data-opened]")).toHaveText("3");
  await expect(page.locator(".map-panel")).toHaveCount(0);
  // Reading on, or a click beside it, does not shut it.
  await runs(page).locator(".runs-gist:visible").click();
  await expect(step(page, /The AI acts/)).toHaveAttribute("aria-expanded", "true");
  // What it links to opens in the drawer; the step is still open when that closes.
  await item.getByRole("link").first().click();
  await expect(page.locator(".map-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".map-panel")).toHaveCount(0);
  await expect(step(page, /The AI acts/)).toHaveAttribute("aria-expanded", "true");
  await expect(page).toHaveURL(/at=runs:page(\/|%2F)act/);
});

test("the chosen route is kept by a reload, Back and a link", async ({ page }) => {
  await open(page);
  await route(page, "Write in Feishu").click();
  await route(page, "Start on a schedule").click();
  await expect(page).toHaveURL(/\/map\/\?run=clock$/);
  await page.reload();
  await expect(route(page, "Start on a schedule")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#runs h2")).toBeInViewport();
  await page.goBack();
  await expect(route(page, "Write in Feishu")).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(route(page, "Write on the page")).toHaveAttribute("aria-selected", "true");
});

test("a feature opened from a step leaves the page where it is", async ({ page }) => {
  await open(page, { path: "/map/?at=runs:chat/write" });
  const link = told(page).locator(".runs-steps .map-place-link").first();
  await link.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1000);
  const before = await page.evaluate(() => scrollY);
  await link.click();
  await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

test("a place opened from the drawing leaves the route as it was", async ({ page }) => {
  await open(page);
  await route(page, "Write in Feishu").click();
  await drawing(page).getByRole("button", { name: "AI model" }).click();
  await expect(page.locator(".map-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/map\/\?run=chat$/);
  await expect(route(page, "Write in Feishu")).toHaveAttribute("aria-selected", "true");
});

for (const width of [1440, 1024, 768])
  for (const locale of ["zh", "en"])
    test(`the page below stays where it is from route to route, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, { locale, width });
      const top = () =>
        page.locator("#structure").evaluate((part) => part.getBoundingClientRect().top + scrollY);
      const first = await top();
      for (const tab of await runs(page).getByRole("tab").all()) {
        await tab.click();
        await expect(tab).toHaveAttribute("aria-selected", "true");
        expect(Math.abs((await top()) - first)).toBeLessThan(1);
      }
    });

test("on a phone the next part follows each route closely", async ({ page }) => {
  await open(page, { locale: "zh", width: 390 });
  for (const tab of await runs(page).getByRole("tab").all()) {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    const gap = await page.evaluate(() => {
      const end = document.querySelector(".runs-gist").getBoundingClientRect().bottom;
      return document.querySelector("#structure").getBoundingClientRect().top - end;
    });
    expect(gap).toBeLessThan(120);
  }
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
