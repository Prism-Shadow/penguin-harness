/** The Harness Map as its readers meet it: the head, the features, the drawer and the folded parts. */
import { expect, test } from "@playwright/test";

const features = (page) => page.locator("#features");
const feature = (page, name) => features(page).getByRole("button", { name, exact: true });
const drawer = (page) => page.getByRole("complementary", { name: "Details" });
const title = (page) => drawer(page).getByRole("heading", { level: 2 });
const searchField = (page) => page.getByRole("combobox", { name: "Find a place on the map" });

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
      // The heads of the table stay in sight and cover the rows that pass below them.
      const other = ".sr-only, svg, aside, [aria-hidden=true], .sf thead";
      if (!node.data.trim() || parent.closest(other)) continue;
      if (!parent.checkVisibility({ visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) lines.push({ node, rect });
      for (let at = parent; at !== root; at = at.parentElement)
        if (getComputedStyle(at).overflowX !== "visible" && at.scrollWidth > at.clientWidth + 1)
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
    test(`no text is cut or covered, and nothing scrolls sideways, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, "/map/", { locale, width });
      expect(await untidy(page)).toEqual([]);
    });

test("the page stands on the same edge as the navigation bar", async ({ page }) => {
  for (const width of [1920, 1440, 1024, 390]) {
    await open(page, "/map/", { width });
    const logo = await page.getByRole("banner").getByRole("link").first().boundingBox();
    const diagram = await page.locator(".ft").boundingBox();
    expect(Math.abs(diagram.x - logo.x), `at ${width}`).toBeLessThanOrEqual(1);
  }
});

test("the parts stand in their order, each under its title", async ({ page }) => {
  for (const [locale, titles] of [
    ["en", ["World map", "In numbers", "Scenarios", "What we learned"]],
    ["zh", ["世界地图", "统计", "场景", "经验"]],
  ]) {
    await open(page, "/map/", { locale });
    await expect(page.locator(".map-part > h2")).toHaveText(titles);
  }
});

test("the world map shows one picture at a time, and the address says which", async ({ page }) => {
  await open(page);
  const map = page.locator("#world");
  for (const [name, picture] of [
    ["Code", "architecture"],
    ["Repositories", "repositories"],
    ["Product", "features"],
  ]) {
    await map.getByRole("tab", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/map/\\?view=${picture}$`));
    await expect(map.locator(`#${picture}`)).toBeVisible();
    await expect(map.getByRole("tabpanel")).toHaveCount(1);
  }
  await page.goBack();
  await expect(map.locator("#repositories")).toBeVisible();
  await page.reload();
  await expect(map.locator("#repositories")).toBeVisible();
});

test("the product stands on one screen, and nothing is wider than its box", async ({ page }) => {
  for (const locale of ["zh", "en"]) {
    await open(page, "/map/", { locale });
    await expect(features(page).locator(".ft-tile")).toHaveCount(19);
    // From the title of the map on, the picture is on one screen.
    const world = await page.locator("#world").boundingBox();
    expect(world.height, locale).toBeLessThanOrEqual(900 - 80);
    expect(world.y, `${locale}: the map begins on the first screen`).toBeLessThan(450);
    for (const width of [1440, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      const wide = await features(page).evaluate((part) =>
        [...part.querySelectorAll(".ft-tile strong, .ft-loop b, .dg-arrow > span")].flatMap(
          (text) =>
            text.scrollWidth > Math.max(text.clientWidth, text.offsetWidth) ? [text.innerText] : [],
        ),
      );
      expect(wide, `wider than their box at ${width} ${locale}`).toEqual([]);
    }
  }
});

test("the pieces of the loop open their places like the features do", async ({ page }) => {
  await open(page);
  await features(page)
    .getByRole("button", { name: /^Trace/ })
    .click();
  await expect(page).toHaveURL(/\/map\/engine\/designs\/trace\/$/);
  await features(page).getByRole("button", { name: "Agent engine" }).click();
  await expect(page).toHaveURL(/\/map\/engine\/core\/$/);
  await expect(title(page)).toHaveText("core");
});

test("a feature opens its details in plain words, and leads a developer to its row below", async ({
  page,
}) => {
  await open(page);
  await feature(page, "Chat").click();
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
  await expect(title(page)).toContainText("Chat");
  await expect(feature(page, "Chat")).toHaveAttribute("aria-pressed", "true");
  await expect(drawer(page).getByRole("heading", { name: "What you can do" })).toBeVisible();
  await expect(drawer(page).getByRole("link", { name: "Chat guide" })).toBeVisible();
  await drawer(page)
    .getByRole("link", { name: /^For developers/ })
    .click();
  await expect(page).toHaveURL(/\/map\/\?tree=features&mark=chat$/);
  await expect(drawer(page)).toHaveCount(0);
  await expect(
    page.locator("#components").getByRole("button", { name: "Chat", exact: true }),
  ).toBeInViewport();

  await page.goBack();
  await expect(title(page)).toContainText("Chat");
  await page.goBack();
  await expect(page).toHaveURL(/\/map\/$/);
  await expect(drawer(page)).toHaveCount(0);
});

test("a part of a feature leads back to it, and its feature stays marked", async ({ page }) => {
  await open(page, "/map/capabilities/chat/approvals/");
  await expect(feature(page, "Chat")).toHaveAttribute("aria-pressed", "true");
  await drawer(page).getByRole("link", { name: "Chat", exact: true }).first().click();
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
});

test("the choice again, Escape, the cross or the empty page closes the drawer", async ({
  page,
}) => {
  await open(page);
  const chat = feature(page, "Chat");
  for (const close of [
    () => chat.click(),
    () => page.keyboard.press("Escape"),
    () => drawer(page).getByRole("button", { name: "Close" }).click(),
    () => page.getByRole("heading", { level: 1 }).click(),
  ]) {
    await chat.click();
    await expect(drawer(page)).toBeVisible();
    await close();
    await expect(drawer(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/map\/$/);
  }
});

test("works from the keyboard: the drawer takes it, and gives it back", async ({ page }) => {
  await open(page);
  await feature(page, "Session").focus();
  await page.keyboard.press("Enter");
  await expect(drawer(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(drawer(page).getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(feature(page, "Session")).toBeFocused();
});

test("a screen reader finds the groups, and hears a feature's name and what it does", async ({
  page,
}) => {
  await open(page);
  for (const [group, count] of [
    ["Talk", 2],
    ["Manage", 5],
    ["Core", 5],
    ["Side panel", 5],
  ])
    await expect(
      features(page).getByRole("region", { name: group }).getByRole("listitem"),
    ).toHaveCount(count);
  await expect(feature(page, "Terminal")).toHaveAccessibleDescription(/\w+ \w+/);
});

test("an address opens on its place; one that has gone, on the nearest", async ({ page }) => {
  await open(page, "/map/libraries/session/");
  await expect(title(page)).toHaveText("session");
  await page.goto("/map/capabilities/chat/no-such-place/");
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
});

test("a link to a feature brings its tile into sight", async ({ page }) => {
  await open(page, "/map/capabilities/resources/", { height: 600 });
  await expect(feature(page, "Resources")).toBeInViewport({ ratio: 1 });
});

test("finds a place by name, and marks what holds it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await expect(searchField(page)).toBeFocused();
  await page.keyboard.type("compaction");
  await expect(page.getByRole("option").first()).toContainText(/compaction/i);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/map\/capabilities\/session\/compaction\/$/);
  await expect(title(page)).toHaveText(/compaction/i);
  await expect(feature(page, "Session")).toHaveAttribute("aria-pressed", "true");
});

test("the search button opens the same search", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /^Find a feature/ }).click();
  await expect(searchField(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Find a feature/ })).toBeFocused();
});

