/** The Harness Map as its readers meet it: the prompt, the world map with its trees, the documents and the scenarios. */
import { expect, test } from "@playwright/test";

const world = (page) => page.locator("#world");
const city = (page, name) => world(page).getByRole("button", { name, exact: true });
const entry = (page, legend, name) =>
  world(page)
    .locator(`[data-legend=${legend}] .wm-row`)
    .filter({ has: page.locator(".wm-name > span", { hasText: new RegExp(`^${name}$`) }) })
    .first();
const lit = (page, what) => world(page).locator(`${what}[data-lit]`);
const drawer = (page) => page.getByRole("complementary", { name: "Details" });
const title = (page) => drawer(page).getByRole("heading", { level: 2 });
const scaleOf = (page) =>
  page.locator(".wm-sheet").evaluate((sheet) => new DOMMatrix(getComputedStyle(sheet).transform).a);

async function open(page, path = "/map/", { locale = "en", width = 1440, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(page.locator(".map[data-ready]")).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
}

/** Text of the page that is cut off or lies over other text. */
const untidy = (page) =>
  page.evaluate(() => {
    const root = document.querySelector(".map");
    const faults = [];
    const lines = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const node = walk.currentNode;
      const parent = node.parentElement;
      const other = ".sr-only, svg, aside, [aria-hidden=true]";
      if (!node.data.trim() || parent.closest(other)) continue;
      if (!parent.checkVisibility({ visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) lines.push({ node, rect });
      for (let at = parent; at !== root; at = at.parentElement)
        // The window of the map is smaller than its sheet by design.
        if (
          !at.matches(".wm-stage") &&
          getComputedStyle(at).overflowX !== "visible" &&
          at.scrollWidth > at.clientWidth + 1
        )
          faults.push(`cut: ${node.data}`);
    }
    lines.sort((a, b) => a.rect.top - b.rect.top);
    for (const [i, a] of lines.entries())
      for (const b of lines.slice(i + 1)) {
        if (b.rect.top > a.rect.bottom) break;
        if (a.node === b.node) continue;
        const w = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
        const h = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
        if (w > 1 && h > 5) faults.push(`over: ${a.node.data} / ${b.node.data}`);
      }
    if (document.documentElement.scrollWidth > innerWidth) faults.push("the page scrolls sideways");
    return faults;
  });

for (const width of [1920, 1440, 1024, 390])
  for (const locale of ["zh", "en"])
    test(`text is whole, clear of other text and large enough, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, "/map/", { locale, width });
      expect(await untidy(page)).toEqual([]);
      const scale = await scaleOf(page);
      const smallest = await world(page).evaluate((part) =>
        Math.min(
          ...[...part.querySelectorAll(".wm *")]
            .filter((at) => [...at.childNodes].some((node) => node.nodeType === Node.TEXT_NODE))
            .map((at) => parseFloat(getComputedStyle(at).fontSize)),
        ),
      );
      // A scaled 12 px can miss by a hair.
      expect(smallest * scale).toBeGreaterThan(11);
    });

test("the parts stand in their order, each under its title", async ({ page }) => {
  for (const [locale, titles] of [
    ["en", ["World map", "Document check", "Scenarios"]],
    ["zh", ["世界地图", "文档检查", "场景"]],
  ]) {
    await open(page, "/map/", { locale });
    await expect(page.locator(".map-part > h2")).toHaveText(titles);
  }
});

test("the map and its four trees are on one screen", async ({ page }) => {
  await open(page);
  await expect(world(page).locator(".wm-city")).toHaveCount(19);
  const box = await world(page).locator(".wm-window").boundingBox();
  expect(box.height).toBeLessThanOrEqual(900 - 80);
  await expect(world(page).locator(".wm-legend h3")).toHaveText([
    /^Repositories/,
    /^Files/,
    /^CLI/,
    /^Skills/,
  ]);
});

test("pointing at a component lights its entries and its share; leaving puts it out", async ({
  page,
}) => {
  await open(page);
  const total = await world(page).locator("[data-legend=cli] h3").textContent();
  await city(page, "Session").hover();
  await expect(lit(page, ".wm-city")).toHaveText(["Session"]);
  await expect(entry(page, "cli", "session")).toHaveAttribute("data-lit", "");
  await expect(world(page).locator("[data-legend=cli] h3")).not.toHaveText(total);
  await expect(world(page).locator(".wm-note h3")).toContainText("Session");
  await expect(world(page).locator(".wm-lines path").first()).toBeAttached();
  await page.locator("h1").hover();
  await expect(lit(page, ".wm-city")).toHaveCount(0);
  await expect(world(page).locator("[data-legend=cli] h3")).toHaveText(total);
  await expect(page).toHaveURL(/\/map\/$/);
});

test("pointing at an entry lights the components it is for", async ({ page }) => {
  await open(page);
  await entry(page, "cli", "session").hover();
  await expect(lit(page, ".wm-city").filter({ hasText: "Session" })).toHaveCount(1);
});

test("a click holds a component, and the address brings it back", async ({ page }) => {
  await open(page);
  await city(page, "Chat").click();
  await expect(page).toHaveURL(/\/map\/\?mark=chat$/);
  await page.locator("h1").hover();
  await expect(lit(page, ".wm-city")).toHaveText(["Chat"]);
  await page.reload();
  await expect(lit(page, ".wm-city")).toHaveText(["Chat"]);
  for (const release of [
    () => city(page, "Chat").click(),
    () => page.keyboard.press("Escape"),
    () => page.locator("h1").click(),
  ]) {
    await open(page, "/map/?mark=chat");
    await expect(city(page, "Chat")).toHaveAttribute("aria-pressed", "true");
    await release();
    await expect(page).toHaveURL(/\/map\/$/);
  }
});

test("an opened entry shows which of its own entries are meant", async ({ page }) => {
  await open(page, "/map/?mark=file-browser");
  await expect(entry(page, "files", "packages/")).toHaveAttribute("data-lit", "");
  await world(page).getByRole("button", { name: "Inside packages/" }).click();
  await expect(entry(page, "files", "web/")).toHaveAttribute("data-lit", "");
  await expect(entry(page, "files", "cli/")).not.toHaveAttribute("data-lit", "");
});

test("works from the keyboard, up to the details and back", async ({ page }) => {
  await open(page);
  await city(page, "Session").focus();
  await expect(lit(page, ".wm-city")).toHaveText(["Session"]);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/mark=session$/);
  await expect(city(page, "Session")).toHaveAttribute("aria-pressed", "true");
  await world(page).getByRole("link", { name: "Learn more" }).focus();
  await page.keyboard.press("Enter");
  await expect(drawer(page)).toBeFocused();
  await expect(title(page)).toContainText("Session");
  // The first step back leaves the component lit, the second lets go of it.
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
  await expect(page).toHaveURL(/mark=session$/);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/map\/$/);
});

test("the map enlarges around the pointer, moves, and never gets lost", async ({ page }) => {
  await open(page);
  const whole = await scaleOf(page);
  const smaller = world(page).getByRole("button", { name: "Zoom out" });
  await expect(smaller).toBeDisabled();
  await world(page).getByRole("button", { name: "Zoom in" }).click();
  expect(await scaleOf(page)).toBeGreaterThan(whole * 1.2);

  const stage = await world(page).locator(".wm-stage").boundingBox();
  const at = () => world(page).locator(".wm-hub").boundingBox();
  const before = await at();
  await page.mouse.move(stage.x + stage.width / 2, stage.y + 60);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width / 2 + 90, stage.y + 90, { steps: 4 });
  await page.mouse.up();
  expect((await at()).x - before.x).toBeGreaterThan(60);
  // The end of a drag chooses nothing.
  await expect(page).toHaveURL(/\/map\/$/);
  await smaller.click();
  expect(await scaleOf(page)).toBeCloseTo(whole, 3);
});

test("the wheel scrolls the page, and with Ctrl it enlarges the map", async ({ page }) => {
  await open(page);
  await city(page, "Browser").hover();
  const whole = await scaleOf(page);
  const top = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top);
  expect(await scaleOf(page)).toBeCloseTo(whole, 3);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -200);
  await page.keyboard.up("Control");
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(whole);
});

test("the checklist has every component, and every document it names is there", async ({
  page,
}) => {
  await open(page);
  const list = page.locator("#checklist");
  await expect(list.locator("tbody tr")).toHaveCount(19);
  await expect(list.locator("tbody td")).toHaveCount(19 * 3);
  const gaps = await list.locator(".ck-none").count();
  const pages = await list.locator("td a").evaluateAll((links) => links.map((link) => link.href));
  expect(pages.length + gaps).toBe(19 * 3);
  const own = pages.filter((href) => href.includes("/docs/"));
  expect(own.length).toBeGreaterThan(0);
});

test("a scenario says its way and shows it on the map", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page);
  const rows = page.locator("[data-scenario]");
  await expect(rows).toHaveCount(5);
  for (const row of await rows.all())
    expect(await row.locator("td b, [data-unmeasured]").count()).toBeGreaterThan(0);
  const row = rows.first();
  await row.getByRole("button", { name: /^Copy to test/ }).click();
  await expect(row.locator(".site-copy-done")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("PenguinHarness");
  await row.getByRole("link").click();
  await expect(page).toHaveURL(/mark=scenarios%2F/);
  await expect(lit(page, ".wm-flight").first()).toBeAttached();
  await expect(world(page).locator(".wm-window")).toBeInViewport();
});

test("details open on their address; one that has gone, on the nearest", async ({ page }) => {
  await open(page, "/map/libraries/session/");
  await expect(title(page)).toHaveText("session");
  await page.goto("/map/capabilities/chat/no-such-place/");
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
  await expect(drawer(page).getByRole("heading", { name: "What you can do" })).toBeVisible();
  await drawer(page).getByRole("button", { name: "Close" }).click();
  await expect(drawer(page)).toHaveCount(0);
  await expect(city(page, "Chat")).toHaveAttribute("aria-pressed", "true");
});

test("a drawer that goes on below says so, until its end is in sight", async ({ page }) => {
  await open(page, "/map/capabilities/session/", { height: 700 });
  const below = drawer(page).locator(".map-below");
  await expect(below).toBeVisible();
  await drawer(page).evaluate((at) => at.scrollTo(0, at.scrollHeight));
  await expect(below).toBeHidden();
});

test("hands an Agent the whole map as text", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  for (const [locale, name] of [
    ["en", "Chat"],
    ["zh", "多模态"],
  ]) {
    await open(page, "/map/", { locale });
    await page.locator(".map-top .map-copy").click();
    await expect(page.locator(".map-top .site-copy-done")).toBeVisible();
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    // What is copied is what is shown.
    expect(await page.locator(".map-prompt pre").innerText()).toBe(prompt);
    const [address] = /http\S+\.md/.exec(prompt);
    const answer = await page.request.get(address);
    expect(answer.ok(), address).toBe(true);
    expect(await answer.text()).toContain(`**${name}**`);
  }
});

test("copies where the browser has no Clipboard API", async ({ page }) => {
  // A page served over plain http from another computer has none.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
    document.addEventListener("copy", () => {
      window.copiedText = document.activeElement?.value;
    });
  });
  await open(page);
  await page.locator(".map-top .map-copy").click();
  await expect(page.locator(".map-top .map-copy")).toContainText("Copied");
  expect(await page.evaluate(() => window.copiedText)).toContain("/harness-map.md");
});

test("the text of a place stays when it cannot be formatted", async ({ page }) => {
  await page.route(/map-markdown/, (route) => route.abort());
  // Built, the site first loads the page afresh once, in case it was a new release.
  await page.goto("/map/capabilities/chat/");
  await expect(page.locator(".map-about p").first()).not.toBeEmpty();
});
