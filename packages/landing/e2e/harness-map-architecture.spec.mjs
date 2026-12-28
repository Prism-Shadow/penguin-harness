/** The Harness Map's diagram of the code: its bands, a chosen component, and what a box uses. */
import { expect, test } from "@playwright/test";

const part = (page) => page.locator("#architecture");
const box = (page, id) => part(page).locator(`[data-box="${id}"]`);
const choice = (page, name) =>
  part(page).getByRole("group", { name: "Component" }).getByRole("button", { name, exact: true });
const lit = (page) => part(page).locator('[data-box]:is([data-state="on"], [data-state="home"])');
const drawer = (page) => page.getByRole("complementary", { name: "Details" });

async function open(page, path = "/map/", { locale = "en", width = 1440, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  // The late chunk brings the layers of the libraries.
  await expect(part(page).locator(".ar-layers[data-ready]")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

for (const locale of ["zh", "en"])
  test(`the part fits on one screen under the site's bar, ${locale}`, async ({ page }) => {
    await open(page, "/map/", { locale });
    const { height } = await part(page).boundingBox();
    const bar = await page.getByRole("banner").boundingBox();
    expect(height).toBeLessThanOrEqual(900 - bar.height);
  });

test("every box is as wide as the others of its column, and its number ends at its edge", async ({
  page,
}) => {
  await open(page);
  const faults = await part(page).evaluate((root) => {
    const faults = [];
    const columns = new Map();
    for (const one of root.querySelectorAll(".ar-box")) {
      const { left, right } = one.getBoundingClientRect();
      if (!one.style.getPropertyValue("--span")) {
        const known = columns.get(Math.round(left)) ?? right;
        columns.set(Math.round(left), known);
        if (Math.abs(known - right) > 1) faults.push(`${one.dataset.box} is out of its column`);
      }
      const number = one.querySelector(".ar-size")?.getBoundingClientRect();
      if (number && Math.abs(right - number.right - 9.5) > 1)
        faults.push(`${one.dataset.box} has its number elsewhere`);
    }
    if (columns.size !== 5) faults.push(`${columns.size} columns`);
    return faults;
  });
  expect(faults).toEqual([]);
});

test("a chosen component lights the boxes of its code, in the address and back", async ({
  page,
}) => {
  await open(page);
  await expect(lit(page)).toHaveCount(0);
  const at = await part(page).boundingBox();
  await choice(page, "Browser").click();
  await expect(page).toHaveURL(/\/map\/\?mark=browser$/);
  await expect(choice(page, "Browser")).toHaveAttribute("aria-pressed", "true");
  await expect(box(page, "extensions/plugins/browser-automation")).toHaveAttribute(
    "data-state",
    "home",
  );
  await expect(box(page, "libraries/db")).toHaveAttribute("data-state", "away");
  await expect(drawer(page)).toHaveCount(0);
  // The numbers of the lit boxes are the whole of it, as the line above them says.
  const numbers = await lit(page)
    .locator(".ar-size")
    .evaluateAll((all) => all.map((one) => Number(one.firstChild.data.replace(",", ""))));
  const sum = numbers.reduce((all, one) => all + one, 0);
  await expect(part(page).locator(".ar-lead")).toHaveText(
    `Browser: ${sum.toLocaleString("en-US")} lines in ${numbers.length} places`,
  );
  // Nothing has moved.
  expect((await part(page).boundingBox()).height).toBe(at.height);
  await page.reload();
  await expect(choice(page, "Browser")).toHaveAttribute("aria-pressed", "true");
  await choice(page, "Browser").click();
  await expect(page).toHaveURL(/\/map\/$/);
  await expect(lit(page)).toHaveCount(0);
  await page.goBack();
  await expect(choice(page, "Browser")).toHaveAttribute("aria-pressed", "true");
});

test("a box opens its details and the chosen component stays", async ({ page }) => {
  await open(page, "/map/?mark=terminal");
  await box(page, "libraries/terminal").click();
  await expect(drawer(page).getByRole("heading", { level: 2, name: "terminal" })).toBeVisible();
  await expect(choice(page, "Terminal")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
  await expect(choice(page, "Terminal")).toHaveAttribute("aria-pressed", "true");
});

test("a component marked in a list is chosen here, and choosing here marks it there", async ({
  page,
}) => {
  await open(page, "/map/?tree=code&mark=terminal");
  await expect(choice(page, "Terminal")).toHaveAttribute("aria-pressed", "true");
  await choice(page, "Cost").click();
  await expect(page).toHaveURL(/tree=code&mark=cost$/);
  await expect(page.locator('#lists [data-entry="libraries/observability"]')).toHaveAttribute(
    "data-state",
    "near",
  );
});

test("what a box uses is marked under the pointer and under the keyboard, never above it", async ({
  page,
}) => {
  await open(page);
  await box(page, "libraries/session").hover();
  await expect(box(page, "engine/core")).toHaveAttribute("data-used", "");
  await page.mouse.move(0, 0);
  await expect(part(page).locator("[data-used]")).toHaveCount(0);
  const names = await part(page)
    .locator(".ar-band .ar-box")
    .evaluateAll((all) => all.map((one) => one.dataset.box));
  // From the keyboard, box by box.
  await box(page, names[0]).focus();
  await page.keyboard.press("Shift+Tab");
  let marked = 0;
  for (const name of names) {
    await page.keyboard.press("Tab");
    await expect(box(page, name)).toBeFocused();
    const { used, above } = await part(page).evaluate((root) => {
      const row = (one) => one.closest(".ar-layers > li") ?? one.closest(".ar-band");
      const from = row(document.activeElement).getBoundingClientRect().top;
      const all = [...root.querySelectorAll(".ar-band [data-used]")];
      return {
        used: all.length,
        above: all
          .filter((one) => row(one).getBoundingClientRect().top < from - 1)
          .map((one) => one.dataset.box),
      };
    });
    expect(above, `${name} uses what stands above it`).toEqual([]);
    marked += used;
  }
  expect(marked).toBeGreaterThan(100);
});

test("on a phone a list to choose from stands in for the names", async ({ page }) => {
  await open(page, "/map/", { width: 390, height: 844 });
  await expect(choice(page, "Browser")).toHaveCount(0);
  const select = part(page).getByRole("combobox", { name: "Component" });
  await select.selectOption({ label: "Browser" });
  await expect(page).toHaveURL(/\?mark=browser$/);
  await expect(lit(page).first()).toBeVisible();
  await select.selectOption({ index: 0 });
  await expect(page).toHaveURL(/\/map\/$/);
  await expect(lit(page)).toHaveCount(0);
});

for (const width of [1440, 1200, 1024, 768, 390])
  test(`a font wider by an eighth cuts nothing off and covers nothing, ${width}`, async ({
    page,
  }) => {
    for (const locale of ["zh", "en"]) {
      await open(page, "/map/?mark=chat", { locale, width });
      const faults = await part(page).evaluate((root) => {
        root.style.letterSpacing = "0.06em";
        const faults = [];
        const lines = [];
        const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const node = walk.currentNode;
          const parent = node.parentElement;
          if (!node.data.trim() || parent.closest(".sr-only, select, .ar-plug button > span"))
            continue;
          if (!parent.checkVisibility({ visibilityProperty: true })) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const holder = parent.closest("button, li, section").getBoundingClientRect();
          for (const rect of range.getClientRects()) {
            lines.push({ node, rect });
            if (rect.right > holder.right + 1 || rect.bottom > holder.bottom + 1)
              faults.push(`out of its box: ${node.data}`);
          }
        }
        for (const [i, a] of lines.entries())
          for (const b of lines.slice(i + 1)) {
            if (a.node === b.node) continue;
            const w = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
            const h = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
            if (w > 1 && h > 5) faults.push(`over: ${a.node.data} / ${b.node.data}`);
          }
        if (document.documentElement.scrollWidth > innerWidth) faults.push("scrolls sideways");
        return faults;
      });
      expect(faults, locale).toEqual([]);
    }
  });
