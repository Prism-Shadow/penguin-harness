/** The Harness Map as its readers meet it: the prompt, the canvas, the scenarios and the documents. */
import { expect, test } from "@playwright/test";

// Playwright hides the scrollbars of a page that nobody sees.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const part = (page) => page.locator("#board");
const card = (page, name) =>
  part(page).locator(".cv-group:not(.sp), .bd-core").getByRole("button", { name, exact: true });
const plugins = (page) => part(page).getByRole("region", { name: /^Official plugins/ });
const plugin = (page, name) => plugins(page).getByRole("button", { name, exact: true });
const entry = (page, tree, name) =>
  part(page)
    .locator(`[data-tree=${tree}] .bd-row`)
    .filter({ has: page.locator(".bd-entry > span", { hasText: new RegExp(`^${name}$`) }) })
    .first();
const litCards = (page) => part(page).locator(".cv-card[data-lit] strong");
const frame = (page) => part(page).locator(".cv-frame");
const button = (page, name) => part(page).getByRole("button", { name });
const scaleOf = (page) =>
  part(page)
    .locator(".cv-sheet")
    .evaluate((sheet) => new DOMMatrix(getComputedStyle(sheet).transform).a);
/** To the canvas at its own size. */
async function enlarge(page) {
  await button(page, "Zoom to 100%").click();
  await expect.poll(() => scaleOf(page)).toBe(1);
}
/** Brings the canvas into the window; what is done on it then has no reason to scroll. */
const toCanvas = (page) =>
  part(page).evaluate((at) => at.scrollIntoView({ block: "start", behavior: "instant" }));
/** A click where it is, without the scrolling that Playwright does before one. */
async function press(page, target) {
  const { x, y, width, height } = await target.boundingBox();
  await page.mouse.click(x + width / 2, y + height / 2);
}
/** Whether all of the board lies in the frame, and nothing can be scrolled. */
const isWhole = (page) =>
  frame(page).evaluate((at) => {
    const [outer, inner] = [at, at.querySelector(".bd")].map((one) => one.getBoundingClientRect());
    return (
      inner.left >= outer.left &&
      inner.right <= outer.right &&
      inner.top >= outer.top - 0.5 &&
      inner.bottom <= outer.bottom + 0.5 &&
      at.scrollWidth <= at.clientWidth &&
      at.scrollHeight <= at.clientHeight
    );
  });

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
      // What the frame cuts off may lie where the page has something else.
      const inFrame = parent.closest(".cv-frame") !== null;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) lines.push({ node, rect, inFrame });
      for (let at = parent; at !== root; at = at.parentElement)
        // A canvas may be moved out of its frame.
        if (
          !at.matches(".cv, .cv-frame, .cv-space") &&
          getComputedStyle(at).overflowX !== "visible" &&
          at.scrollWidth > at.clientWidth + 1
        )
          faults.push(`cut: ${node.data}`);
    }
    lines.sort((a, b) => a.rect.top - b.rect.top);
    for (const [i, a] of lines.entries())
      for (const b of lines.slice(i + 1)) {
        if (b.rect.top > a.rect.bottom) break;
        if (a.node === b.node || a.inFrame !== b.inFrame) continue;
        const w = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
        const h = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
        if (w > 1 && h > 5) faults.push(`over: ${a.node.data} / ${b.node.data}`);
      }
    if (document.documentElement.scrollWidth > innerWidth) faults.push("the page scrolls sideways");
    return faults;
  });

