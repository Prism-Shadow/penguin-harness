/**
 * Part 3 of the Harness Map: the table of the features, one tree at a time wired to them, and the
 * repositories.
 */
import { expect, test } from "@playwright/test";

const part = (page) => page.locator("#structure");
const tab = (page, name) => part(page).getByRole("tab", { name, exact: true });
const feature = (page, name) =>
  part(page).getByRole("region", { name: "Features" }).getByRole("button", { name });
const entry = (page, id) => part(page).locator(`[data-entry="${id}"]`);
const table = (page) => part(page).getByRole("table");
const row = (page, name) =>
  table(page)
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name, exact: true }) });
const TREES = ["code", "cli", "data", "skills"];

async function open(page, path, { locale = "en", width = 1440, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(part(page).getByRole("tabpanel")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // The late chunk brings the repositories and moves what is below it.
  await expect(page.locator("#takePart")).toBeAttached();
  // A link to a tree shows it from its switch on, under the site's bar.
  if (path.includes("tree="))
    await expect
      .poll(async () => (await part(page).getByRole("tablist").boundingBox()).y)
      .toBeLessThan(72);
}

/** The entries that are marked, by name. */
const marked = (page) =>
  part(page)
    .locator('[data-entry]:is([data-state="near"], [data-state="on"]) [data-name]')
    .allTextContents();

/**
 * Lines that miss their feature or the row of their entry, or run through a name; entries that are
 * made for a feature and have no line.
 */
const loose = (page) =>
  page.evaluate(() => {
    const root = document.querySelector(".st-wired");
    const origin = root.getBoundingClientRect();
    const rectOf = (one) => {
      const { left, right, top, bottom } = one.getBoundingClientRect();
      return {
        left: left - origin.left,
        right: right - origin.left,
        top: top - origin.top,
        bottom: bottom - origin.top,
      };
    };
    const faults = [];
    const list = rectOf(root.querySelector(".st-features"));
    const tree = rectOf(root.querySelector(".st-tree"));
    const wires = [...root.querySelectorAll("[data-wire]")];
    const reached = new Set();
    for (const path of wires) {
      const [from, to] = path.dataset.wire.split(" ");
      const length = path.getTotalLength();
      const start = path.getPointAtLength(0);
      const end = path.getPointAtLength(length);
      const name = rectOf(root.querySelector(`[data-feature="${from}"]`));
      if (start.y < name.top || start.y > name.bottom || Math.abs(start.x - name.right) > 8)
        faults.push(`${path.dataset.wire} starts elsewhere`);
      const row = root.querySelector(`[data-entry="${CSS.escape(to)}"]`);
      const text = rectOf(row.querySelector("[data-name]"));
      reached.add(row);
      if (Math.abs(end.y - (text.top + text.bottom) / 2) > 2 || Math.abs(end.x - tree.left) > 8)
        faults.push(`${path.dataset.wire} ends elsewhere`);
      for (let at = 0; at <= length; at += 4) {
        const { x } = path.getPointAtLength(at);
        if (x >= list.right && x <= tree.left) continue;
        faults.push(`${path.dataset.wire} runs through text`);
        break;
      }
    }
    if (wires.length < 10 || wires.length > 40) faults.push(`${wires.length} lines`);
    for (const row of root.querySelectorAll("[data-entry]:not([data-unserved], [data-base])")) {
      const item = row.closest("li");
      const near = [...reached].some(
        (one) => item.contains(one) || one.closest("li").contains(row),
      );
      const free = item.parentElement.closest("li")?.querySelector(":scope > [data-unserved]");
      if (!near && !free && !item.querySelector("[data-unserved]"))
        faults.push(`${row.dataset.entry} has no line`);
    }
    return faults;
  });

/** Text of the part that is cut off or lies over other text. */
const untidy = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("#structure");
    const faults = [];
    const lines = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const node = walk.currentNode;
      const parent = node.parentElement;
      if (!node.data.trim() || parent.closest(".sr-only, option, [aria-hidden=true]:not(h4)"))
        continue;
      if (!parent.checkVisibility({ visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.right > innerWidth) faults.push(`cut: ${node.data}`);
        const cell = parent.closest(".sf :is(th, td)")?.getBoundingClientRect();
        if (cell && (rect.left < cell.left - 1 || rect.right > cell.right + 1))
          faults.push(`out of its cell: ${node.data}`);
        lines.push({ node, rect });
      }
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
    test(`in the table of the features nothing is cut or covered, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, "/map/?tree=features", { locale, width });
      await expect(table(page).locator("[data-row]")).toHaveCount(18);
      expect(await untidy(page)).toEqual([]);
      // Each row, open with all it folds.
      const names = table(page).locator("[data-row] button");
      for (let at = 0; at < 18; at++) {
        await names.nth(at).press("Enter");
        await expect(names.nth(at)).toHaveAttribute("aria-expanded", "true");
        const folds = table(page).locator('.sf-fold[aria-expanded="false"]');
        while ((await folds.count()) > 0) await folds.first().click();
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        expect(await untidy(page), await names.nth(at).innerText()).toEqual([]);
      }
    });

test("the table says how much each feature is made of, and what is missing", async ({ page }) => {
  await open(page, "/map/?tree=features");
  // Written for people, and nothing for an Agent.
  const documents = row(page, "Terminal").locator(".sf-document");
  await expect(documents.nth(0)).toHaveText(/yes$/);
  await expect(documents.nth(1)).toHaveText(/missing$/);
  // The heads count what the rows show, and the parts of the bar add up to all the code there is.
  const read = await part(page).evaluate((one) => {
    const number = (text) => Number(text.replace(/\D/g, ""));
    const rows = [...one.querySelectorAll("[data-row]")];
    const cells = rows.map((row) => [...row.querySelectorAll(".sf-document")]);
    const heads = [...one.querySelectorAll("thead .sf-document small")];
    const parts = [...one.querySelectorAll(".sf-shares dd span")].map((it) =>
      number(it.textContent),
    );
    const lines = rows.map((row) => number(row.querySelector("[data-size=code] span").textContent));
    const sum = (all) => all.reduce((a, b) => a + b, 0);
    return {
      written: [0, 1, 2].map((at) => cells.filter((row) => !("missing" in row[at].dataset)).length),
      said: heads.map((head) => Number(head.textContent.split("/")[0])),
      features: [sum(lines), sum(parts.slice(0, -1))],
      all: sum(parts),
    };
  });
  expect(read.said).toEqual(read.written);
  expect(read.features[0]).toBe(read.features[1]);
  await expect(
    page.locator(".ft-numbers").getByRole("link", { name: /lines of code/ }),
  ).toContainText(read.all.toLocaleString("en-US"));
});

test("in each column the numbers end and the bars begin on one line", async ({ page }) => {
  for (const width of [1440, 1024]) {
    await open(page, "/map/?tree=features", { width });
    const spread = await table(page).evaluate((one) =>
      ["code", "cli", "skills", "data"].map((size) => {
        const cells = [...one.querySelectorAll(`tbody [data-size="${size}"]`)];
        const ends = cells.map((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell.querySelector("span"));
          return range.getBoundingClientRect().right;
        });
        const bars = cells.map((cell) => cell.querySelector("i").getBoundingClientRect());
        const longest = Math.max(...bars.map((bar) => bar.width));
        const wide = (all) => Math.max(...all) - Math.min(...all);
        return { ends: wide(ends), starts: wide(bars.map((bar) => bar.left)), longest };
      }),
    );
    for (const { ends, starts, longest } of spread) {
      expect(ends).toBeLessThan(1);
      expect(starts).toBeLessThan(1);
      expect(longest).toBeGreaterThan(20);
    }
  }
});

test("rows are closed until one is asked for, one at a time, and the address says which", async ({
  page,
}) => {
  await open(page, "/map/?tree=features");
  const open_ = () => table(page).locator('[aria-expanded="true"]:not(.sf-fold)');
  await expect(open_()).toHaveCount(0);
  await table(page).getByRole("button", { name: "Chat", exact: true }).click();
  await expect(open_()).toHaveText("Chat");
  // The row that is pressed stays where it is, though the one above it closes.
  const browser = table(page).getByRole("button", { name: "Browser", exact: true });
  await browser.scrollIntoViewIfNeeded();
  const before = await browser.boundingBox();
  await browser.click();
  await expect(page).toHaveURL(/tree=features&mark=browser$/);
  await expect(open_()).toHaveText("Browser");
  expect(Math.abs((await browser.boundingBox()).y - before.y)).toBeLessThanOrEqual(1);
  const detail = table(page).locator(".sf-detail");
  await expect(detail).toContainText("penguin browser");
  await expect(detail).toContainText("plugins/browser-automation");
  await expect(detail).toContainText("How a person uses it");
  await expect(detail).toContainText("How an Agent uses it");
  await expect(detail.getByRole("link", { name: /browser-automation/ }).first()).toHaveAttribute(
    "href",
    /^https:\/\/github\.com\/Prism-Shadow\/penguin-harness\//,
  );

  await browser.click();
  await expect(open_()).toHaveCount(0);
  await page.goBack();
  await expect(open_()).toHaveText("Browser");
  await page.reload();
  await expect(open_()).toHaveText("Browser");
  await expect(browser).toBeInViewport({ ratio: 1 });
  // The feature stays chosen in the trees.
  await tab(page, "Code").click();
  await expect(page).toHaveURL(/tree=code&mark=browser$/);
});

test("a file or a Skill named in the table is explained beside it, and the table stays", async ({
  page,
}) => {
  await open(page, "/map/?tree=features&mark=browser");
  await table(page).getByRole("link", { name: "builtin-browser/" }).click();
  await expect(page.getByRole("complementary")).toContainText("builtin-browser/");
  await expect(row(page, "Browser")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(table(page).getByRole("button", { name: "Browser", exact: true })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

test("the arrow keys go from feature to feature, Enter opens one", async ({ page }) => {
  await open(page, "/map/?tree=features");
  await tab(page, "By feature").focus();
  await page.keyboard.press("Tab");
  await expect(table(page).getByRole("button", { name: "Chat", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const a2ui = table(page).getByRole("button", { name: "A2UI", exact: true });
  await expect(a2ui).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(a2ui).toHaveAttribute("aria-expanded", "true");
  await expect(a2ui).toBeFocused();
  await page.keyboard.press("End");
  await expect(
    table(page).getByRole("button", { name: "Multimodal tools", exact: true }),
  ).toBeFocused();
});

for (const width of [1920, 1440, 1024])
  for (const locale of ["zh", "en"])
    test(`every line joins a feature and its entry, and no text is cut or covered, ${width} ${locale}`, async ({
      page,
    }) => {
      for (const tree of TREES) {
        await open(page, `/map/?tree=${tree}`, { locale, width });
        await expect(part(page).locator("[data-wire]").first()).toBeAttached();
        expect(await loose(page), tree).toEqual([]);
        expect(await untidy(page), tree).toEqual([]);
      }
      // Beside a tree that has grown long the features stay in sight, and the lines go with them.
      await open(page, "/map/?tree=cli", { locale, width });
      await entry(page, "entrances/cli/org").getByRole("button").first().press("ArrowRight");
      await entry(page, "entrances/cli/browser").getByRole("button").first().press("ArrowRight");
      await page.mouse.wheel(0, 500);
      await expect.poll(() => loose(page)).toEqual([]);
      expect(await untidy(page)).toEqual([]);
    });

test("the whole code tree and the whole CLI tree fit on one screen", async ({ page }) => {
  for (const tree of ["code", "cli"]) {
    await open(page, `/map/?tree=${tree}`);
    await expect(part(page).getByRole("tablist")).toBeInViewport({ ratio: 1 });
    await expect(part(page).locator(".st-tree")).toBeInViewport({ ratio: 0.99 });
  }
});

test("shows one tree at a time, and the address says which", async ({ page }) => {
  await open(page, "/map/");
  await expect(tab(page, "By feature")).toHaveAttribute("aria-selected", "true");
  await expect(table(page)).toBeVisible();
  await tab(page, "CLI").click();
  await expect(table(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/map\/\?tree=cli$/);
  await expect(part(page).locator("[data-tree]")).toHaveCount(1);
  await expect(entry(page, "entrances/cli/run")).toBeVisible();
  await tab(page, "Repositories").click();
  await expect(part(page).locator("[data-tree]")).toHaveCount(0);
  await page.goBack();
  await expect(tab(page, "CLI")).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(tab(page, "CLI")).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(tab(page, "By feature")).toHaveAttribute("aria-selected", "true");
});

test("choosing a feature marks what is made for it, says how much, and moves nothing", async ({
  page,
}) => {
  await open(page, "/map/?tree=code");
  const before = await entry(page, "libraries/session").boundingBox();
  await feature(page, "Chat").click();
  await expect(page).toHaveURL(/tree=code&mark=chat$/);
  await expect.poll(async () => (await marked(page)).sort()).toEqual(["platform/", "session/"]);
  await expect(part(page)).toContainText("2 packages and libraries are made for Chat");
  await expect(entry(page, "libraries/terminal")).toHaveAttribute("data-state", "away");
  expect(await entry(page, "libraries/session").boundingBox()).toEqual(before);
  // No drawer: its description is one click further.
  await expect(page.getByRole("complementary")).toHaveCount(0);

  await tab(page, "Skills").click();
  await expect(page).toHaveURL(/tree=skills&mark=chat$/);
  await expect
    .poll(async () => (await marked(page)).sort())
    .toEqual(expect.arrayContaining(["goal/", "plan/"]));

  await part(page).getByRole("link", { name: "About Chat" }).click();
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
  await expect(page.getByRole("complementary")).toBeVisible();
});

test("the choice again, Escape, the empty ground or Show all lets go of it", async ({ page }) => {
  await open(page, "/map/?tree=code");
  const chat = feature(page, "Chat");
  for (const letGo of [
    () => chat.click(),
    () => page.keyboard.press("Escape"),
    () =>
      part(page)
        .locator(".st-amount")
        .click({ position: { x: 900, y: 10 } }),
    () => part(page).getByRole("button", { name: "Show all" }).click(),
  ]) {
    await chat.click();
    await expect(chat).toHaveAttribute("aria-pressed", "true");
    await letGo();
    await expect(chat).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL(/\/map\/\?tree=code$/);
  }
});

test("pointing marks for a moment, on a feature, an entry or a line", async ({ page }) => {
  await open(page, "/map/?tree=code");
  await feature(page, "Terminal").hover();
  await expect.poll(() => marked(page)).toEqual(["terminal/"]);
  await entry(page, "libraries/terminal").getByRole("button").first().hover();
  await expect(part(page).locator('[data-feature="capabilities/terminal"]')).toHaveAttribute(
    "data-state",
    "near",
  );
  const at = await part(page)
    .locator('[data-line-entry="libraries/terminal"]')
    .evaluate((path) => {
      const { x, y } = path.getPointAtLength(path.getTotalLength() - 12);
      const { left, top } = path.ownerSVGElement.getBoundingClientRect();
      return [left + x, top + y];
    });
  await page.mouse.move(...at);
  await expect.poll(() => marked(page)).toEqual(["terminal/"]);
  await tab(page, "Code").hover();
  await expect(part(page).locator("[data-state]")).toHaveCount(0);
  await expect(page).toHaveURL(/\?tree=code$/);
});

test("the count of what has no feature shows which entries those are", async ({ page }) => {
  for (const tree of ["cli", "data", "skills"]) {
    await open(page, `/map/?tree=${tree}`);
    const count = part(page).locator(".st-amount").getByRole("button");
    const said = Number.parseInt(await count.textContent(), 10);
    await count.click();
    await expect(page).toHaveURL(/mark=unserved$/);
    await page.mouse.move(0, 0);
    await expect(
      part(page).locator('[data-unserved]:is([data-state="near"], [data-state="on"])'),
    ).toHaveCount(said);
  }
});

test("what all features share is one closed line, and nothing in it is lost", async ({ page }) => {
  await open(page, "/map/?tree=code");
  const shared = part(page).getByRole("button", { name: "12 shared by all features" }).first();
  await expect(shared).toHaveAttribute("aria-expanded", "false");
  await expect(entry(page, "engine/core")).toHaveCount(0);
  await shared.click();
  await expect(entry(page, "engine/core")).toBeVisible();
  // A place that lies in the fold opens it.
  await open(page, "/map/engine/core/");
  await expect(entry(page, "engine/core").getByRole("button")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("an address of a place switches to its tree and marks its row", async ({ page }) => {
  await open(page, "/map/entrances/cli/session/");
  await expect(tab(page, "CLI")).toHaveAttribute("aria-selected", "true");
  await expect(entry(page, "entrances/cli/session").getByRole("button").first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.goto("/map/repositories/penguin-harness-apps/");
  await expect(tab(page, "Repositories")).toHaveAttribute("aria-selected", "true");
  await expect(
    part(page).getByRole("button", { name: "penguin-harness-apps", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
});

test("works from the keyboard: tabs, features and tree are one stop each", async ({ page }) => {
  await open(page, "/map/?tree=code");
  await tab(page, "Code").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab(page, "CLI")).toBeFocused();
  await expect(tab(page, "CLI")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(tab(page, "Repositories")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tab(page, "By feature")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tab(page, "Code")).toBeFocused();
  await page.keyboard.press("ArrowRight");

  await expect(tab(page, "CLI")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Tab"); // what has no feature
  await page.keyboard.press("Tab");
  await expect(feature(page, "Chat")).toBeFocused();
  for (let at = 0; at < 6; at++) await page.keyboard.press("ArrowDown");
  await expect(feature(page, "Session")).toBeFocused();
  await expect.poll(() => marked(page)).toContain("session");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/mark=session$/);
  await expect(feature(page, "Session")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/tree=cli$/);
  await expect(feature(page, "Session")).toBeFocused();

  await page.keyboard.press("Tab");
  const agent = entry(page, "entrances/cli/agent").getByRole("button").first();
  await expect(entry(page, "entrances/cli/run").getByRole("button").first()).toBeFocused();
  await agent.focus();
  await page.keyboard.press("ArrowRight");
  await expect(agent).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowRight");
  await expect(agent).not.toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(agent).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(agent).toHaveAttribute("aria-expanded", "false");
});

test("one repository opens at a time, and its prompt can be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, "/map/?tree=repositories");
  const rows = part(page).locator(".st-repos > ul > li");
  await expect(rows).toHaveCount(7);
  await rows.nth(1).getByRole("button").first().click();
  await expect(page).toHaveURL(/tree=repositories&mark=penguin-harness-plugins$/);
  await expect(rows.nth(1).getByRole("link", { name: "CONTRIBUTING.md" })).toBeVisible();
  await expect(rows.nth(1)).toContainText("How it reaches users");
  await rows.nth(2).getByRole("button").first().click();
  await expect(part(page).locator(".st-folders")).toHaveCount(1);
  await rows.nth(2).getByRole("button", { name: /Copy/ }).click();
  await expect(rows.nth(2)).toContainText("Copied");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("penguin-harness-apps");
  await part(page).getByText("12 other public repositories").click();
  await expect(part(page).getByRole("link", { name: "penguin-harness-pet" })).toBeVisible();
  expect(await untidy(page)).toEqual([]);
});

test("on a phone the feature comes from a list, and nothing is cut or covered", async ({
  page,
}) => {
  for (const locale of ["zh", "en"])
    for (const tree of [...TREES, "repositories"]) {
      await open(page, `/map/?tree=${tree}`, { locale, width: 390, height: 844 });
      await expect(part(page).locator("[data-wire]")).toHaveCount(0);
      expect(await untidy(page), `${tree} ${locale}`).toEqual([]);
    }
  await page.goto("/map/?tree=cli");
  await part(page).getByRole("combobox", { name: "Feature" }).selectOption({ label: "Session" });
  await expect(page).toHaveURL(/tree=cli&mark=session$/);
  await expect.poll(() => marked(page)).toContain("session");
});