test("a feature says what to know before relying on it, and how to begin", async ({ page }) => {
  await open(page, "/map/capabilities/chat/");
  await expect(drawer(page).locator(".map-caution")).toBeVisible();
  const begin = drawer(page).getByRole("heading", { name: "How to begin" }).locator("..");
  expect(await begin.getByRole("listitem").count()).toBeGreaterThan(2);
  await expect(begin.getByRole("link").first()).toBeVisible();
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

test("arrows say how each group meets the loop, at any width", async ({ page }) => {
  for (const width of [1440, 390]) {
    await open(page, "/map/", { width });
    const loop = await features(page).locator(".ft-loop").boundingBox();
    for (const words of ["Task", "Answer", "Shared with you", "Starts it"]) {
      const arrow = features(page).getByText(words, { exact: true }).filter({ visible: true });
      await expect(arrow, `${words} at ${width}`).toHaveCount(1);
      const box = await arrow.boundingBox();
      const inside =
        box.x > loop.x &&
        box.x + box.width < loop.x + loop.width &&
        box.y > loop.y &&
        box.y + box.height < loop.y + loop.height;
      expect(inside, `${words} at ${width} stands outside the loop`).toBe(false);
    }
  }
});

test("a scenario says how many of its steps work, and a step opens its component", async ({
  page,
}) => {
  for (const width of [1440, 1024, 390]) {
    await open(page, "/map/", { width });
    const cards = page.locator("#scenarios [data-scenario]");
    await expect(cards).toHaveCount(5);
    for (const card of await cards.all()) {
      const steps = await card.locator("ol > li").count();
      const missing = await card.locator("ol > li[data-missing]").count();
      const works = steps - missing;
      await expect(card.locator(".sc-state")).toContainText(
        missing === 0 ? "Works from end to end" : `${works} of ${steps} steps work`,
      );
    }
  }
  const step = page.locator("#scenarios").getByRole("button", { name: /^World Connect/ });
  await step.click();
  await expect(page).toHaveURL(/\/map\/capabilities\/world\/$/);
  await expect(title(page)).toContainText("World");
  await expect(step).toBeInViewport();
});

test("what we learned names the Skill of each column; a practice opens its details", async ({
  page,
}) => {
  await open(page);
  const lessons = page.locator("#lessons");
  await expect(lessons.locator(".gl-skill")).toHaveText([
    "/design-principles",
    "/project-goals",
    "/empirical-research",
  ]);
  for (const column of await lessons.locator("section").all())
    expect(await column.getByRole("listitem").count()).toBeGreaterThan(3);
  const practice = lessons.locator(".gl-goal").first().getByRole("button").first();
  const claim = await practice.innerText();
  await practice.click();
  await expect(page).toHaveURL(/\/map\/engine\/designs\/evolve\/$/);
  await expect(title(page)).toContainText(claim);
});

test("each table of what to know is tidy; a default opens its reasons", async ({ page }) => {
  await open(page);
  const part = page.locator("#lists");
  for (const name of ["Versions", "Defaults"]) {
    await part.getByRole("tab", { name }).click();
    await expect(part.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
    expect(await untidy(page)).toEqual([]);
  }
  await part.getByRole("tabpanel").getByRole("listitem").getByRole("button").first().click();
  await expect(page).toHaveURL(/\/map\/rules\/defaults\//);
  await expect(drawer(page).getByRole("heading", { level: 2 })).toBeVisible();
});

test("the text of a place stays when it cannot be formatted", async ({ page }) => {
  await page.route(/map-markdown/, (route) => route.abort());
  // Built, the site first loads the page afresh once, in case it was a new release.
  await page.goto("/map/capabilities/chat/");
  await expect(page.locator(".map-about p").first()).not.toBeEmpty();
});