for (const width of [1920, 1440, 1024, 930, 800, 390])
  for (const locale of ["zh", "en"])
    test(`text is whole, clear of other text and large enough, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, "/map/", { locale, width });
      if (width >= 930) await part(page).getByRole("button", { name: /100%/ }).click();
      await expect.poll(() => scaleOf(page)).toBe(1);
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
  // What every Agent comes with stands in the engine, the other layers around it.
  const engine = canvas.locator(".bd-core");
  await expect(engine.getByRole("heading", { name: "Agent abilities" })).toBeVisible();
  for (const name of ["MCP", "Skills", "Sandbox", "Memory", "Vault", "Agent API", "Trigger"])
    await expect(engine.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(engine.getByRole("button", { name: "Chat", exact: true })).toHaveCount(0);
  await expect(card(page, "Chat")).toBeVisible();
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
});

for (const [width, height] of [
  [1920, 1080],
  [1440, 900],
  [1024, 768],
])
  test(`starts with the whole board in one screen, ${width} by ${height}`, async ({ page }) => {
    await open(page, "/map/", { width, height });
    expect(await isWhole(page)).toBe(true);
    const box = await frame(page).boundingBox();
    expect(box.height).toBeLessThan(height);
    // As wide as the parts below it.
    const parts = await page.locator("#scenarios .sc").boundingBox();
    const canvas = await part(page).locator(".cv").boundingBox();
    expect([canvas.x, canvas.width]).toEqual([parts.x, parts.width]);
    // A smaller window, and still all of it.
    await page.setViewportSize({ width: 960, height: 600 });
    await expect.poll(() => isWhole(page)).toBe(true);
  });

test("a tree that unfolds moves nothing above it", async ({ page }) => {
  await open(page);
  await toCanvas(page);
  const place = () => entry(page, "files", "library/").boundingBox();
  const before = await place();
  await press(page, button(page, "Inside library/"));
  await expect(entry(page, "files", "session/")).toBeAttached();
  expect(await place()).toEqual(before);
  // What is now below the frame can be scrolled to.
  await expect(frame(page)).toHaveAttribute("data-moves", "");
  await button(page, "Show all").click();
  await expect.poll(() => isWhole(page)).toBe(true);
});

test("no line of the canvas crosses a card or a text", async ({ page }) => {
  await open(page);
  const names = await part(page).locator(".cv-card[data-card] strong").allTextContents();
  for (const name of names) {
    await card(page, name).hover();
    await expect(litCards(page)).toHaveText([name]);
    const crossed = await part(page).evaluate((root) => {
      const boxOf = (at) => {
        const text = document.createRange();
        text.selectNodeContents(at);
        return (at.matches(".cv-card") ? at : text).getBoundingClientRect();
      };
      const texts = ".bd-loop, .cv-group > h3, .bd-tree > h3, .sp :is(p, dt, dd > *)";
      const cards = [...root.querySelectorAll(`.cv-card[data-card]:not(.bd-engine), ${texts}`)].map(
        (at) => ({ name: at.textContent, box: boxOf(at) }),
      );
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

for (const locale of ["zh", "en"])
  test(`the names of the modules stay in their cards, on one line, ${locale}`, async ({ page }) => {
    await open(page, "/map/", { locale });
    const faults = await part(page).evaluate((root) => {
      const holds = (outer, inner) =>
        inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5;
      return [...root.querySelectorAll(".bd-cards .cv-card")].flatMap((at) => {
        const name = at.querySelector("strong");
        const range = document.createRange();
        range.selectNodeContents(name);
        const box = at.getBoundingClientRect();
        const whole =
          range.getClientRects().length === 1 &&
          holds(box, range.getBoundingClientRect()) &&
          holds(at.closest("[data-layer]").getBoundingClientRect(), box);
        return whole ? [] : [name.textContent];
      });
    });
    expect(faults).toEqual([]);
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
  await expect(part(page).locator(".bd-tree-lines path")).toBeAttached();
  await page.locator("h1").hover();
  await expect(litCards(page)).toHaveCount(0);
  await expect(number).toHaveText(total);
});

test("the official plugins stand by where they take effect, and light with their module", async ({
  page,
}) => {
  await open(page);
  for (const [group, name] of [
    ["On the default Agent", "Browser Automation"],
    ["System Agent", "Cost Center"],
    ["System Agent", "Backup"],
    ["On demand", "Linux Sandbox"],
  ]) {
    const row = plugins(page)
      .locator("dl > div")
      .filter({ has: page.getByText(group, { exact: true }) });
    await expect(row.getByText(name, { exact: true })).toBeVisible();
  }
  await card(page, "Browser").hover();
  await expect(plugin(page, "Browser Automation")).toHaveAttribute("data-lit", "");
  await expect(plugin(page, "Cost Center")).not.toHaveAttribute("data-lit");
});

test("a click on an official plugin holds what belongs to it lit, and leads nowhere", async ({
  page,
}) => {
  await open(page);
  const address = page.url();
  const browser = plugin(page, "Browser Automation");
  await browser.click();
  await page.locator("h1").hover();
  await expect(browser).toHaveAttribute("aria-pressed", "true");
  await expect(litCards(page)).toHaveText(["Browser"]);
  for (const [tree, name] of [
    // Its folder is in this one, which is closed.
    ["files", "plugins/"],
    ["cli", "browser"],
    ["skills", "browser-automation"],
  ])
    await expect(entry(page, tree, name)).toHaveAttribute("data-lit", "");
  await expect(part(page).getByText(/^Browser Automation\s*Used by Browser/)).toBeVisible();
  await plugin(page, "Agent Development").click();
  await expect(part(page).getByText(/^Agent Development\s*Used by \d+ modules$/)).toBeVisible();
  // One that is in two groups is lit in both.
  await plugin(page, "Task Manager").first().click();
  await expect(plugins(page).locator("[aria-pressed=true]")).toHaveText([
    "Task Manager",
    "Task Manager",
  ]);
  await plugin(page, "Task Manager").last().click();
  await expect(plugins(page).locator("[aria-pressed=true]")).toHaveCount(0);
  expect(page.url()).toBe(address);
  expect(page.context().pages()).toHaveLength(1);
});

test("the default system prompt stands among the Skills, by its parts", async ({ page }) => {
  await open(page);
  const prompt = entry(page, "skills", "Default system prompt");
  await expect(prompt.locator("b")).toHaveText(/^\d{2},\d{3}$/);
  await prompt.locator(".bd-fold").click();
  for (const part of ["Base prompt", "List of Skills", "Memory", "Schedules", "Vault"])
    await expect(entry(page, "skills", part)).toBeVisible();
  // Which Skill takes how much: the longest first.
  await entry(page, "skills", "List of Skills").locator(".bd-fold").click();
  const lines = part(page).locator('[data-entry^="prompt/skills/"] b');
  const sizes = (await lines.allTextContents()).map((size) => Number(size.replace(",", "")));
  expect(sizes.length).toBeGreaterThan(5);
  expect(sizes.slice(0, 10)).toEqual(sizes.slice(0, 10).toSorted((a, b) => b - a));
  await card(page, "Memory").hover();
  await expect(prompt).toHaveAttribute("data-lit", "");
});

test("a click holds the light until it is let go", async ({ page }) => {
  await open(page);
  for (const letGo of [
    () => card(page, "Chat").click(),
    // On the ground beside the board.
    () => frame(page).click({ position: { x: 60, y: 300 } }),
    () => page.keyboard.press("Escape"),
  ]) {
    await card(page, "Chat").click();
    await expect(card(page, "Chat")).toHaveAttribute("aria-pressed", "true");
    // Held, it does not follow the pointer.
    await card(page, "Session").hover();
    await expect(litCards(page)).toHaveText(["Chat"]);
    await letGo();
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
});

test("the smallest entries of a level are in one row, which opens", async ({ page }) => {
  await open(page);
  for (const tree of await part(page).locator(".bd-tree").all())
    expect(await tree.locator(".bd-row").count()).toBeLessThanOrEqual(18);
  const rest = part(page).locator("[data-tree=cli] .bd-row[data-rest]");
  const name = rest.locator(".bd-entry");
  await expect(name).toHaveText(/^\d+ more/);
  // A module that has something in it lights it, and nothing opens for that.
  await card(page, "Project").hover();
  await expect(rest).toHaveAttribute("data-lit", "");
  await expect(entry(page, "cli", "project")).toHaveCount(0);
  await name.click();
  await expect(name).toHaveAttribute("aria-expanded", "true");
  await expect(part(page).locator("[aria-pressed=true]")).toHaveCount(0);
  await card(page, "Project").hover();
  await expect(entry(page, "cli", "project")).toHaveAttribute("data-lit", "");
  await expect(entry(page, "cli", "update")).not.toHaveAttribute("data-lit", "");
});

test("says how to use it while all is in sight and until a module has been chosen", async ({
  page,
}) => {
  await open(page);
  const hint = part(page).getByText(/^Point at a module or a plugin/);
  await expect(hint).toBeVisible();
  await enlarge(page);
  await expect(hint).toBeHidden();
  await button(page, "Show all").click();
  await expect(hint).toBeVisible();
  await card(page, "Chat").hover();
  await expect(hint).toBeHidden();
  await card(page, "Chat").click();
  await expect(hint).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(hint).toHaveCount(0);
});

test("nothing on the canvas writes an address or moves the page", async ({ page }) => {
  await open(page);
  await toCanvas(page);
  const state = () => page.evaluate(() => [location.href, history.length, scrollY]);
  const before = await state();
  await press(page, card(page, "Chat"));
  await press(page, entry(page, "cli", "session"));
  await press(page, button(page, "Inside library/"));
  await expect(entry(page, "cli", "session")).toHaveAttribute("data-lit", "");
  await expect(entry(page, "files", "session/")).toBeAttached();
  await press(page, button(page, "Zoom in"));
  await press(page, button(page, "Zoom to 100%"));
  await expect.poll(() => scaleOf(page)).toBe(1);
  await press(page, button(page, "Show all"));
  await expect.poll(() => isWhole(page)).toBe(true);
  expect(await state()).toEqual(before);
});

test("an address of an earlier page opens the map, from its top", async ({ page }) => {
  await open(page, "/map/capabilities/chat/");
  await expect(litCards(page)).toHaveText(["Chat"]);
  await expect(page.locator("h1")).toBeInViewport();
  await open(page, "/map/nowhere/");
  await expect(litCards(page)).toHaveCount(0);
});

test("an opened entry shows which of its own entries are meant", async ({ page }) => {
  await open(page);
  await card(page, "Session").click();
  await expect(entry(page, "files", "library/")).toHaveAttribute("data-lit", "");
  await part(page).getByRole("button", { name: "Inside library/" }).click();
  await expect(entry(page, "files", "session/")).toHaveAttribute("data-lit", "");
  const inside = part(page)
    .locator("[data-tree=files] li")
    .filter({ has: page.locator("> .bd-row .bd-entry > span", { hasText: /^library\/$/ }) })
    .locator("ul .bd-row");
  const lit = await inside.and(page.locator("[data-lit]")).count();
  expect(lit).toBeGreaterThan(0);
  expect(lit).toBeLessThan(await inside.count());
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

test("the wheel zooms at the pointer, and the page stays", async ({ page }) => {
  await open(page);
  await toCanvas(page);
  const top = () => page.evaluate(() => scrollY);
  const before = await top();
  const small = await scaleOf(page);
  const spot = async () => {
    const { x, y, width, height } = await card(page, "Agent").boundingBox();
    return { x: x + width / 2, y: y + height / 2 };
  };
  const at = await spot();
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -100);
  await expect.poll(async () => (await scaleOf(page)) / small).toBeCloseTo(1.125, 2);
  for (let turn = 0; turn < 6; turn++) await page.mouse.wheel(0, -100);
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(small * 2.2);
  const now = await spot();
  expect(Math.hypot(now.x - at.x, now.y - at.y)).toBeLessThan(2);

  // Two fingers on a touchpad.
  const reached = await scaleOf(page);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -10);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await scaleOf(page)) / reached).toBeCloseTo(1.105, 2);

  // To both ends, and further.
  for (const [by, end] of [
    [-240, 2],
    [240, small * 0.8],
  ]) {
    for (let turn = 0; turn < 14; turn++) await page.mouse.wheel(0, by);
    await expect.poll(() => scaleOf(page)).toBeCloseTo(end, 3);
  }
  expect(await top()).toBe(before);
});

test("the wheel scrolls the page outside the canvas, and on over it", async ({ page }) => {
  await open(page);
  const small = await scaleOf(page);
  const top = () => page.evaluate(() => scrollY);
  /** Without a pause, whatever the load of the machine. */
  const roll = () => Promise.all(Array.from({ length: 30 }, () => page.mouse.wheel(0, 60)));
  // The canvas comes under the pointer on the way.
  await page.mouse.move(720, 200);
  await roll();
  await expect.poll(top).toBeGreaterThan(1300);
  expect(await scaleOf(page)).toBe(small);

  // The same with a canvas that could itself be scrolled.
  await toCanvas(page);
  await press(page, button(page, "Zoom to 100%"));
  await expect.poll(() => scaleOf(page)).toBe(1);
  const inside = () => frame(page).evaluate((at) => at.scrollTop);
  const rests = await inside();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.mouse.move(720, 200);
  // The turns above are over.
  await page.waitForTimeout(200);
  await roll();
  await expect.poll(top).toBeGreaterThan(1300);
  expect(await inside()).toBe(rests);
  expect(await scaleOf(page)).toBe(1);
});

test("with all in sight the wheel scrolls the page down, and zooms in upwards", async ({
  page,
}) => {
  await open(page);
  const small = await scaleOf(page);
  const top = () => page.evaluate(() => scrollY);
  await page.mouse.move(720, 600);
  await page.mouse.wheel(0, 100);
  await expect.poll(top).toBe(100);
  expect(await scaleOf(page)).toBe(small);
  // A turn of its own.
  await page.waitForTimeout(300);
  await page.mouse.wheel(0, -100);
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(small);
  expect(await top()).toBe(100);
});

test("larger than its frame the canvas has scrollbars, and a hand and keys move it", async ({
  page,
}) => {
  await open(page);
  await toCanvas(page);
  await enlarge(page);
  const bars = () =>
    frame(page).evaluate((at) => [
      at.scrollHeight > at.clientHeight,
      at.scrollWidth > at.clientWidth,
    ]);
  // At its own size it is larger than this frame.
  expect(await bars()).toEqual([true, true]);
  await button(page, "Zoom in").click();
  await expect.poll(() => scaleOf(page)).toBeCloseTo(1.25, 3);
  expect(await frame(page).evaluate((at) => at.offsetHeight - at.clientHeight)).toBe(10);

  const left = () => frame(page).evaluate((at) => [at.scrollLeft, at.scrollTop]);
  const [x, y] = await left();
  // From a card, from a row of a tree and from the ground.
  let by = 0;
  for (const target of [
    card(page, "Workspace"),
    entry(page, "cli", "org"),
    part(page).getByRole("heading", { name: "CLI" }),
  ]) {
    const box = await target.boundingBox();
    const from = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(from[0] - 20, from[1] - 10, { steps: 5 });
    await page.mouse.up();
    by++;
    expect(await left()).toEqual([x + 20 * by, y + 10 * by]);
    await expect(part(page).locator("[aria-pressed=true]")).toHaveCount(0);
  }
  await page.locator("h1").hover({ force: true });
  await toCanvas(page);
  await expect(litCards(page)).toHaveCount(0);

  await frame(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => (await left())[1]).toBeGreaterThan(y + 30);
  await page.keyboard.press("0");
  await expect.poll(() => isWhole(page)).toBe(true);
});

test("a double click goes to 100% on the spot, and back", async ({ page }) => {
  await open(page);
  await toCanvas(page);
  const heading = part(page).getByRole("heading", { name: "Skills" });
  await heading.dblclick();
  await expect.poll(() => scaleOf(page)).toBe(1);
  await expect(heading).toBeInViewport();
  await heading.dblclick();
  await expect.poll(() => isWhole(page)).toBe(true);
});

for (const native of [true, false])
  test(`fills the screen, ${native ? "the browser's own" : "over the page"}`, async ({ page }) => {
    if (!native)
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = () => Promise.reject(new Error("refused"));
      });
    await open(page);
    const canvas = part(page).locator(".cv");
    await card(page, "Chat").click();
    await page.keyboard.press("f");
    await expect(canvas).toHaveAttribute("data-full", "");
    await expect
      .poll(async () => {
        const { x, y, width, height } = await canvas.boundingBox();
        const window = await page.evaluate(() => [innerWidth, innerHeight]);
        return x === 0 && y === 0 && width === window[0] && height === window[1];
      })
      .toBe(true);
    await expect.poll(() => isWhole(page)).toBe(true);
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(native);
    // Off the card that has come under it.
    await page.mouse.move(2, 2);
    // Esc lets the light go first.
    await page.keyboard.press("Escape");
    await expect(litCards(page)).toHaveCount(0);
    await expect(canvas).toHaveAttribute("data-full", "");
    await page.keyboard.press("Escape");
    await expect(canvas).not.toHaveAttribute("data-full", "");
    await expect.poll(() => isWhole(page)).toBe(true);
    await button(page, "Full screen").click();
    await button(page, "Leave full screen").click();
    await expect(canvas).not.toHaveAttribute("data-full", "");
  });

test("every repository opens on GitHub and says on a phone what it is to another", async ({
  page,
}) => {
  await open(page);
  const cards = part(page).locator("[data-repository]");
  for (const one of await cards.all()) {
    await expect(one).toHaveAttribute("href", /^https:\/\/github\.com\/Prism-Shadow\//);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(part(page).locator(".rp-relation:visible")).toHaveCount(6);
});

for (const width of [1440, 1024])
  for (const locale of ["zh", "en"])
    test(`lines at rest are straight and end in the middle of cards, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, "/map/", { locale, width });
      await part(page).getByRole("button", { name: /100%/ }).click();
      await expect.poll(() => scaleOf(page)).toBe(1);
      const slack = await part(page).evaluate((root) => {
        const middles = (selector) =>
          [...root.querySelectorAll(selector)].map((at) => {
            const { left, right, top, bottom } = at.getBoundingClientRect();
            return { x: (left + right) / 2, y: (top + bottom) / 2 };
          });
        const boxes = middles("[data-repository], .bd-tree, .bd-core, .bd > [data-layer]");
        const words = middles(".cv-word");
        const lines = [...root.querySelectorAll(".cv-lines > path")].map((path) => {
          const at = (part) =>
            path
              .getPointAtLength(part * path.getTotalLength())
              .matrixTransform(path.getScreenCTM());
          const [from, half, to] = [at(0), at(0.5), at(1)];
          const across = Math.abs(from.x - to.x) < Math.abs(from.y - to.y) ? "x" : "y";
          return { from, half, to, across };
        });
        const off = (all) => Math.min(...all);
        return {
          lines: lines.map(({ from, half, to, across }) =>
            Math.max(
              Math.abs(from[across] - to[across]),
              Math.abs(from[across] - half[across]),
              off(boxes.map((box) => Math.abs(box[across] - from[across]))),
            ),
          ),
          words: words.map((word) =>
            off(lines.map(({ from, across }) => Math.abs(word[across] - from[across]))),
          ),
        };
      });
      expect(slack.lines).toHaveLength(13);
      expect(slack.words).toHaveLength(10);
      expect(Math.max(...slack.lines, ...slack.words)).toBeLessThan(0.6);
    });

