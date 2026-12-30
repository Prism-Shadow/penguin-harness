/** The Harness Map as its readers meet it: the prompt, the canvas, the documents and the scenarios. */
import { expect, test } from "@playwright/test";

const part = (page) => page.locator("#board");
const card = (page, name) => part(page).getByRole("button", { name, exact: true });
const entry = (page, tree, name) =>
  part(page)
    .locator(`[data-tree=${tree}] .bd-row`)
    .filter({ has: page.locator(".bd-entry > span", { hasText: new RegExp(`^${name}$`) }) })
    .first();
const litCards = (page) => part(page).locator(".cv-card[data-lit] strong");
const note = (page) => part(page).locator(".bd-note");
const scaleOf = (page) =>
  part(page)
    .locator(".cv-sheet")
    .evaluate((sheet) => new DOMMatrix(getComputedStyle(sheet).transform).a);

async function open(page, path = "/map/", { locale = "en", width = 1440, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(page.locator("#scenarios")).toBeAttached();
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
      const other = ".sr-only, svg, [aria-hidden=true]";
      if (!node.data.trim() || parent.closest(other)) continue;
      if (!parent.checkVisibility({ visibilityProperty: true })) continue;
      // Read out only.
      if (getComputedStyle(parent).clipPath !== "none") continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) lines.push({ node, rect });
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

for (const width of [1920, 1440, 1024, 912, 800, 390])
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

test("the modules, the four trees and the repositories stand on one canvas", async ({ page }) => {
  await open(page);
  const canvas = part(page).locator(".cv-sheet");
  await expect(canvas.locator("[data-card]")).toHaveCount(20);
  await expect(canvas.locator(".bd-tree > h3")).toHaveText([
    /^Project code.*lines/,
    /^Data files.*MB/,
    /^CLI.*characters/,
    /^Skills.*characters/,
  ]);
  await expect(canvas.locator("[data-repository]")).toHaveCount(7);
  // Every row can be seen: only the page scrolls.
  for (const tree of await canvas.locator(".bd-tree").all())
    expect(await tree.evaluate((at) => at.scrollHeight - at.clientHeight)).toBeLessThanOrEqual(0);
  const [wide, text] = await Promise.all(
    [part(page), page.locator("#checklist")].map((at) => at.boundingBox()),
  );
  expect(wide.width).toBeGreaterThan(text.width);
});

test("a tree that unfolds moves nothing above it", async ({ page }) => {
  await open(page);
  const place = () =>
    entry(page, "files", "library/").evaluate((at) => at.getBoundingClientRect().top + scrollY);
  const [before, height] = [await place(), (await part(page).boundingBox()).height];
  await part(page).getByRole("button", { name: "Inside library/" }).click();
  await expect(entry(page, "files", "session/")).toBeVisible();
  expect(await place()).toBe(before);
  expect((await part(page).boundingBox()).height).toBeGreaterThan(height);
});

test("no line of the canvas crosses a card", async ({ page }) => {
  await open(page);
  for (const name of ["Model", "App Center", "World", "Chat", "A2UI", "Multimodal", "Machines"]) {
    await card(page, name).hover();
    await expect(litCards(page)).toHaveText([name]);
    const crossed = await part(page).evaluate((root) => {
      const cards = [...root.querySelectorAll(".cv-card[data-card]")].map((at) => ({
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
  await expect(note(page)).toContainText("Session");
  await expect(part(page).locator(".bd-tree-lines path")).toBeAttached();
  await page.locator("h1").hover();
  await expect(litCards(page)).toHaveCount(0);
  await expect(number).toHaveText(total);
  await expect(note(page)).toContainText("Principles");
  await expect(page).toHaveURL(/\/map\/$/);
});

test("a click holds the light until it is let go", async ({ page }) => {
  await open(page);
  for (const letGo of [
    () => card(page, "Chat").click(),
    () => part(page).locator(".bd-says").first().click(),
    () => page.keyboard.press("Escape"),
  ]) {
    await card(page, "Chat").click();
    await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
    await expect(card(page, "Chat")).toHaveAttribute("aria-pressed", "true");
    // Held, it does not follow the pointer.
    await card(page, "Session").hover();
    await expect(litCards(page)).toHaveText(["Chat"]);
    await letGo();
    await expect(page).toHaveURL(/\/map\/$/);
    await expect(card(page, "Chat")).toHaveAttribute("aria-pressed", "false");
  }
  await card(page, "Chat").click();
  await card(page, "Session").click();
  await expect(litCards(page)).toHaveText(["Session"]);
});

test("an entry names and lights the modules it is for, and can be held too", async ({ page }) => {
  await open(page);
  const session = entry(page, "cli", "session");
  await session.locator(".bd-entry").hover();
  await expect(litCards(page).filter({ hasText: "Session" })).toHaveCount(1);
  await expect(part(page).getByText(/^session\s*Used by .*Session/)).toBeVisible();
  await session.locator(".bd-entry").click();
  await page.locator("h1").hover();
  await expect(session).toHaveAttribute("data-lit", "");
  await page.reload();
  await expect(session).toHaveAttribute("data-lit", "");
  await expect(session).toBeInViewport();
});

test("an address below a module or an entry lights the nearest that can be", async ({ page }) => {
  await open(page, "/map/capabilities/chat/no-such-place/");
  await expect(litCards(page)).toHaveText(["Chat"]);
  await expect(card(page, "Chat")).toBeInViewport();
  await open(page, "/map/libraries/session/no-such-place/");
  await expect(entry(page, "files", "session/")).toHaveAttribute("data-lit", "");
  await open(page, "/map/nowhere/");
  await expect(litCards(page)).toHaveCount(0);
  await expect(page.locator("h1")).toBeInViewport();
});

test("an opened entry shows which of its own entries are meant", async ({ page }) => {
  await open(page, "/map/capabilities/session/");
  await expect(entry(page, "files", "library/")).toHaveAttribute("data-lit", "");
  await part(page).getByRole("button", { name: "Inside library/" }).click();
  await expect(entry(page, "files", "session/")).toHaveAttribute("data-lit", "");
  await expect(entry(page, "files", "db/")).not.toHaveAttribute("data-lit", "");
});

test("works from the keyboard", async ({ page }) => {
  await open(page);
  await card(page, "Session").focus();
  await expect(litCards(page)).toHaveText(["Session"]);
  await page.keyboard.press("Enter");
  await expect(card(page, "Session")).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, "Session")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card(page, "Session")).toHaveAttribute("aria-pressed", "false");
});

test("the canvas enlarges, moves, and shows all again", async ({ page }) => {
  await open(page);
  const all = part(page).getByRole("button", { name: "Show all" });
  await expect(all).toBeDisabled();
  await part(page).getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => scaleOf(page)).toBeCloseTo(1.3, 3);
  await card(page, "Agent engine").evaluate((at) =>
    at.scrollIntoView({ block: "center", behavior: "instant" }),
  );

  const at = () => card(page, "Agent engine").boundingBox();
  const before = await at();
  const [x, y] = [before.x + before.width / 2, before.y + before.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 30, { steps: 4 });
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

test("every repository says what belongs in it", async ({ page }) => {
  await open(page);
  const cards = part(page).locator("[data-repository]");
  for (const one of await cards.all()) {
    await expect(one).toHaveAttribute("href", /^https:\/\/github\.com\/Prism-Shadow\//);
    await expect(one.locator(".rp-holds > span").first()).not.toBeEmpty();
  }
  // On a phone the relation is in words on the card.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(part(page).locator(".rp-relation:visible")).toHaveCount(6);
});

for (const width of [1440, 1024])
  for (const locale of ["zh", "en"])
    test(`lines at rest are straight and end in the middle of cards, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, "/map/", { locale, width });
      const slack = await part(page).evaluate((root) => {
        const middles = (selector) =>
          [...root.querySelectorAll(selector)].map((at) => {
            const { left, right, top, bottom } = at.getBoundingClientRect();
            return { x: (left + right) / 2, y: (top + bottom) / 2 };
          });
        const boxes = middles("[data-repository], .bd-tree, .bd-core, [data-layer]");
        const words = middles(".cv-word");
        return [...root.querySelectorAll(".cv-lines > path")].map((path) => {
          const at = (part) =>
            path
              .getPointAtLength(part * path.getTotalLength())
              .matrixTransform(path.getScreenCTM());
          const [from, half, to] = [at(0), at(0.5), at(1)];
          const across = Math.abs(from.x - to.x) < Math.abs(from.y - to.y) ? "x" : "y";
          const off = (all) => Math.min(...all.map((one) => Math.abs(one[across] - from[across])));
          return Math.max(
            Math.abs(from[across] - to[across]),
            Math.abs(from[across] - half[across]),
            off(boxes),
            off(words),
          );
        });
      });
      expect(slack).toHaveLength(13);
      expect(Math.max(...slack)).toBeLessThan(0.6);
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

test("the chosen scenario shows its steps, copies them, and is in the address", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page);
  const detail = page.locator("#scenarios article");
  await expect(detail.getByRole("heading").first()).toHaveText("An Agent that improves itself");
  await detail.getByRole("button", { name: /^Copy for/ }).click();
  await expect(detail.locator(".site-copy-done")).toBeVisible();
  const steps = await detail.locator("[data-step]").count();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`\n${steps}. `);

  await page.locator("[data-scenario=robots]").click();
  await expect(detail.getByRole("heading").first()).toHaveText("Multimodal robot");
  await expect(page).toHaveURL(/\?scenario=robots$/);
  await page.reload();
  await expect(detail.getByRole("heading").first()).toHaveText("Multimodal robot");
  await expect(detail.getByRole("heading").first()).toBeInViewport();
});

test("on a phone a scenario opens in its place in the list", async ({ page }) => {
  await open(page, "/map/", { width: 390 });
  const row = page.locator("[data-scenario=robots]");
  await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await expect(row).toBeInViewport();
  const [button, steps] = await Promise.all(
    [row, page.locator("#scenarios .sc-steps")].map((at) => at.boundingBox()),
  );
  expect(steps.y).toBeGreaterThan(button.y);
});

test("a scenario's number opens all that was measured, one number at a time", async ({ page }) => {
  await open(page);
  const cost = page.locator(".sc-metric[data-metric=cost]").first();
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
