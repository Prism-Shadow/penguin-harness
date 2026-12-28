/** The Harness Map's diagram of the repositories, and the panel of the chosen one. */
import { expect, test } from "@playwright/test";

const part = (page) => page.locator("#repositories");
/** By its name on GitHub. */
const box = (page, name) =>
  part(page).getByRole("button", { name: new RegExp(`(^|\\s)${name}$`, "i") });
const chosen = (page) => part(page).locator('button[aria-pressed="true"]');
const panel = (page, name) => part(page).getByRole("region", { name, exact: true });
const lit = (page) => part(page).locator(".rp-arrow[data-lit]").allInnerTexts();

async function open(page, path, { locale = "en", width = 1440, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(part(page).getByRole("link").first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
}

test("the product is chosen at first, and the page stays at its top", async ({ page }) => {
  await open(page, "/map/?view=repositories");
  await expect(chosen(page)).toHaveCount(1);
  await expect(panel(page, "penguin-harness")).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(page.getByRole("complementary")).toHaveCount(0);
});

test("choosing one shows its details below, lights its arrows and moves nothing", async ({
  page,
}) => {
  await open(page, "/map/repositories/");
  const places = () =>
    part(page).evaluate((root) =>
      [...root.querySelectorAll(".rp, .rp *, .rp-panel")].map((one) => {
        const { left, top, width, height } = one.getBoundingClientRect();
        const { top: from } = root.getBoundingClientRect();
        return [left, top - from, width, height].map(Math.round).join();
      }),
    );
  const before = await places();
  const below = await page.evaluate(() => document.documentElement.scrollHeight);
  for (const [name, arrows] of [
    ["penguin-harness-rsi-platform", 3],
    ["penguin-harness-plugins", 3],
    ["penguin-harness-pet", 1],
    ["travel-agent", 0],
  ]) {
    await box(page, name).click();
    await expect(page).toHaveURL(new RegExp(`/map/repositories/${name}/$`));
    await expect(chosen(page)).toHaveCount(1);
    await expect(box(page, name)).toHaveAttribute("aria-pressed", "true");
    await expect(panel(page, name).getByRole("link", { name, exact: true })).toHaveAttribute(
      "href",
      `https://github.com/Prism-Shadow/${name}`,
    );
    expect((await lit(page)).length, name).toBe(arrows);
    expect(await places(), name).toEqual(before);
  }
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(below);
  await expect(page.getByRole("complementary")).toHaveCount(0);
  // The choice again keeps it: there is always one.
  await box(page, "travel-agent").click();
  await expect(panel(page, "travel-agent")).toBeVisible();
});

test("a choice shows its name and its button, however low the panel stands", async ({ page }) => {
  for (const size of [
    { width: 1440, height: 700 },
    { width: 390, height: 844 },
  ]) {
    await open(page, "/map/repositories/", size);
    await box(page, "penguin-harness-apps").click();
    await expect(
      panel(page, "penguin-harness-apps").getByRole("button", { name: /Copy/ }),
    ).toBeInViewport({ ratio: 1 });
  }
});

test("every address of a repository leads to it, in sight and without a drawer", async ({
  page,
}) => {
  for (const [path, name] of [
    ["/map/?tree=repositories", "penguin-harness"],
    ["/map/?tree=repositories&mark=penguin-harness-apps", "penguin-harness-apps"],
    ["/map/repositories/penguin-harness-apps/", "penguin-harness-apps"],
    ["/map/repositories/gdpevo/", "GDPevo"],
    ["/map/repositories/others/", "penguin-harness"],
  ]) {
    await open(page, path);
    await expect(panel(page, name), path).toBeVisible();
    await expect(box(page, name), path).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("tab", { name: "Repositories" }), path).toBeInViewport({
      ratio: 1,
    });
    await expect(box(page, name), path).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("complementary"), path).toHaveCount(0);
  }
});

test("Back and a reload restore the choice, and another part's address leaves it", async ({
  page,
}) => {
  await open(page, "/map/?view=repositories");
  await box(page, "artspec").click();
  await box(page, "awesome-rsi").click();
  await page.goBack();
  await expect(panel(page, "artspec")).toBeVisible();
  await page.reload();
  await expect(panel(page, "artspec")).toBeVisible();
  await page.locator("#lists").getByRole("tab", { name: "CLI", exact: true }).click();
  await expect(page).toHaveURL(/\?tree=cli$/);
  await expect(panel(page, "artspec")).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/\?view=repositories$/);
  await expect(chosen(page)).toHaveCount(1);
});

