/** The drawing of how it runs, on the Harness Map's page: measured, not looked at. */
import { expect, test } from "@playwright/test";

const drawing = (page) => page.locator(".runs-drawing");
const box = (page, id) => drawing(page).locator(`[data-box="${id}"]`);
const line = (page, key) => drawing(page).locator(`.runs-lines [data-line="${key}"]`);
const step = (page, name) => page.locator(".runs-steps").getByRole("button", { name });
const route = (page, name) => page.getByRole("button", { name, exact: true });

async function open(page, { locale = "en", width = 1440, path = "/map/" } = {}) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(page.locator(".runs-steps li").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** What is wrong with the drawing as it stands: loose ends, covered or cut text. */
const untidy = (page) =>
  page.evaluate(() => {
    const root = document.querySelector(".runs-drawing");
    const origin = root.getBoundingClientRect();
    const faults = [];
    const texts = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      const number = walk.currentNode.parentElement.closest(".runs-marks") !== null;
      for (const rect of range.getClientRects())
        texts.push({ rect, number, text: walk.currentNode.textContent });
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
    for (const element of root.querySelectorAll("[data-box]"))
      if (element.scrollWidth > element.clientWidth + 1)
        faults.push(`${element.dataset.box} cuts its text`);
    for (const g of root.querySelectorAll(".runs-lines [data-line]")) {
      const key = g.dataset.line;
      const path = g.querySelector("path:not(.runs-hit, .runs-head)");
      const [x, y] = g
        .querySelector(".runs-head")
        .getAttribute("d")
        .slice(1)
        .split(/[ L]/)
        .map(Number);
      const [from, to] = key.split(":")[1].split(">");
      const near = (id, point) => {
        const rect = root.querySelector(`[data-box="${id}"]`).getBoundingClientRect();
        const [px, py] = [point.x + origin.left, point.y + origin.top];
        const dx = Math.max(rect.left - px, 0, px - rect.right);
        const dy = Math.max(rect.top - py, 0, py - rect.bottom);
        const edge = Math.min(
          Math.abs(px - rect.left),
          Math.abs(px - rect.right),
          Math.abs(py - rect.top),
          Math.abs(py - rect.bottom),
        );
        return Math.hypot(dx, dy) < 7 && edge < 7;
      };
      const length = path.getTotalLength();
      if (!near(from, path.getPointAtLength(0))) faults.push(`${key} does not leave its box`);
      if (!near(to, { x, y })) faults.push(`${key} does not reach its box`);
      for (let at = 0; at <= length; at += 3) {
        const point = path.getPointAtLength(at);
        const [px, py] = [point.x + origin.left, point.y + origin.top];
        const hit = texts.find(
          ({ rect, number }) =>
            !number &&
            px > rect.left &&
            px < rect.right &&
            py > rect.top + 1 &&
            py < rect.bottom - 1,
        );
        if (hit) {
          faults.push(`${key} runs through "${hit.text}"`);
          break;
        }
      }
    }
    return faults;
  });

for (const width of [1920, 1440, 1024])
  for (const locale of ["zh", "en"])
    test(`every line ends at its boxes and no text is covered, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, { locale, width });
      await expect(drawing(page).locator(".runs-lines [data-line]").first()).toBeAttached();
      expect(await untidy(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    });

test("pointing at a sentence marks its arrows, and at an arrow its sentence", async ({ page }) => {
  await open(page);
  const [mine, other] = [
    line(page, "request:context@there>model"),
    line(page, "forward:server@here>server@there"),
  ];
  await step(page, /The model is asked/).hover();
  await expect(mine).toHaveAttribute("data-state", "near");
  await expect(other).toHaveAttribute("data-state", "away");
  await drawing(page).locator(".runs-marks > span", { hasText: "SSH" }).hover();
  await expect(other).toHaveAttribute("data-state", "near");
  await expect(page.locator('.runs-steps li[data-state="near"]')).toHaveText(
    /Passed on to a remote machine/,
  );
  await page.mouse.move(2, 2);
  await expect(mine).not.toHaveAttribute("data-state");
});

test("the way from Feishu to a remote machine leaves your computer out", async ({ page }) => {
  await open(page);
  await route(page, "Feishu → remote machine").click();
  await expect(page.getByRole("status")).toContainText("Nothing passes through your computer");
  await expect(line(page, "pick-up:platform>server@there")).toHaveAttribute("data-state", "near");
  await expect(line(page, "pick-up:platform>server@here")).toHaveAttribute("data-state", "away");
  await expect(box(page, "tools@there")).toHaveAttribute("data-state", "near");
  await expect(box(page, "server@here")).toHaveAttribute("data-state", "away");
  await route(page, "Feishu → remote machine").click();
  await expect(box(page, "server@here")).not.toHaveAttribute("data-state");
});

test("a step is chosen from the keyboard, and let go of again", async ({ page }) => {
  await open(page);
  const third = step(page, /The server picks it up/);
  await third.focus();
  await page.keyboard.press("Enter");
  await expect(third).toHaveAttribute("aria-pressed", "true");
  await expect(line(page, "pick-up:platform>server@here")).toHaveAttribute("data-state", "near");
  await page.keyboard.press("Enter");
  await expect(third).toHaveAttribute("aria-pressed", "false");
});

test("a phone gets the numbered list, and a route marks its steps in it", async ({ page }) => {
  await open(page, { width: 390 });
  await expect(drawing(page)).toBeHidden();
  await route(page, "On a schedule").click();
  await expect(page.locator(".runs-steps li").nth(3)).toHaveAttribute("data-state", "near");
  await expect(page.locator(".runs-steps li").nth(0)).toHaveAttribute("data-state", "away");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
