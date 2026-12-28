/** The Harness Map's table of the components: what each is made of, and the guides written for it. */
import { expect, test } from "@playwright/test";

const part = (page) => page.locator("#components");
const table = (page) => part(page).getByRole("table");
const name = (page, title) => table(page).getByRole("button", { name: title, exact: true });
const row = (page, id) => table(page).locator(`[data-row="capabilities/${id}"]`);
const opened = (page) => table(page).locator('[data-row] [aria-expanded="true"]');

async function open(page, path, { locale = "en", width = 1440, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(page.locator(".rp-details").first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
}

/** Text of the table that leaves its cell or the window. */
const untidy = (page) =>
  part(page).evaluate((root) => {
    const faults = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const node = walk.currentNode;
      const parent = node.parentElement;
      if (!node.data.trim() || !parent.checkVisibility()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const cell = parent.closest("th, td")?.getBoundingClientRect();
      for (const rect of range.getClientRects()) {
        if (rect.right > innerWidth) faults.push(`cut: ${node.data}`);
        if (cell && (rect.left < cell.left - 1 || rect.right > cell.right + 1))
          faults.push(`out of its cell: ${node.data}`);
      }
    }
    if (document.documentElement.scrollWidth > innerWidth) faults.push("the page scrolls sideways");
    return faults;
  });

for (const width of [1920, 1440, 1024, 390])
  for (const locale of ["zh", "en"])
    test(`nothing leaves its cell, with every row open once, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, "/map/?tree=features", { locale, width });
      await expect(table(page).locator("[data-row]")).toHaveCount(19);
      expect(await untidy(page)).toEqual([]);
      const names = table(page).locator("[data-row] th button");
      for (const one of await names.all()) {
        await one.press("Enter");
        await expect(one).toHaveAttribute("aria-expanded", "true");
        const folds = table(page).locator('.sf-fold[aria-expanded="false"]');
        while ((await folds.count()) > 0) await folds.first().click();
        expect(await untidy(page), await one.innerText()).toEqual([]);
      }
    });

test("every component has a guide for each reader, and says how long it is", async ({ page }) => {
  await open(page, "/map/?tree=features");
  const rows = await table(page)
    .locator("[data-row]")
    .evaluateAll((all) =>
      all.map((one) => ({
        id: one.dataset.row,
        guides: [...one.querySelectorAll(".sf-guide a")].map((link) => [
          Number(link.textContent.replace(/\D/g, "")),
          link.getAttribute("href"),
        ]),
      })),
    );
  expect(rows).toHaveLength(19);
  for (const { id, guides } of rows) {
    const [person, developer, agent] = guides;
    expect(person[1], id).toContain(`/map/${id}/`);
    expect(developer[1], id).toContain(
      `penguin-harness-dev/reference/components/${id.slice(id.indexOf("/") + 1)}.md`,
    );
    expect(agent[1], id).toMatch(/^https:\/\/github\.com\/.*\.md$/);
    for (const [size] of guides) expect(size, id).toBeGreaterThan(0);
  }
});

test("a person's guide opens beside the table, which stays", async ({ page }) => {
  await open(page, "/map/?tree=features&mark=browser");
  await row(page, "browser")
    .getByRole("link", { name: /^Browser: For people/ })
    .click();
  await expect(page.getByRole("complementary").getByRole("heading", { level: 2 })).toContainText(
    "Browser",
  );
  await expect(row(page, "browser")).toBeInViewport({ ratio: 1 });
  await expect(opened(page)).toHaveText("Browser");
});

test("the lines of the components and what they share add up to all the code", async ({ page }) => {
  await open(page, "/map/?tree=features");
  const sum = await table(page).evaluate((one) =>
    [...one.querySelectorAll("tbody .sf-code > div > span:first-child")].reduce(
      (all, { textContent }) => all + Number(textContent.replace(/\D/g, "")),
      0,
    ),
  );
  await expect(
    page.locator(".ls-numbers").getByRole("link", { name: /lines of code/ }),
  ).toContainText(sum.toLocaleString("en-US"));
});

test("in each column the numbers end, and the bars begin, on one line", async ({ page }) => {
  for (const width of [1440, 1024]) {
    await open(page, "/map/?tree=features", { width });
    const spread = await table(page).evaluate((one) => {
      const wide = (all) => Math.max(...all) - Math.min(...all);
      const rows = [...one.querySelectorAll("[data-row]")];
      const right = (node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getBoundingClientRect().right;
      };
      const numbers = [2, 3, 4, 5, 6].map((at) =>
        wide(rows.map((cells) => right(cells.children[at].querySelector(".sf-wide, a")))),
      );
      const bars = [...one.querySelectorAll(".sf-code i")];
      return [...numbers, wide(bars.map((bar) => bar.getBoundingClientRect().left))];
    });
    for (const off of spread) expect(off).toBeLessThan(1);
  }
});

test("one row is open at a time, and the address says which", async ({ page }) => {
  await open(page, "/map/?tree=features");
  await expect(opened(page)).toHaveCount(0);
  await name(page, "Chat").click();
  await expect(opened(page)).toHaveText("Chat");
  // The row that is pressed stays where it is, though the one above it closes.
  const browser = name(page, "Browser");
  await browser.scrollIntoViewIfNeeded();
  const before = await browser.boundingBox();
  await browser.click();
  await expect(page).toHaveURL(/tree=features&mark=browser$/);
  await expect(opened(page)).toHaveText("Browser");
  expect(Math.abs((await browser.boundingBox()).y - before.y)).toBeLessThanOrEqual(1);
  const detail = table(page).locator(".sf-detail");
  for (const text of [
    "penguin browser",
    "plugins/browser-automation",
    "How a person uses it",
    "How an Agent uses it",
  ])
    await expect(detail).toContainText(text);
  await browser.click();
  await expect(opened(page)).toHaveCount(0);
  await page.goBack();
  await expect(opened(page)).toHaveText("Browser");
  await page.reload();
  await expect(opened(page)).toHaveText("Browser");
  await expect(browser).toBeInViewport({ ratio: 1 });
});

test("a file named in the open row is explained beside it, and the row stays open", async ({
  page,
}) => {
  await open(page, "/map/?tree=features&mark=browser");
  await table(page).getByRole("link", { name: "builtin-browser/" }).click();
  await expect(page.getByRole("complementary")).toContainText("builtin-browser/");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(opened(page)).toHaveText("Browser");
});

test("the arrow keys go from row to row, Enter opens one", async ({ page }) => {
  await open(page, "/map/?tree=features");
  await name(page, "Chat").focus();
  await page.keyboard.press("ArrowDown");
  await expect(name(page, "A2UI")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(name(page, "A2UI")).toHaveAttribute("aria-expanded", "true");
  await expect(name(page, "A2UI")).toBeFocused();
  await page.keyboard.press("End");
  await expect(name(page, "Multimodal")).toBeFocused();
});
