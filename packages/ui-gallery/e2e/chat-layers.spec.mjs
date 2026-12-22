/**
 * A direct Settings link opens before the chat finishes mounting. The composer must not take
 * the keyboard from the page. A chat opened by itself starts in the composer, and narrowing the
 * same window puts the launcher out of the way until the user pulls it back out.
 */
import { test, expect } from "@playwright/test";

const chat = "/app.html?route=/chat/s-hooks-index&mode=light&lang=en";

for (const width of [390, 1440]) {
  test(`Settings keeps the keyboard when the conversation loads at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${chat}&open=settings`);
    // A phone opens the list of categories, a desktop window the first category's page.
    const settings = page.locator("[data-settings-page]");
    await expect(settings).toBeVisible();
    await expect(settings).toHaveAttribute("data-settings-page", width < 768 ? "index" : "account");
    // The conversation stays mounted behind the page, its composer hidden and without the caret.
    const composer = page.locator("textarea[data-slot=prompt-input-textarea]");
    await expect(composer).toBeAttached();
    await expect(composer).toBeHidden();
    await expect(composer).not.toBeFocused();
    // Nothing holds the keyboard, so Tab starts at the top of the page.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await expect(composer).toBeVisible();
  });
}

test("a narrow Settings deep link names its page, on the page and in the list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${chat}&open=settings.users`);
  const title = page.getByRole("heading", { level: 1, name: "Users & organization" });
  // The whole name, not only a part of it: nothing past its box or the window's edges.
  const expectWhole = (item) =>
    expect
      .poll(() =>
        item.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1;
        }),
      )
      .toBe(true);
  await expect(title).toBeInViewport();
  await expectWhole(title);
  // The list of categories is the sidebar's sheet on a phone, its column on a desktop window.
  const list = page.getByRole("navigation", { name: "Settings categories" });
  const selected = list.locator('[aria-current="page"]');
  await page.getByRole("button", { name: /Toggle sidebar|^Chats/ }).click();
  await expect(selected).toHaveText("Users & organization");
  await expect(selected).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(selected).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(title).toBeInViewport();
  await expectWhole(title);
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
  const refresh = page
    .locator('[data-settings-page="conversations"]')
    .getByRole("button", { name: "Refresh" });
  await expect(refresh).toBeFocused();
  await expect(refresh).toBeInViewport({ ratio: 1 });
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

test("the plugin page's machine filter shows the full selection on narrow phones", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app.html?route=/plugins&mode=light&lang=en");
  const machine = page.getByRole("combobox", { name: "Machine", exact: true });
  const values = machine.locator('[data-slot="select-value"]');
  await expect(machine).toBeVisible();
  await expect(values).toHaveText("All machines");
  const checkLabels = async () => {
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect
        .poll(
          () =>
            values.evaluateAll((items) =>
              items.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
            ),
          { message: `filter at ${width}px` },
        )
        .toEqual([]);
    }
  };
  await checkLabels();
  await machine.click();
  await page.getByRole("option", { name: "build-runner" }).click();
  await expect(values).toHaveText("build-runner");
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
  // Read away from the end, the empty composer folds to a low bar and gives the transcript its
  // room: the reflow below is measured once the viewport has stopped growing.
  await stream.evaluate(async (el) => {
    let height = -1;
    let still = 0;
    while (still < 12) {
      await new Promise(requestAnimationFrame);
      still = el.clientHeight === height ? still + 1 : 0;
      height = el.clientHeight;
    }
  });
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
