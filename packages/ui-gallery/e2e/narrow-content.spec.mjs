/** Check what actually fits once the gallery's bundled fonts have loaded. */
import { expect, test } from "@playwright/test";

async function open(page, route, width, size, lang = "en") {
  await page.setViewportSize({ width, height: 844 });
  await page.goto(`/app.html?route=${route}&theme=modern&lang=${lang}&size=${size}`);
  await page.locator("html[data-gallery-ready]").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

test("the new chat wordmark fits one line at the largest text size", async ({ page }) => {
  await open(page, "/chat/new", 320, "xl", "zh");
  const title = page.locator('[data-slot="brand"] h1');
  await expect(title).toBeVisible();
  expect(
    await title.evaluate((el) => {
      const line = parseFloat(getComputedStyle(el).lineHeight);
      return el.clientHeight <= line + 1 && el.scrollWidth <= el.clientWidth + 1;
    }),
  ).toBe(true);
});

test("a long MCP result leaves the event name and disclosure in the row", async ({ page }) => {
  await open(page, "/chat/s-harness-rows", 390, "l");
  const name = page.getByText("MCP connect", { exact: true });
  const row = page.getByRole("button", { name: /MCP connect/ });
  await expect(name).toBeVisible();
  expect(
    await name.evaluate((el) => {
      const summary = el.closest("[data-step-summary]");
      return el.scrollWidth <= summary.clientWidth + 1;
    }),
  ).toBe(true);
  expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});

// The dock beside a 1280px window holds one column, the tree; from 1440px the preview is beside it.
for (const { width, split } of [
  { width: 1280, split: false },
  { width: 1440, split: true },
]) {
  test(`the default Files pane leaves room for README.md at ${width}px`, async ({ page }) => {
    await open(page, "/chat/s-hooks-index", width, "m");
    await page.getByTestId("dock-launcher-ball").click();
    await page.getByText("Files", { exact: true }).last().click();
    const file = page
      .locator('[data-tree-path="README.md"]')
      .getByText("README.md", { exact: true });
    await expect(file).toBeVisible();
    // In one column the tree has the whole row; the preview stays mounted beside it, undrawn.
    await expect(page.getByText("Select a file to preview", { exact: true })).toBeVisible({
      visible: split,
    });
    await page.evaluate(() => document.fonts.ready);
    expect(await file.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  });
}

for (const lang of ["en", "zh"]) {
  test(`the model search scope fits at the largest text size in ${lang}`, async ({ page }) => {
    await open(page, "/models", 320, "xl", lang);
    const input = page.locator('input[type="search"]:visible').first();
    await expect(input).toBeVisible();
    expect(
      await input.evaluate((el) => {
        const font = getComputedStyle(el, "::placeholder");
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.font = font.font;
        const width = ctx.measureText(el.placeholder).width;
        return width > 0 && width <= el.clientWidth;
      }),
    ).toBe(true);
  });
}

test("what a sidebar entry says at its end stands at the row's end", async ({ page }) => {
  await open(page, "/apps", 1440, "m");
  const notes = page.locator("[data-nav-count]");
  await expect(notes).toHaveCount(2);
  const gaps = await notes.evaluateAll((all) =>
    all.map(
      (note) =>
        note.closest('[data-sidebar="menu-button"]').getBoundingClientRect().right -
        note.getBoundingClientRect().right,
    ),
  );
  for (const gap of gaps) {
    expect(gap).toBeGreaterThan(4);
    expect(gap).toBeLessThan(12);
  }
});

test("tabs come to rest at the same place however late the font arrives", async ({ page }) => {
  const rest = async (late) => {
    await page.route(/\.woff2/, async (route) => {
      await new Promise((done) => setTimeout(done, late));
      await route.continue();
    });
    await open(page, "/agents/docs-expert?tab=schedules", 390, "m");
    const list = page.locator('main [data-slot="tabs-list"]').first();
    await expect(list.locator('[aria-selected="true"]')).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(300);
    await page.unroute(/\.woff2/);
    return list.evaluate((el) => el.scrollLeft);
  };
  const soon = await rest(0);
  expect(soon).toBeGreaterThan(0);
  expect(await rest(1500)).toBe(soon);
});

test("tabs that someone has moved stay there when one gets wider", async ({ page }) => {
  await open(page, "/agents/docs-expert?tab=overview", 390, "m");
  const list = page.locator('main [data-slot="tabs-list"]').first();
  await expect(list).toBeVisible();
  const [moved, after] = await list.evaluate(async (el) => {
    const drawn = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    await drawn();
    el.scrollLeft = el.scrollWidth;
    await drawn();
    const moved = el.scrollLeft;
    el.querySelector('[role="tab"]:not([aria-selected="true"])').append(" and more");
    await drawn();
    return [moved, el.scrollLeft];
  });
  expect(moved).toBeGreaterThan(0);
  expect(after).toBe(moved);
});
