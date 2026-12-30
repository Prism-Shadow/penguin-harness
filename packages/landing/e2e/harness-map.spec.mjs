/** The Harness Map as its readers meet it: the prompt, the architecture with its trees, the repositories, the documents and the scenarios. */
import { expect, test } from "@playwright/test";

const part = (page) => page.locator("#architecture");
const card = (page, name) => part(page).getByRole("button", { name, exact: true });
const entry = (page, tree, name) =>
  part(page)
    .locator(`[data-tree=${tree}] .ar-row`)
    .filter({ has: page.locator(".ar-entry > span", { hasText: new RegExp(`^${name}$`) }) })
    .first();
const litCards = (page) => part(page).locator(".cv-card[data-lit] strong");
const drawer = (page) => page.getByRole("complementary", { name: "Details" });
const title = (page) => drawer(page).getByRole("heading", { level: 2 });
const scaleOf = (page) =>
  part(page)
    .locator(".cv-sheet")
    .evaluate((sheet) => new DOMMatrix(getComputedStyle(sheet).transform).a);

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
      // Read out only.
      if (getComputedStyle(parent).clipPath !== "none") continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const list = parent.closest(".ar-list")?.getBoundingClientRect();
      for (const rect of range.getClientRects())
        if (!list || (rect.top >= list.top && rect.bottom <= list.bottom))
          lines.push({ node, rect });
      for (let at = parent; at !== root; at = at.parentElement)
        // A canvas may be moved out of its frame.
        if (
          !at.matches(".cv, .cv-stage") &&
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

for (const width of [1920, 1440, 1024, 800, 390])
  for (const locale of ["zh", "en"])
    test(`text is whole, clear of other text and large enough, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, "/map/", { locale, width });
      expect(await untidy(page)).toEqual([]);
      const smallest = await page.evaluate(() =>
        Math.min(
          ...[...document.querySelectorAll(".map-part *")]
            .filter((at) => [...at.childNodes].some((node) => node.nodeType === Node.TEXT_NODE))
            .map((at) => parseFloat(getComputedStyle(at).fontSize)),
        ),
      );
      expect(smallest).toBeGreaterThanOrEqual(12);
    });

test("the parts stand in their order, each under its title", async ({ page }) => {
  for (const [locale, titles] of [
    ["en", ["Architecture", "Repositories", "Document check", "Scenarios"]],
    ["zh", ["架构", "仓库", "文档检查", "场景"]],
  ]) {
    await open(page, "/map/", { locale });
    await expect(page.locator(".map-part > h2")).toHaveText(titles);
  }
});

test("the engine and every module are on one screen, over the four trees", async ({ page }) => {
  await open(page);
  await expect(part(page).locator(".cv-card")).toHaveCount(20);
  const heading = await page.locator("#map-architecture").boundingBox();
  const canvas = await part(page).locator(".cv").boundingBox();
  expect(canvas.y + canvas.height - heading.y).toBeLessThanOrEqual(900 - 64);
  await expect(part(page).locator(".ar-tree > h3")).toHaveText([
    /^Project files/,
    /^Data files/,
    /^CLI/,
    /^Skills/,
  ]);
});

test("no line of the canvas crosses a card", async ({ page }) => {
  await open(page);
  for (const name of ["Model", "App Center", "World", "Chat", "A2UI", "Multimodal", "Machines"]) {
    await card(page, name).hover();
    await expect(litCards(page)).toHaveText([name]);
    const crossed = await part(page).evaluate((root) => {
      const cards = [...root.querySelectorAll(".cv-card")].map((at) => ({
        name: at.querySelector("strong").textContent,
        box: at.getBoundingClientRect(),
      }));
      return [...root.querySelectorAll(".cv-lines > path")].flatMap((path) => {
        const toScreen = path.getScreenCTM();
        const steps = Array.from({ length: 81 }, (_, at) => (at * path.getTotalLength()) / 80);
        const points = steps.map((at) => path.getPointAtLength(at).matrixTransform(toScreen));
        return cards
          .filter(({ box }) =>
            points.some(
              ({ x, y }) =>
                x > box.left + 2 && x < box.right - 2 && y > box.top + 2 && y < box.bottom - 2,
            ),
          )
          .map((hit) => hit.name);
      });
    });
    expect(crossed, name).toEqual([]);
  }
});

test("pointing at a module lights its entries and its share; leaving puts it out", async ({
  page,
}) => {
  await open(page);
  const number = part(page).locator("[data-tree=cli] > h3");
  const total = await number.textContent();
  await card(page, "Session").hover();
  await expect(litCards(page)).toHaveText(["Session"]);
  await expect(entry(page, "cli", "session")).toHaveAttribute("data-lit", "");
  await expect(number).not.toHaveText(total);
  await expect(part(page).locator(".ar-note h3")).toContainText("Session");
  await expect(part(page).locator(".ar-lines path")).toBeAttached();
  await page.locator("h1").hover();
  await expect(litCards(page)).toHaveCount(0);
  await expect(number).toHaveText(total);
  await expect(page).toHaveURL(/\/map\/$/);
});

test("an entry lights the modules it is for, and a click holds it", async ({ page }) => {
  await open(page);
  const session = entry(page, "cli", "session");
  await session.hover();
  await expect(litCards(page).filter({ hasText: "Session" })).toHaveCount(1);
  await session.locator(".ar-entry").click();
  await expect(page).toHaveURL(/\/map\/\?mark=/);
  await page.locator("h1").hover();
  await expect(session).toHaveAttribute("data-lit", "");
  await page.reload();
  await expect(session).toHaveAttribute("data-lit", "");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/map\/$/);
});

test("an opened entry shows which of its own entries are meant", async ({ page }) => {
  await open(page, "/map/capabilities/file-browser/");
  await expect(entry(page, "files", "packages/")).toHaveAttribute("data-lit", "");
  await part(page).getByRole("button", { name: "Inside packages/" }).click();
  await expect(entry(page, "files", "web/")).toHaveAttribute("data-lit", "");
  await expect(entry(page, "files", "cli/")).not.toHaveAttribute("data-lit", "");
});

test("a click opens a module's details beside it, and the canvas keeps it in view", async ({
  page,
}) => {
  await open(page);
  await card(page, "Session").click();
  await expect(page).toHaveURL(/\/map\/capabilities\/session\/$/);
  await expect(title(page)).toContainText("Session");
  await expect(card(page, "Session")).toHaveAttribute("aria-pressed", "true");
  const panel = await drawer(page).boundingBox();
  await expect
    .poll(async () => {
      const box = await card(page, "Session").boundingBox();
      return box.x + box.width;
    })
    .toBeLessThan(panel.x);
  // The next module is one click away.
  await card(page, "Workspace").click();
  await expect(title(page)).toContainText("Workspace");
  for (const close of [
    () => card(page, "Chat").click(),
    () => page.keyboard.press("Escape"),
    () => drawer(page).getByRole("button", { name: "Close" }).click(),
  ]) {
    await open(page, "/map/capabilities/chat/");
    await expect(litCards(page)).toHaveText(["Chat"]);
    await close();
    await expect(page).toHaveURL(/\/map\/$/);
    await expect(drawer(page)).toHaveCount(0);
  }
});

test("works from the keyboard, up to the details and back", async ({ page }) => {
  await open(page);
  await card(page, "Session").focus();
  await expect(litCards(page)).toHaveText(["Session"]);
  await page.keyboard.press("Enter");
  await expect(drawer(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
  await expect(card(page, "Session")).toBeFocused();
});

test("the canvas enlarges, moves, and shows all again", async ({ page }) => {
  await open(page);
  const all = part(page).getByRole("button", { name: "Show all" });
  await expect(all).toBeDisabled();
  await part(page).getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(1.2);

  const stage = await part(page).locator(".cv-stage").boundingBox();
  const at = () => card(page, "Agent engine").boundingBox();
  const before = await at();
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width / 2 + 90, stage.y + stage.height / 2 + 30, {
    steps: 4,
  });
  await page.mouse.up();
  expect((await at()).x - before.x).toBeGreaterThan(60);
  // The end of a drag chooses nothing.
  await expect(page).toHaveURL(/\/map\/$/);
  await all.click();
  await expect.poll(() => scaleOf(page)).toBeCloseTo(1, 3);
});

test("the wheel scrolls the page, and with Ctrl it enlarges the canvas", async ({ page }) => {
  await open(page);
  await card(page, "Browser").hover();
  const top = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top);
  expect(await scaleOf(page)).toBe(1);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -200);
  await page.keyboard.up("Control");
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(1);
});

test("every repository says what belongs in it, around the main one", async ({ page }) => {
  await open(page);
  const cards = page.locator("#repositories .cv-card");
  await expect(cards).toHaveCount(7);
  for (const one of await cards.all()) {
    await expect(one).toHaveAttribute("href", /^https:\/\/github\.com\/Prism-Shadow\//);
    await expect(one.locator(".rp-holds > span").first()).not.toBeEmpty();
  }
  await expect(page.locator("#repositories .cv-lines > path")).toHaveCount(6);
  // On a phone the relation is in words on the card.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#repositories .rp-relation:visible")).toHaveCount(6);
});

test("the checklist has every module, and its counts are those of the list", async ({ page }) => {
  await open(page);
  const list = page.locator("#checklist");
  await expect(list.locator("tbody tr:has(td)")).toHaveCount(19);
  const counts = await list.locator(".ck-counts b").allTextContents();
  expect(counts).toHaveLength(3);
  for (const [at, count] of counts.entries())
    expect(count).toBe(`${await list.locator(`td:nth-child(${at + 2}) a`).count()}/19`);
});

test("a scenario shows its steps and copies them for an Agent", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page);
  const scenarios = page.locator("[data-scenario]");
  const first = scenarios.first();
  await expect(first.locator(".sc-steps > li").first()).toBeVisible();
  await first.getByRole("button", { name: /^Copy for/ }).click();
  await expect(first.locator(".site-copy-done")).toBeVisible();
  const steps = await first.locator(".sc-steps > li").count();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`\n${steps}. `);
  // Opening the next one closes it.
  await scenarios.nth(1).locator("[aria-expanded]").click();
  await expect(scenarios.nth(1).locator(".sc-steps > li").first()).toBeVisible();
  await expect(first.locator(".sc-steps")).toHaveCount(0);
});

test("a scenario's number opens all that was measured, one number at a time", async ({ page }) => {
  await open(page);
  const cost = page.locator("button.sc-metric[data-metric=cost]").first();
  test.skip((await cost.count()) === 0, "nothing has been measured yet");
  await cost.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("tab", { name: "Cost" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("img", { name: "Cost" })).toBeVisible();
  await expect(dialog.locator("tbody tr").first()).toContainText("$");
  await dialog.getByRole("tab", { name: "Speed" }).click();
  await expect(dialog.getByRole("img", { name: "Speed" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(cost).toBeFocused();
});

test("details open on their address; one that has gone, on the nearest", async ({ page }) => {
  await open(page, "/map/libraries/session/");
  await expect(title(page)).toHaveText("session");
  await page.goto("/map/capabilities/chat/no-such-place/");
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
  await expect(drawer(page).getByRole("heading", { name: "What you can do" })).toBeVisible();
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