test("the checks count their own ticks, and a tick leads to what it stands for", async ({
  page,
}) => {
  await open(page);
  const documents = page.getByRole("region", { name: "Documents", exact: true });
  const downloads = page.getByRole("region", { name: "Downloads from outside" });
  // A row to every module of the canvas; the engine is none.
  const modules = await part(page).locator(".cv-card[data-card]:not(.bd-engine)").count();
  await expect(documents.locator("tbody tr")).toHaveCount(modules);
  for (const table of [documents, downloads]) {
    const rows = await table.locator("tbody tr").count();
    for (const [at, count] of (await table.locator("thead b").allTextContents()).entries()) {
      const column = table.locator(`td:nth-child(${at + 2})`);
      const done = await column.getByRole("link").count();
      expect(count).toBe(`${done}/${rows}`);
      // What is not there is a cross, with its word for who does not see it.
      await expect(column.getByRole("img", { name: "Missing" })).toHaveCount(rows - done);
    }
  }
  await expect(
    documents.getByRole("row", { name: /^Chat/ }).getByRole("link").first(),
  ).toHaveAttribute("href", /\/docs\/chat\//);
  await expect(downloads.getByRole("link").first()).toHaveAttribute("href", /#L\d+$/);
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

test("the numbers of every scenario say how far they are from the version before", async ({
  page,
}) => {
  await open(page);
  for (const row of await page.locator(".sc-row").all()) {
    await row.click();
    await expect(row).toHaveAttribute("aria-expanded", "true");
    for (const tile of await page.locator(".sc-metric").all()) {
      const change = tile.locator("em");
      if ((await change.count()) === 0) continue;
      await expect(change).toHaveText(/^(no change|[+\u2212]\d+(%| points?) vs previous)$/);
      const words = {
        better: "better",
        worse: "worse",
        unclear: "within the spread of single runs",
        same: "no change",
      }[await change.getAttribute("data-change")];
      // What its colour says is read out and shown on hover too.
      const said = `${await change.textContent()}`;
      for (const name of ["aria-label", "title"]) {
        await expect(tile).toHaveAttribute(name, new RegExp(said.replace("+", "\\+")));
        await expect(tile).toHaveAttribute(name, new RegExp(words));
      }
      await tile.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator(".sh-newest")).toContainText(said.split(" vs ")[0]);
      await expect(dialog.locator(".sh-newest")).toContainText(words);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
  }
});

test("hands an Agent the whole map as text", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  for (const [locale, name] of [
    ["en", "Chat"],
    ["zh", "多模态"],
  ]) {
    await open(page, "/map/", { locale });
    await page.locator(".map-top .map-copy").first().click();
    await expect(page.locator(".map-top .site-copy-done")).toBeVisible();
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    // What is copied can be read first.
    await page.locator(".map-prompt-row").first().click();
    await expect(page.locator(".map-prompt pre").first()).toBeVisible();
    expect(await page.locator(".map-prompt pre").first().innerText()).toBe(prompt);
    const [address] = /http\S+\.md/.exec(prompt);
    const answer = await page.request.get(address);
    expect(answer.ok(), address).toBe(true);
    expect(await answer.text()).toContain(`**${name}**`);
  }
});

test("the prompt unfolds in motion and at once where motion is reduced", async ({ page }) => {
  const heights = async () => {
    const row = page.locator(".map-prompt-row").first();
    await row.click();
    return page.evaluate(async () => {
      const body = document.querySelector(".map-prompt-body");
      const seen = [];
      for (let at = 0; at < 40; at++) {
        seen.push(Math.round(body.getBoundingClientRect().height));
        await new Promise(requestAnimationFrame);
      }
      return seen;
    });
  };
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page, "/map/", { locale: "en" });
  const text = page.locator(".map-prompt pre").first();
  await expect(text).toBeHidden();
  const opening = await heights();
  const full = opening.at(-1);
  expect(opening.some((height) => height > 0 && height < full)).toBe(true);
  await expect(text).toBeVisible();
  const closing = await heights();
  expect(closing.some((height) => height > 0 && height < full)).toBe(true);
  await expect(text).toBeHidden();

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(new Set(await heights())).toEqual(new Set([full]));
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
  await page.locator(".map-top .map-copy").first().click();
  await expect(page.locator(".map-top .map-copy").first()).toContainText("Copied");
  expect(await page.evaluate(() => window.copiedText)).toContain("/harness-map.md");
});
