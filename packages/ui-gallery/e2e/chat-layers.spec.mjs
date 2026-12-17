/**
 * A direct Settings link opens before the chat finishes mounting. The composer must not take
 * its focus. A chat opened by itself starts in the composer, and narrowing the same window
 * puts the launcher out of the way until the user pulls it back out.
 */
import { test, expect } from "@playwright/test";

const chat = "/app.html?route=/chat/s-hooks-index&mode=light&lang=en";

for (const width of [390, 1440]) {
  test(`Settings keeps the keyboard when the conversation loads at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${chat}&open=settings`);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(page.locator("textarea[data-slot=prompt-input-textarea]")).toBeAttached();
    await expect(dialog.getByRole("button", { name: "Change avatar" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.locator(":focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
}

test("a narrow Settings deep link reveals the selected page in the strip", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${chat}&open=settings.users`);
  const selected = page.getByRole("dialog").locator('nav [aria-current="page"]');
  await expect(selected).toHaveText(/Users/);
  // Intersection alone passes even when the strip fades the whole label out.
  const expectRevealed = () =>
    expect
      .poll(() =>
        selected.evaluate((item) => {
          const rail = item.closest("nav").getBoundingClientRect();
          const rect = item.getBoundingClientRect();
          const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
          return rect.left >= rail.left && rect.right <= rail.right - 4.5 * rem + 1;
        }),
      )
      .toBe(true);
  await expectRevealed();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(selected).toBeInViewport();
  await page.setViewportSize({ width: 320, height: 844 });
  await expectRevealed();
});

test("narrowing a conversation tucks the launcher and still lets the user reopen it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(chat);
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeFocused();
  const ball = page.getByTestId("dock-launcher-ball");
  await expect(ball).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 844 });
  const handle = page.locator('[data-slot="floating-ball-handle"]');
  await expect(handle).toBeVisible();
  await expect(ball).not.toBeInViewport();
  await handle.click();
  await expect(ball).toBeInViewport();
  await expect(handle).toBeHidden();
});

test("opening Storage directly puts focus on Refresh when the page arrives", async ({ page }) => {
  await page.goto(`${chat}&open=settings.storage`);
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: /Refresh/ })
      .first(),
  ).toBeFocused();
});

test("Save explains an invalid goal budget and Escape preserves the previous budget", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app.html?route=/chat/new&mode=light&lang=en");
  await page.getByRole("button", { name: "More input options" }).click();
  await page.getByRole("menuitemcheckbox", { name: /Goal mode/ }).click();
  await page.getByRole("button", { name: "Budget unlimited" }).click();
  const budget = page.getByRole("textbox", { name: "Token budget" });
  await budget.fill("500k");
  await budget.press("Enter");
  const committed = page.getByRole("button", { name: "Budget 500k" });
  await committed.click();
  await budget.fill("invalid");
  await expect(budget).not.toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "Save budget" }).click();
  await expect(budget).toBeFocused();
  await expect(budget).toHaveAttribute("aria-invalid", "true");
  await expect(budget).toHaveAccessibleDescription(/budget|number|token/i);
  await page.getByPlaceholder(/Type a message/).click();
  await expect(budget).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(budget).toBeHidden();
  await expect(committed).toBeVisible();
});

test("both plugin filters show the full selection on narrow phones", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app.html?route=/plugins&mode=light&lang=en");
  const group = page.getByRole("combobox", { name: "Group by", exact: true });
  const sort = page.getByRole("combobox", { name: "Sort", exact: true });
  const values = group.or(sort).locator('[data-slot="select-value"]');
  await expect(group).toBeVisible();
  await expect(sort).toBeVisible();
  await expect(values).toHaveCount(2);
  const checkLabels = async () => {
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect
        .poll(
          () =>
            values.evaluateAll((items) =>
              items.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
            ),
          { message: `filters at ${width}px` },
        )
        .toEqual([]);
    }
  };
  await checkLabels();
  await sort.click();
  await page.getByRole("option", { name: "Most used in this Project" }).click();
  await expect(sort).toContainText("Most used in this Project");
  await checkLabels();
});

test("phone chat follows a reflow until the reader scrolls up", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(chat);
  const stream = page.locator('[data-slot="message-scroller-viewport"]').first();
  const content = stream.locator('[data-slot="message-scroller-content"]').first();
  await expect(content.getByText("4 files", { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const gap = () => stream.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  await expect.poll(gap).toBeLessThanOrEqual(1);

  // A font can shrink a row above the viewport in the same frame a late
  // Markdown block grows below it. Native anchoring can look like a swipe up.
  await content.evaluate((el) => {
    const first = document.createElement("div");
    first.style.height = "28px";
    first.dataset.fixture = "header";
    el.prepend(first);
  });
  await expect.poll(gap).toBeLessThanOrEqual(1);
  await content.evaluate(async (el) => {
    await new Promise(requestAnimationFrame);
    el.querySelector('[data-fixture="header"]').style.height = "0px";
    const last = document.createElement("div");
    last.style.height = "228px";
    el.append(last);
  });
  await expect.poll(gap).toBeLessThanOrEqual(1);

  await stream.hover();
  await page.mouse.wheel(0, -300);
  await expect.poll(gap).toBeGreaterThan(200);
  await expect(stream).toHaveCSS("overflow-anchor", "auto");
  const before = await gap();
  await content.evaluate(async (el) => {
    el.querySelector('[data-fixture="header"]').style.height = "52px";
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  await expect.poll(gap).toBeCloseTo(before, 0);

  await page.getByRole("button", { name: "Jump to latest" }).click();
  await expect.poll(gap).toBeLessThanOrEqual(1);
  await expect(stream).toHaveCSS("overflow-anchor", "none");
});

test("a taller chat viewport stays at the end when a late reply block lands", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(chat);
  const stream = page.locator('[data-slot="message-scroller-viewport"]').first();
  await expect(stream.getByText("4 files", { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const gap = () => stream.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  await expect.poll(gap).toBeLessThanOrEqual(1);
  await stream.evaluate((el) => {
    el.style.height = el.clientHeight - 53 + "px";
  });
  await expect.poll(gap).toBeLessThanOrEqual(1);
  const jump = await stream.evaluate((el) => {
    const before = el.scrollTop;
    el.style.height = "";
    // Force layout between the two changes without delivering a scroll event.
    const offset = before - el.scrollTop;
    el.firstElementChild.style.paddingBottom = "91px";
    return offset;
  });
  expect(jump).toBeCloseTo(53, 0);
  await expect.poll(gap).toBeLessThanOrEqual(1);
});

test("phone chat tolerates a transient layout clamp only before the reader interacts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(chat);
  const stream = page.locator('[data-slot="message-scroller-viewport"]').first();
  await expect(stream.getByText("4 files", { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const gap = () => stream.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  await expect.poll(gap).toBeLessThanOrEqual(1);

  // The browser sees the shorter layout, but a scroll event only arrives
  // after more content has landed. The viewport's own height stays the same.
  await stream.evaluate((el) => {
    const block = document.createElement("div");
    block.style.height = "21px";
    el.firstElementChild.append(block);
  });
  await expect.poll(gap).toBeLessThanOrEqual(1);
  const clamp = await stream.evaluate((el) => {
    const before = el.scrollTop;
    el.firstElementChild.lastElementChild.style.height = "0px";
    const offset = before - el.scrollTop;
    el.firstElementChild.lastElementChild.style.height = "91px";
    return offset;
  });
  expect(clamp).toBeCloseTo(21, 0);
  await expect.poll(gap).toBeLessThanOrEqual(1);

  await stream.focus();
  await page.keyboard.press("Shift");
  await stream.evaluate(async (el) => {
    el.scrollTop -= 21;
    el.firstElementChild.lastElementChild.style.height = "161px";
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  await expect.poll(gap).toBeCloseTo(91, 0);
});
