import { expect, test } from "@playwright/test";

const VIEWS = ["architecture", "runtime", "task", "code", "ecosystem", "release", "conventions"];
const diagram = (page) => page.locator(".mv");
/** A box of the open diagram, by the id of its place. */
const box = (page, id) => diagram(page).locator(`[data-box="${id}"]`);
const panel = (page) => page.getByRole("complementary");
const tab = (page, name) =>
  page.getByRole("navigation", { name: "Views" }).getByRole("link", { name });

async function open(page, path = "/map/", { locale = "en", width = 1440, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(diagram(page).locator("button:visible").first()).toBeVisible();
}

test("opens on the whole stack, on one screen", async ({ page }) => {
  await open(page);
  for (const name of ["Scenarios", "Ways in", "Capabilities", "Libraries", "Engine", "System"])
    await expect(diagram(page).getByRole("region", { name })).toBeInViewport({ ratio: 1 });
  await expect(diagram(page).getByRole("region", { name: "Extensions" })).toBeInViewport({
    ratio: 1,
  });
});

test("one click says what a box is, one more goes on to what it is connected with", async ({
  page,
}) => {
  await open(page);
  const before = await box(page, "libraries/session").boundingBox();
  await box(page, "capabilities/chat").click();
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
  await expect(panel(page).getByRole("heading", { level: 2, name: "Chat" })).toBeVisible();
  await expect(box(page, "capabilities/chat")).toHaveAttribute("aria-pressed", "true");
  // What carries it stays strong, the rest steps back, and nothing has moved.
  await expect(box(page, "libraries/session")).toHaveCSS("opacity", "1");
  await expect(box(page, "libraries/toolchain")).not.toHaveCSS("opacity", "1");
  expect(await box(page, "libraries/session").boundingBox()).toEqual(before);
  // A command names the file that registers it, as a link to the source.
  await expect(panel(page).locator(".map-commands .map-source").first()).toHaveAttribute(
    "href",
    /^https:\/\/github\.com\/Prism-Shadow\/penguin-harness\/blob\/(?:[0-9a-f]{40}|main)\/.+#L\d+$/,
  );
  await panel(page).getByRole("link", { name: "session", exact: true }).click();
  await expect(box(page, "libraries/session")).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await expect(box(page, "capabilities/chat")).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await expect(page).toHaveURL(/\/map\/$/);
  await expect(box(page, "libraries/toolchain")).toHaveCSS("opacity", "1");
});

test("the box again, Escape or the empty page lets go of it", async ({ page }) => {
  await open(page);
  const chat = box(page, "capabilities/chat");
  for (const letGo of [
    () => chat.click(),
    () => page.keyboard.press("Escape"),
    () => page.locator(".map-says").click({ position: { x: 4, y: 4 } }),
  ]) {
    await chat.click();
    await expect(chat).toHaveAttribute("aria-pressed", "true");
    await letGo();
    await expect(chat).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL(/\/map\/$/);
  }
});

test("says a box's sentence beside it, under the pointer and under the focus", async ({ page }) => {
  await open(page);
  await box(page, "entrances/desktop").hover();
  await expect(page.locator(".mv-sentence")).toHaveText(/install it and start/);
  await page.mouse.move(5, 5);
  await expect(page.locator(".mv-sentence")).toHaveCount(0);
});

test("the tabs are pages of their own, and Back goes through them", async ({ page }) => {
  await open(page);
  await tab(page, "Code").click();
  await expect(page).toHaveURL(/\?view=code$/);
  await expect(page.locator(".mv-code")).toBeVisible();
  await expect(tab(page, "Code")).toHaveAttribute("aria-current", "page");
  await tab(page, "Release").click();
  await expect(page.locator(".mv-release")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".mv-code")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".mv-architecture")).toBeVisible();
});

