/** Modules and hot update on the Harness Map's page, as a reader uses it: measured, not looked at. */
import { expect, test } from "@playwright/test";

const part = (page) => page.locator("#modules");
const view = (page, name) => part(page).getByRole("tab", { name, exact: true });
const button = (page, name) => part(page).getByRole("button", { name, exact: true });
const lit = (page) => part(page).locator(".mo-tile[data-lit] .mo-name");

async function open(page, { path = "/map/", locale = "en", width = 1440, look = "" } = {}) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(part(page).getByRole("tab").first()).toBeVisible();
  await expect(page.locator(".take-task").first()).toBeVisible();
  if (look) await page.addStyleTag({ content: look });
  await page.evaluate(() => document.fonts.ready);
}

/** What is wrong in the part: texts that leave their box, touch another, or lie on an arrow. */
const untidy = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("#modules");
    const faults = [];
    const texts = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const parent = walk.currentNode.parentElement;
      if (!walk.currentNode.data.trim() || parent.closest(".sr-only")) continue;
      if (!parent.checkVisibility({ visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      const holder = parent.closest(".mo-number, .mo-count");
      const rects = holder ? [holder.getBoundingClientRect()] : [...range.getClientRects()];
      const box = holder ? null : parent.closest(".mo-tile, .mo-box, .mo-kernel, .mo-block, .mo");
      for (const rect of rects) {
        texts.push({ rect, parent, node: walk.currentNode });
        const edge = box?.getBoundingClientRect();
        if (edge && (rect.left < edge.left - 1 || rect.right > edge.right + 1))
          faults.push(`"${walk.currentNode.data}" leaves its box`);
      }
    }
    const meet = (a, b) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 5;
    texts.forEach((a, i) =>
      texts.slice(i + 1).forEach((b) => {
        if (a.node !== b.node && meet(a.rect, b.rect))
          faults.push(`"${a.node.data}" lies on "${b.node.data}"`);
      }),
    );
    for (const arrow of root.querySelectorAll(".mo-arrow")) {
      if (!arrow.checkVisibility()) continue;
      const cell = arrow.getBoundingClientRect();
      const flat = ["right", "left"].includes(arrow.dataset.to);
      const [x, y] = [cell.left + cell.width / 2, cell.top + cell.height / 2];
      const line = flat
        ? { left: cell.left, right: cell.right, top: y - 1, bottom: y + 1 }
        : { left: x - 1, right: x + 1, top: cell.top, bottom: cell.bottom };
      for (const { rect, parent, node } of texts) {
        if (parent.closest(".mo-number")) continue;
        const across = Math.min(line.right, rect.right) - Math.max(line.left, rect.left);
        const along = Math.min(line.bottom, rect.bottom) - Math.max(line.top, rect.top);
        if (across > 0 && along > 0) faults.push(`an arrow runs through "${node.data}"`);
      }
    }
    if (document.documentElement.scrollWidth > innerWidth) faults.push("the page scrolls sideways");
    return [...new Set(faults)];
  });

const WIDER = "#modules * { letter-spacing: 0.06em }";
for (const width of [1920, 1440, 1024, 768, 390, 360])
  for (const locale of ["zh", "en"])
    test(`every text has its room in both views, ${width} ${locale}`, async ({ page }) => {
      for (const look of ["", WIDER])
        for (const query of ["modules=plug-in", "modules=update&mark=wait"]) {
          await open(page, { path: `/map/?${query}`, locale, width, look });
          expect(await untidy(page), `${query} ${look && "in a wider font"}`).toEqual([]);
        }
    });

test("a plugin lights the slots it fills, and such a slot lights the plugin", async ({ page }) => {
  await open(page);
  await expect(part(page).getByRole("button", { pressed: true })).toHaveText("Multimodal tools");
  await expect(lit(page).filter({ hasText: "Tool models" })).toBeVisible();

  await button(page, "Goal mode").click();
  await expect(lit(page)).toHaveText(["Hooks"]);
  await expect(page).toHaveURL(/modules=plug-in&mark=goal$/);

  await part(page).getByRole("button", { name: "Hooks" }).click();
  await expect(lit(page).filter({ hasText: "Goal mode" })).toBeVisible();
  await expect(part(page)).toContainText("PluginLibraryModule.hooks");

  await page.goBack();
  await expect(lit(page)).toHaveText(["Hooks"]);
});

test("the product's own modules use the same slots as the plugins", async ({ page }) => {
  await open(page);
  for (const from of ["Built-in modules", "Task Manager"]) {
    await button(page, from).click();
    await expect(button(page, from)).toHaveAttribute("aria-pressed", "true");
    for (const slot of ["HTTP routes", "Options", "Pages"])
      await expect(lit(page).filter({ hasText: slot }), `${from}: ${slot}`).toBeVisible();
  }
});

for (const width of [1440, 1024, 390])
  test(`nothing moves as the choice changes, ${width}`, async ({ page }) => {
    for (const query of ["modules=plug-in", "modules=update"]) {
      await open(page, { path: `/map/?${query}`, width });
      const height = () => part(page).evaluate((one) => one.offsetHeight);
      const first = await height();
      for (const choice of await part(page).locator("[data-choice]").all()) {
        await choice.click();
        await expect(choice).toHaveAttribute("aria-pressed", "true");
        expect(await height(), await choice.textContent()).toBe(first);
      }
    }
  });

test("a step lights its place in the drawing, whichever of the two is used", async ({ page }) => {
  await open(page);
  await view(page, "Hot update").click();
  const drawing = part(page).getByRole("group", { name: "What happens as the version changes" });
  const boxes = drawing.locator(".mo-box[data-lit] b");
  await expect(boxes).toHaveText([]);

  const step = part(page).getByRole("button", { name: "New requests wait" });
  await step.focus();
  await page.keyboard.press("Enter");
  await expect(step).toHaveAttribute("aria-pressed", "true");
  await expect(boxes).toHaveText(["New requests", "Old version", "HMR layer"]);
  await expect(drawing).toContainText("waiting");
  await expect(page).toHaveURL(/modules=update&mark=wait$/);

  await drawing.locator(".mo-number").first().hover();
  await expect(boxes).toHaveText(["Code of the new version", "New version"]);
  await page.mouse.move(0, 0);
  await step.press("Enter");
  await expect(boxes).toHaveText([]);
});

test("a box opens its place, and the view stays as it was", async ({ page }) => {
  await open(page, { path: "/map/?modules=update&mark=back" });
  await part(page)
    .getByRole("button", { name: /^HMR layer/ })
    .click();
  await expect(page).toHaveURL(/\/map\/engine\/update\/survives\/$/);
  await expect(page.getByRole("complementary")).toBeVisible();
  await expect(view(page, "Hot update")).toHaveAttribute("aria-selected", "true");
  await expect(part(page).getByRole("button", { name: /^If it does not start/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("an address brings the part into sight, and one that names nothing shows it as at first", async ({
  page,
}) => {
  await open(page, { path: "/map/?modules=plug-in&mark=HttpModule.upgrades" });
  await expect(part(page).getByRole("heading", { level: 2 })).toBeInViewport();
  await expect(lit(page)).toHaveText(["Browser Automation"]);
  await open(page, { path: "/map/?modules=plug-in&mark=moon" });
  await expect(part(page).getByRole("button", { pressed: true })).toHaveText("Multimodal tools");
});