test("taking part is one line: a prompt to copy, and to read before", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, "/map/repositories/");
  const line = part(page).locator(".rp-begin");
  await line.getByRole("button", { name: "Copy setup prompt" }).click();
  await expect(line).toContainText("Copied");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("Prism-Shadow/penguin-harness");
  await line.getByRole("button", { name: "See what it says" }).click();
  expect((await line.locator("pre").innerText()).trim()).toBe(copied.trim());
});

test("a Skill to develop with says what it is easily taken for", async ({ page }) => {
  await open(page, "/map/repositories/");
  const details = panel(page, "penguin-harness");
  const more = details.getByRole("button", {
    name: "What penguin-harness-frontend is easily taken for",
  });
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(details.getByText("web-design")).toBeInViewport();
});

test("a search from the picture of the repositories opens beside it", async ({ page }) => {
  await open(page, "/map/repositories/");
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("combobox", { name: "Find a place on the map" })).toBeFocused();
  await page.keyboard.type("Terminal");
  await expect(page.getByRole("option").first()).toContainText("Terminal");
  await page.keyboard.press("Enter");
  // The picture stays, so nothing above what is being read moves; the details open beside it.
  await expect(page.getByRole("complementary").getByRole("heading", { level: 2 })).toContainText(
    "Terminal",
  );
  await expect(chosen(page)).toHaveCount(1);
});

test("works from the keyboard, and the prompt can be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, "/map/repositories/");
  await box(page, "penguin-harness-apps").focus();
  await page.keyboard.press("Enter");
  const details = panel(page, "penguin-harness-apps");
  await expect(details).toBeVisible();
  await expect(box(page, "penguin-harness-apps")).toBeFocused();
  await details.getByRole("button", { name: /Copy/ }).click();
  await expect(details).toContainText("Copied");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("Prism-Shadow/penguin-harness-apps");
  // The next one has not been copied.
  await box(page, "penguin-harness-plugins").click();
  await expect(panel(page, "penguin-harness-plugins")).not.toContainText("Copied");
});

/** Arrows that miss the boxes they join or run through one, and text that leaves its box. */
const faults = (page) =>
  part(page).evaluate((root) => {
    const found = [];
    const boxes = [...root.querySelectorAll(".rp-repo")];
    const visible = (one) => one.checkVisibility() && one.getClientRects().length > 0;
    for (const arrow of [...root.querySelectorAll(".rp-arrow")].filter(visible)) {
      const { left, right, top, bottom } = arrow.getBoundingClientRect();
      const x = (left + right) / 2;
      const y = (top + bottom) / 2;
      const level = getComputedStyle(arrow, "::before").borderTopWidth !== "0px";
      const [from, to] = level
        ? [
            { left, right: left, top: y, bottom: y },
            { left: right, right, top: y, bottom: y },
          ]
        : [
            { left: x, right: x, top, bottom: top },
            { left: x, right: x, top: bottom, bottom },
          ];
      const line = {
        left: from.left,
        right: to.right,
        top: Math.min(from.top, to.top),
        bottom: Math.max(from.bottom, to.bottom),
      };
      const ends = [...boxes, ...root.querySelectorAll(".rp-listed, .rp-port, .rp-block")];
      for (const end of [from, to])
        if (
          !ends.some((one) => {
            const at = one.getBoundingClientRect();
            const near = 14;
            return (
              end.left >= at.left - near &&
              end.right <= at.right + near &&
              end.top >= at.top - near &&
              end.bottom <= at.bottom + near
            );
          })
        )
          found.push(`${arrow.innerText}: an end at nothing`);
      for (const one of boxes) {
        const at = one.getBoundingClientRect();
        const w = Math.min(line.right, at.right) - Math.max(line.left, at.left);
        const h = Math.min(line.bottom, at.bottom) - Math.max(line.top, at.top);
        if (Math.max(w, h) > 2 && Math.min(w, h) >= 0)
          found.push(`${arrow.innerText} runs through ${one.innerText}`);
      }
    }
    for (const one of root.querySelectorAll(
      ".rp-repo, .rp-port, .rp-arrow > span, .rp-details, .rp-begin",
    ))
      if (visible(one) && one.scrollWidth > one.clientWidth + 1)
        found.push(`out of its box: ${one.innerText}`);
    if (document.documentElement.scrollWidth > innerWidth) found.push("scrolls sideways");
    return found;
  });

for (const width of [1440, 1024, 960, 768, 390])
  for (const locale of ["zh", "en"])
    test(`the diagram holds together, ${width} ${locale}`, async ({ page }) => {
      await open(page, "/map/repositories/penguin-harness-benchmark/", { locale, width });
      expect(await faults(page)).toEqual([]);
      // As in a wider system font.
      await page.addStyleTag({ content: "#repositories { letter-spacing: 0.055em }" });
      expect(await faults(page), "wider").toEqual([]);
    });