test("an address opens the view that answers it", async ({ page }) => {
  await open(page, "/map/libraries/session/");
  await expect(page.locator(".mv-code")).toBeVisible();
  await expect(panel(page).getByRole("heading", { level: 2, name: "session" })).toBeVisible();
  await page.goto("/map/libraries/session/?view=architecture");
  await expect(page.locator(".mv-architecture")).toBeVisible();
  await expect(box(page, "libraries/session")).toHaveAttribute("aria-pressed", "true");
  await panel(page).getByRole("link", { name: "See it in Code" }).click();
  await expect(page).toHaveURL(/\/map\/libraries\/session\/$/);
  // A whole area has its text, and nothing in the picture steps back.
  await page.goto("/map/capabilities/");
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Capabilities");
  await expect(box(page, "libraries/session")).toHaveCSS("opacity", "1");
  // One far down its view is brought into sight, however late the rest of the view loads.
  await page.goto("/map/rules/docs/runtime/");
  await expect(panel(page).getByRole("heading", { level: 2 })).toBeVisible();
  await expect(diagram(page).locator('[aria-pressed="true"]')).toBeInViewport();
  // A place that has gone leads to the nearest one that has not.
  await page.goto("/map/capabilities/chat/no-such-place/");
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
});

test("the diagram and the text of a place stay when the text cannot be formatted", async ({
  page,
}) => {
  await page.route(/map-markdown/, (route) => route.abort());
  await open(page, "/map/capabilities/chat/");
  await expect(page.locator(".map-about p").first()).toContainText("Session");
  await expect(box(page, "capabilities/chat")).toBeVisible();
});

test("finds a place by name, and marks what holds it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("compaction");
  await expect(page.getByRole("option").first()).toContainText(/compaction/i);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/map\/capabilities\/session\/compaction\/$/);
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText(/compaction/i);
  await expect(box(page, "capabilities/session")).toHaveAttribute("aria-pressed", "true");
});

test("works from the keyboard alone, in reading order", async ({ page }) => {
  await open(page);
  await box(page, "scenarios/robots").focus();
  const focused = () => page.evaluate(() => document.activeElement.dataset.box ?? null);
  const order = [];
  for (let press = 0; press < 12; press++) {
    const id = await focused();
    if (id) order.push(id.split("/")[0]);
    await page.keyboard.press("Tab");
  }
  expect([...new Set(order)]).toEqual(["scenarios", "entrances", "capabilities"]);
  const id = await focused();
  await page.keyboard.press("Enter");
  await expect(box(page, id)).toHaveAttribute("aria-pressed", "true");
  await expect(panel(page).getByRole("heading", { level: 2 })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/map\/$/);
  expect(await focused()).toBe(id);
});

test("numbers the steps of an example in the diagram", async ({ page }) => {
  await open(page);
  await panel(page).getByRole("button").first().click();
  await expect(page).toHaveURL(/example=.+&step=1$/);
  await expect(page.locator(".mv-mark").first()).toBeVisible();
  const last = await panel(page).getByRole("listitem").count();
  const numbers = (await page.locator(".mv-mark").allTextContents()).flatMap((text) =>
    text.split(", ").map(Number),
  );
  expect(numbers.sort((a, b) => a - b)).toEqual(Array.from({ length: last }, (_, at) => at + 1));
  await panel(page).getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/step=2$/);
  await expect(panel(page).locator('[aria-current="step"]')).toContainText("2");
  await expect(page.locator('.mv [aria-pressed="true"] .mv-mark')).toHaveText(/2/);
});

test("where the panel has no room of its own, it leaves the chosen box in sight", async ({
  page,
}) => {
  for (const [width, height] of [
    [1024, 768],
    [390, 844],
  ]) {
    await open(page, "/map/", { width, height });
    for (const id of ["scenarios/robots", "capabilities/resources", "extensions/anatomy/skills"]) {
      await box(page, id).click();
      await expect(box(page, id)).toHaveAttribute("aria-pressed", "true");
      await expect
        .poll(
          () =>
            box(page, id).evaluate((one) => {
              const { left, top, width: w, height: h } = one.getBoundingClientRect();
              return [0.1, 0.9].every((at) =>
                one.contains(document.elementFromPoint(left + w * at, top + h / 2)),
              );
            }),
          { message: `${id} at ${width}` },
        )
        .toBe(true);
      await page.keyboard.press("Escape");
    }
  }
});

test("at 1024 the panel leaves both ends of a chosen flow in sight", async ({ page }) => {
  await open(page, "/map/?view=runtime&at=install", { width: 1024, height: 768 });
  const covered = await panel(page).evaluate((side) => {
    const { left } = side.getBoundingClientRect();
    return [...document.querySelectorAll('.mv [data-box]:not([data-state="away"])')]
      .filter((one) => one.getBoundingClientRect().right > left)
      .map((one) => one.dataset.box);
  });
  expect(covered).toEqual([]);
  await expect(diagram(page).locator('[data-box]:not([data-state="away"])').first()).toBeVisible();
});

