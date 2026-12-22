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

/**
 * In the desktop window the page's top row carries the window's own controls: back and forward at
 * its start, minimize, maximize and close at its end on Windows and Linux. A page's title and its
 * actions keep clear of both, at every width and with the sidebar folded.
 */
for (const platform of ["win32", "linux", "darwin"]) {
  test(`the window's controls cover nothing of a page's header on ${platform}`, async ({
    page,
  }) => {
    const covered = () =>
      page.evaluate(() => {
        const box = (el) => el.getBoundingClientRect();
        const controls = [
          ...document.querySelectorAll(
            '[data-slot="title-bar-controls"] button, [data-window-drag] button',
          ),
        ].map(box);
        const header = document.querySelector('main [data-slot="page-header"]');
        const parts = [...header.querySelectorAll("button, a, input")].map((el) => [el, box(el)]);
        const text = document.createRange();
        text.selectNodeContents(header.querySelector('[data-slot="page-header-title"]'));
        parts.push([header.querySelector('[data-slot="page-header-title"]'), box(text)]);
        return parts
          .filter(([, a]) => a.width > 0 && a.height > 0)
          .filter(([, a]) =>
            controls.some(
              (b) =>
                b.width > 0 &&
                Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5,
            ),
          )
          .map(([el]) => el.getAttribute("aria-label") ?? el.textContent.trim());
      });
    for (const route of ["/plugins", "/agents", "/models", "/usage"]) {
      await page.setViewportSize({ width: 1440, height: 844 });
      await page.goto(`/app.html?route=${route}&window=${platform}&mode=light&lang=en`);
      await expect(page.locator('main [data-slot="page-header-title"]').first()).toBeVisible();
      await expect.poll(covered, { message: `${route} at 1440px` }).toEqual([]);
      await page.setViewportSize({ width: 1000, height: 844 });
      await expect.poll(covered, { message: `${route} at 1000px` }).toEqual([]);
      await page.getByRole("button", { name: "Collapse sidebar" }).first().click();
      await expect(page.locator('[data-slot="sidebar"][data-state="collapsed"]')).toBeAttached();
      await expect.poll(covered, { message: `${route}, sidebar folded` }).toEqual([]);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(covered, { message: `${route} at 390px` }).toEqual([]);
      // Under the phone's own bar a page starts at its column's edge.
      const header = page.locator('main [data-slot="page-header"]').first();
      await expect(header).toHaveCSS("padding-inline-start", "0px");
    }
  });
}
