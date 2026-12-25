/** Test the actual app. The component gallery has a separate, legacy style entry. */
import { test, expect } from "@playwright/test";

for (const pack of ["modern", "github", "geek", "doodle"]) {
  for (const mode of ["light", "dark"]) {
    test(`Kit controls follow ${pack} in ${mode} mode`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/app.html?route=/plugins&theme=${pack}&mode=${mode}&lang=en`);
      await page.locator("html[data-gallery-ready]").waitFor();
      const filter = page.getByRole("combobox", { name: "Machine", exact: true });
      await expect(filter).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", pack);
      expect(await page.locator("html").evaluate((el) => el.classList.contains("dark"))).toBe(
        mode === "dark",
      );
      const mismatches = await filter.evaluate((el) => {
        const css = getComputedStyle(el);
        const mismatches = [];
        for (const [kit, theme] of [
          ["--background", "--ui-shell-main-bg"],
          ["--foreground", "--ui-fg"],
          ["--primary", "--ui-accent"],
          ["--primary-foreground", "--ui-accent-fg"],
          ["--card", "--ui-surface"],
          ["--muted-foreground", "--ui-fg-muted"],
        ]) {
          const read = (name) => css.getPropertyValue(name).trim();
          if (!read(kit) || read(kit) !== read(theme))
            mismatches.push([kit, read(kit), theme, read(theme)]);
        }
        return mismatches;
      });
      expect(mismatches).toEqual([]);
      await filter.click();
      await expect(page.getByRole("option", { name: "This machine" })).toBeVisible();
      const menu = page.getByRole("listbox");
      await expect(menu).toBeInViewport();
      expect(await menu.evaluate((node) => node.getBoundingClientRect().right)).toBeLessThanOrEqual(
        390,
      );
    });
  }
}

const appearance =
  "/app.html?route=/chat/s-hooks-index&open=settings.appearance&mode=light&lang=en";

async function openAppearance(page, width, size = "m") {
  await page.setViewportSize({ width, height: 844 });
  await page.goto(appearance + "&size=" + size);
  await page.locator("html[data-gallery-ready]").waitFor();
  await expect(themes(page)).toBeVisible();
}

/** Import, export and removal are folded at the end of the page. */
async function openThemePacks(page) {
  await page.getByRole("button", { name: /^More Terminal/ }).click();
  await expect(page.locator("[data-pack-id]")).toHaveCount(5);
}

const themes = (page) => page.getByRole("radiogroup", { name: "Theme", exact: true });

test("Appearance loads the imported theme, its accent and a font override", async ({ page }) => {
  await openAppearance(page, 390);
  const group = themes(page);
  const token = (name) =>
    group.evaluate((node, name) => getComputedStyle(node).getPropertyValue(name).trim(), name);
  await group.getByRole("radio", { name: "Paper", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");
  await expect.poll(() => token("--background")).toBe("#f6f1e7");
  await page
    .locator('[aria-labelledby="appearance-accent"] [data-slot="color-swatch"]')
    .last()
    .click();
  await expect.poll(() => token("--primary")).toBe("#2c4f9e");
  await page.locator('[data-settings-anchor="fonts"]').getByRole("button").first().click();
  await page
    .getByRole("radiogroup", { name: "Latin font", exact: true })
    .getByRole("radio", { name: "Mona Sans", exact: true })
    .click();
  await expect.poll(() => token("--font-sans")).toContain("Mona Sans");
  await expect(group).toHaveCSS("font-family", /Mona Sans/);
});

test("An imported theme that changes only its accent keeps Frost's main column", async ({
  page,
}) => {
  await page.route("**/api/themes/paper/files/index.css?v=*", (route) =>
    route.fulfill({
      contentType: "text/css",
      body: '@layer ui-theme { :root[data-theme="paper"] { --ui-accent: #7a3b12; } }',
    }),
  );
  const token = (name) =>
    page
      .locator("html")
      .evaluate((node, name) => getComputedStyle(node).getPropertyValue(name).trim(), name);
  for (const mode of ["light", "dark"]) {
    await page.goto(`/app.html?route=/plugins&theme=modern&mode=${mode}&lang=en`);
    await page.locator("html[data-gallery-ready]").waitFor();
    const frost = await token("--background");
    await page.goto(`/app.html?route=/plugins&theme=paper&mode=${mode}&lang=en`);
    await page.locator("html[data-gallery-ready]").waitFor();
    await expect.poll(() => token("--primary")).toBe("#7a3b12");
    expect(await token("--background")).toBe(frost);
  }
});

test("Appearance keeps pack names and choices readable at 320 px and XL text", async ({ page }) => {
  await openAppearance(page, 320, "xl");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(page.locator("html")).toHaveCSS("font-size", "20px");
  const clips = (names) =>
    page
      .locator(names)
      .evaluateAll((nodes) =>
        nodes
          .filter((n) => n.scrollWidth > n.clientWidth + 1 || n.clientWidth < 1)
          .map((n) => n.textContent),
      );
  await expect(themes(page).getByRole("radio")).toHaveCount(5);
  expect(await clips('[role="radiogroup"] label > span, [data-slot="item-title"]')).toEqual([]);
  await openThemePacks(page);
  await page.locator('[data-settings-anchor="fonts"]').getByRole("button").first().click();
  await expect(page.getByRole("radiogroup", { name: "Code font", exact: true })).toBeVisible();
  expect(
    await clips('[data-pack-id], [data-slot="item-title"], [role="radiogroup"] label > span'),
  ).toEqual([]);
});

for (const width of [390, 1440]) {
  test(
    "An invalid theme file is explained in its row, and the button beside it stays free, at " +
      width +
      "px",
    async ({ page }) => {
      await openAppearance(page, width);
      await openThemePacks(page);
      const button = page.getByRole("button", { name: /choose file/i });
      const row = page.locator('[data-slot="item"]').filter({ has: button });
      const said = row.getByRole("alert");
      // Refused for the same reason a second time, it says the same words, and shows them again.
      for (let time = 1; time <= 2; time += 1) {
        const choose = page.waitForEvent("filechooser");
        await button.click();
        const chooser = await choose;
        // The row out of sight, as when a file is dropped on the packs above it: the refusal, a line
        // under the row, has to come into view by itself.
        await expect(async () => {
          // A theme and not their group, which has no box of its own (display: contents).
          await themes(page)
            .getByRole("radio")
            .first()
            .evaluate((node) => node.scrollIntoView({ block: "start" }));
          await expect(button).not.toBeInViewport({ timeout: 200 });
        }).toPass();
        await chooser.setFiles({
          name: "wrong.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("invalid"),
        });
        await expect(said, `refused, time ${time}`).toBeInViewport();
      }
      for (const el of [said, button]) {
        // The words push the button down a line, which can take it past a phone's edge.
        await el.evaluate((node) => node.scrollIntoView({ block: "center" }));
        await expect
          .poll(() =>
            el.evaluate((node) => {
              const rect = node.getBoundingClientRect();
              return node.contains(
                document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2),
              );
            }),
          )
          .toBe(true);
      }
      await expect(page.locator('[data-slot="toast"]')).toHaveCount(0);
    },
  );
}

test("Host breakpoints override the Kit's default width", async ({ page }) => {
  // The Cost Center's date range: as wide as its words by the Kit (`w-fit`), `w-28` by the page,
  // and on a phone its share of the row (`max-sm:flex-1`).
  await page.goto("/app.html?route=/usage&mode=light&lang=en");
  await page.locator("html[data-gallery-ready]").waitFor();
  const range = page.getByRole("combobox", { name: "Date range", exact: true });
  // How much wider than `w-28` it stands.
  const over = () =>
    range.evaluate((el) => {
      const probe = document.createElement("i");
      probe.style.cssText = "position:fixed;width:calc(var(--spacing) * 28)";
      el.after(probe);
      const by = el.getBoundingClientRect().width - probe.getBoundingClientRect().width;
      probe.remove();
      return Math.round(by);
    });
  await page.setViewportSize({ width: 1440, height: 844 });
  await expect(range).toBeVisible();
  await expect.poll(over).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(over).not.toBe(0);
});

test("Collapsing the sidebar releases space for the conversation", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app.html?route=/chat/s-hooks-index&mode=light&lang=en");
  await page.locator("html[data-gallery-ready]").waitFor();
  // The content card starts where the sidebar ends: the conversation's room is the card's.
  const card = page.locator(".shell-card");
  const width = () => card.evaluate((node) => node.getBoundingClientRect().left);
  const open = await width();
  expect(open).toBeGreaterThan(200);
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  // Folded, the sidebar keeps its column of icons, and the card starts where that ends.
  await expect.poll(width).toBeLessThan(60);
  await expect(page.locator(".ui-shell:not([data-folding])")).toBeVisible();
  const column = await page.locator('[data-slot="sidebar-container"]').boundingBox();
  expect(column.width).toBeGreaterThan(30);
  expect(await width()).toBeCloseTo(column.x + column.width, 0);
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect.poll(width).toBeCloseTo(open, 0);
});