test("on a phone the open tab is in sight, and so is the box of an address", async ({ page }) => {
  for (const url of ["/map/rules/defaults/approvals/", "/map/engine/task/approval/"]) {
    await open(page, url, { width: 390, height: 844 });
    const { left, right } = await page
      .locator(".map-tabs [aria-current]")
      .evaluate((tab) => tab.getBoundingClientRect().toJSON());
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(390);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const top = document.querySelector(".map-panel").getBoundingClientRect().top;
          const chosen =
            document.querySelector('.mv [aria-pressed="true"]') ??
            [...document.querySelectorAll('.mv [data-box][data-state="near"]')].pop();
          const box = chosen.getBoundingClientRect();
          return box.height > 0 && box.top > 56 && box.bottom < top;
        }),
      )
      .toBe(true);
  }
});

/** Text of the open diagram that is cut off, leaves its box, or lies over other text or a line. */
const untidy = (page) =>
  page.evaluate(() => {
    const root = document.querySelector(".mv");
    const found = [];
    const words = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const text = walk.currentNode.data.trim();
      const parent = walk.currentNode.parentElement;
      if (
        !text ||
        parent.closest(".mv-mark, .mv-sentence, .sr-only, svg") ||
        !parent.checkVisibility()
      )
        continue;
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0) continue;
      // Line by line: text that wraps inside a sentence covers nothing but its own lines.
      for (const line of range.getClientRects())
        words.push({ text, rect: line, node: walk.currentNode });
      if (parseFloat(getComputedStyle(parent).fontSize) < 12) found.push(`small: ${text}`);
      const around = parent.closest(".mv-box, .mv-layer, .mv-frame, li, td");
      const room = around?.getBoundingClientRect();
      if (
        room &&
        (rect.left < room.left - 1 ||
          rect.right > room.right + 1 ||
          rect.top < room.top - 1 ||
          rect.bottom > room.bottom + 1)
      )
        found.push(`leaves its box: ${text}`);
      const box = parent.closest(".mv-box:not(.sq-message)")?.getBoundingClientRect();
      if (box && (rect.left < box.left + 3 || rect.right > box.right - 3))
        found.push(`touches the edge of its box: ${text}`);
      for (let at = parent; at !== root; at = at.parentElement)
        if (getComputedStyle(at).overflowX !== "visible" && at.scrollWidth > at.clientWidth + 1)
          found.push(`cut: ${text}`);
    }
    for (const [i, a] of words.entries())
      for (const b of words.slice(i + 1)) {
        if (a.node === b.node) continue;
        const w = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
        const h = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
        if (w > 1 && h > 3) found.push(`over: ${a.text} / ${b.text}`);
      }
    for (const path of root.querySelectorAll(".mv-arrows path")) {
      if (!path.checkVisibility()) continue;
      const matrix = path.getScreenCTM();
      const length = path.getTotalLength();
      const crossed = new Set();
      for (let at = 0; at <= length; at += 4) {
        const { x, y } = path.getPointAtLength(at).matrixTransform(matrix);
        for (const { text, rect } of words)
          if (x > rect.left && x < rect.right && y > rect.top + 2 && y < rect.bottom - 2)
            crossed.add(text);
      }
      for (const text of crossed) found.push(`line through: ${text}`);
    }
    if (document.documentElement.scrollWidth > innerWidth) found.push("the page scrolls sideways");
    return found;
  });

for (const width of [1440, 1024, 390])
  for (const locale of ["en", "zh"])
    test(`no text is cut or covered in any view, ${locale} at ${width}`, async ({ page }) => {
      test.slow();
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const view of VIEWS) {
        await open(page, `/map/?view=${view}`, { locale, width, height: 900 });
        await page.evaluate(() => document.fonts.ready);
        expect(await untidy(page), view).toEqual([]);
        await diagram(page).locator("button[data-box]:visible").first().click();
        await expect(diagram(page).locator('[aria-pressed="true"]:visible').first()).toBeVisible();
        expect(await untidy(page), `${view}, a box chosen`).toEqual([]);
      }
    });
