/** The Harness Map as its readers meet it: trees, features, and lines measured on the page. */
import { expect, test } from "@playwright/test";

const trees = (page) => page.locator(".wt");
const tree = (page, name) => trees(page).getByRole("region", { name, exact: true });
const entry = (page, id) => trees(page).locator(`[data-entry="${id}"]`);
const feature = (page, name) =>
  trees(page).getByRole("region", { name: "Features" }).getByRole("button", { name, exact: true });
const panel = (page) => page.getByRole("complementary");
const title = (page) => panel(page).getByRole("heading", { level: 2 });

async function open(page, path = "/map/", { locale = "en", width = 1440, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(trees(page).locator("[data-entry]").first()).toBeVisible();
  // The late chunk brings the repositories: with them the page has its whole height.
  await expect(page.locator("#repos")).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
}

/** The entries of the trees that are marked, by name. */
const marked = (page) =>
  trees(page)
    .locator('[data-entry]:is([data-state="near"], [data-state="on"]) [data-name]')
    .allTextContents();

/** Lines that miss their feature or their entry, or run through text; entries that miss a line. */
const loose = (page) =>
  page.evaluate(() => {
    const root = document.querySelector(".wt");
    const origin = root.getBoundingClientRect();
    const faults = [];
    const rectOf = (one) => {
      const { left, right, top, bottom } = one.getBoundingClientRect();
      return {
        left: left - origin.left,
        right: right - origin.left,
        top: top - origin.top,
        bottom: bottom - origin.top,
      };
    };
    const beside = (point, box, reach) =>
      point.y > box.top - 1 &&
      point.y < box.bottom + 1 &&
      Math.max(box.left - point.x, 0, point.x - box.right) <= reach;
    const texts = [...root.querySelectorAll("[data-end], .wt-features p, .wt-features h3")]
      .map((one) => ({ text: one.textContent, box: rectOf(one), row: one.closest(".wt-row") }))
      .filter(({ box, row }) => box.right > box.left && (!row || box.top < rectOf(row).bottom - 1));
    const shared = new Map();
    for (const path of root.querySelectorAll("[data-shared]"))
      shared.set(path.dataset.shared, path.getPointAtLength(path.getTotalLength()));
    const reached = new Set();
    const paths = [...root.querySelectorAll("[data-wire], [data-shared]")];
    for (const path of paths) {
      const [from, to] = (path.dataset.wire ?? path.dataset.shared).split(" ");
      const length = path.getTotalLength();
      const start = path.getPointAtLength(0);
      const name = rectOf(root.querySelector(`[data-feature="${from}"] [data-name]`));
      const joint = shared.get(from);
      const joins = joint && Math.hypot(joint.x - start.x, joint.y - start.y) < 1;
      if (!beside(start, name, 8) && !joins) faults.push(`${from} > ${to} starts elsewhere`);
      if (to !== undefined) {
        const row = root.querySelector(`[data-entry="${CSS.escape(to)}"]`);
        reached.add(row);
        const [branch] = [...row.querySelectorAll("[data-branch]")].slice(-1);
        const shown = [branch, ...row.querySelectorAll("[data-end]")]
          .map(rectOf)
          .filter(({ top }) => top < rectOf(row).bottom - 1);
        const box = {
          ...rectOf(row),
          left: rectOf(row).left,
          right: Math.max(...shown.map(({ right }) => right)),
        };
        if (!beside(path.getPointAtLength(length), box, 8))
          faults.push(`${from} > ${to} ends elsewhere`);
      }
      for (let at = 0; at <= length; at += 4) {
        const { x, y } = path.getPointAtLength(at);
        const hit = texts.find(
          ({ box }) => x > box.left && x < box.right && y > box.top + 2 && y < box.bottom - 2,
        );
        if (!hit) continue;
        faults.push(`${from} > ${to} runs through "${hit.text}"`);
        break;
      }
    }
    // A line that ends at "… 12 more" says nothing.
    for (const { dataset } of root.querySelectorAll("[data-wire]"))
      if (dataset.wire.endsWith("/rest")) faults.push(`${dataset.wire} ends at a fold`);
    if (paths.length < 40) faults.push(`only ${paths.length} lines`);
    // What serves a feature shows it: at the entry, at what holds it or at what lies in it.
    for (const row of root.querySelectorAll("[data-entry]:not([data-unserved], [data-base])")) {
      const item = row.closest("li");
      const near = [...reached].some(
        (one) => item.contains(one) || one.closest("li").contains(row),
      );
      const free = item.parentElement.closest("li")?.querySelector(":scope > [data-unserved]");
      const holds = item.querySelector("[data-unserved]") || row.querySelector("[aria-expanded]");
      if (!near && !free && !holds) faults.push(`${row.dataset.entry} has no line`);
    }
    return faults;
  });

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
      if (!node.data.trim() || parent.closest(".sr-only, svg, .runs, aside, [aria-hidden=true]"))
        continue;
      if (!parent.checkVisibility({ visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const row = parent.closest(".wt-text")?.getBoundingClientRect();
      for (const rect of range.getClientRects()) {
        // A note that has no room in its row is left out whole.
        if (row && rect.top >= row.bottom - 2) continue;
        if (row && rect.right > row.right + 1) faults.push(`cut: ${node.data}`);
        lines.push({ node, rect });
      }
      for (let at = parent; at !== root; at = at.parentElement)
        if (
          !at.matches(".wt-text") &&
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

for (const width of [1920, 1440, 1024])
  for (const locale of ["zh", "en"])
    test(`every line joins a feature and its entry, and no text is cut or covered, ${width} ${locale}`, async ({
      page,
    }) => {
      await open(page, "/map/", { locale, width });
      await expect(trees(page).locator("[data-wire]").first()).toBeAttached();
      expect(await loose(page)).toEqual([]);
      expect(await untidy(page)).toEqual([]);
      // The same when every folder stands open.
      for (let more = 0; more < 80; more++) {
        const closed = trees(page).locator('[data-name][aria-expanded="false"]');
        if ((await closed.count()) === 0) break;
        await closed.first().press("ArrowRight");
      }
      expect(await loose(page)).toEqual([]);
      expect(await untidy(page)).toEqual([]);
    });

test("on a phone nothing is cut or covered, and the page has no sideways scroll", async ({
  page,
}) => {
  for (const locale of ["zh", "en"]) {
    await open(page, "/map/", { locale, width: 390, height: 844 });
    await expect(trees(page).locator("[data-wire]")).toHaveCount(0);
    expect(await untidy(page)).toEqual([]);
  }
});

test("a feature shows what is made for it, and an entry what it is made for", async ({ page }) => {
  await open(page);
  const before = await entry(page, "libraries/session").boundingBox();
  await feature(page, "Chat").click();
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
  await expect(title(page)).toHaveText("Chat");
  expect(await marked(page)).toEqual(expect.arrayContaining(["run", "session/", "goal/"]));
  expect(await marked(page)).not.toContain("terminal/");
  // The rest steps back, and nothing moves.
  await expect(entry(page, "libraries/terminal")).toHaveAttribute("data-state", "away");
  await expect(entry(page, "libraries/terminal")).not.toHaveCSS("opacity", "1");
  expect(await entry(page, "libraries/session").boundingBox()).toEqual(before);

  await entry(page, "libraries/terminal").getByRole("button").first().click();
  await expect(title(page)).toHaveText("terminal");
  await expect(feature(page, "Terminal").locator("xpath=ancestor::li")).toHaveAttribute(
    "data-state",
    "near",
  );
  await page.goBack();
  await expect(feature(page, "Chat")).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await expect(page).toHaveURL(/\/map\/$/);
  await expect(panel(page)).toHaveCount(0);
});

test("the choice again, Escape or the empty page lets go of it", async ({ page }) => {
  await open(page);
  const chat = feature(page, "Chat");
  for (const letGo of [
    () => chat.click(),
    () => page.keyboard.press("Escape"),
    () => page.locator(".map-foot").click({ position: { x: 700, y: 20 } }),
  ]) {
    await chat.click();
    await expect(chat).toHaveAttribute("aria-pressed", "true");
    await letGo();
    await expect(chat).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL(/\/map\/$/);
  }
});

test("pointing marks for a moment, on a feature, an entry or a line", async ({ page }) => {
  await open(page);
  await feature(page, "Terminal").hover();
  expect(await marked(page)).toContain("terminal/");
  await entry(page, "libraries/terminal").getByRole("button").first().hover();
  await expect(feature(page, "Terminal").locator("xpath=ancestor::li")).toHaveAttribute(
    "data-state",
    "near",
  );
  await page.locator(".map-top h1").hover();
  await expect(trees(page).locator("[data-state]")).toHaveCount(0);
  await expect(page).toHaveURL(/\/map\/$/);
});

test("the count of what serves no feature shows which entries those are", async ({ page }) => {
  await open(page);
  const skills = trees(page).locator('[data-tree="skills"]');
  const count = skills.getByRole("button", { name: /serve no feature|serves no feature/ });
  const said = Number.parseInt(await count.textContent(), 10);
  await count.click();
  await page.locator(".map-top h1").hover();
  const shown = await skills
    .locator('[data-unserved]:is([data-state="near"], [data-state="on"])')
    .count();
  expect(shown).toBe(said);
  await count.click();
  await page.locator(".map-top h1").hover();
  await expect(trees(page).locator("[data-state]")).toHaveCount(0);
});

test("asking for them opens the fold that hides what serves no feature", async ({ page }) => {
  await open(page);
  const data = trees(page).locator('[data-tree="data"]');
  const hidden = data.getByRole("button", { name: "computer-use/", exact: true });
  await expect(hidden).toHaveCount(0);
  await data.getByRole("button", { name: /serve no feature/ }).click();
  await expect(hidden).toBeVisible();
});

test("a fold opens with its command, and its lines go on to what was inside", async ({ page }) => {
  await open(page);
  const cli = trees(page).locator('[data-tree="cli"]');
  const config = cli.locator("[data-entry]", {
    has: page.getByRole("button", { name: "config", exact: true }),
  });
  await expect(cli.getByRole("button", { name: "vault", exact: true })).toHaveCount(0);
  const before = await feature(page, "Resources").boundingBox();
  await config.locator(".wt-more").click();
  await expect(cli.getByRole("button", { name: "vault", exact: true })).toBeVisible();
  expect(await feature(page, "Resources").boundingBox()).toEqual(before);
  expect(await loose(page)).toEqual([]);
});

test("an address opens on its place, brought into sight; one that has gone, on the nearest", async ({
  page,
}) => {
  await open(page, "/map/libraries/session/");
  await expect(title(page)).toHaveText("session");
  await expect(entry(page, "libraries/session").getByRole("button").first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.goto("/map/?at=runs:pick-up");
  await expect(title(page)).toBeVisible();
  await expect(page.locator('.runs-steps [aria-pressed="true"]')).toBeInViewport();
  await page.goto("/map/capabilities/chat/no-such-place/");
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
});

test("finds a place by name, and marks what holds it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("compaction");
  await expect(page.getByRole("option").first()).toContainText(/compaction/i);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/map\/capabilities\/session\/compaction\/$/);
  await expect(title(page)).toHaveText(/compaction/i);
  await expect(feature(page, "Session")).toHaveAttribute("aria-pressed", "true");
});

test("works from the keyboard: one stop per tree, arrows inside, Escape lets go", async ({
  page,
}) => {
  await open(page);
  const focused = () =>
    page.evaluate(() => document.activeElement.closest("[data-tree], .wt-features")?.className);
  await feature(page, "Chat").focus();
  await page.keyboard.press("ArrowDown");
  await expect(feature(page, "Session")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(title(page)).toHaveText("Session");
  await page.keyboard.press("Escape");
  await expect(feature(page, "Session")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  expect(await focused()).toBe("wt-tree");

  const agent = trees(page)
    .locator('[data-tree="cli"]')
    .getByRole("button", { name: "agent", exact: true });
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

test("the trees and the features are named lists for a screen reader", async ({ page }) => {
  await open(page);
  for (const name of ["Features", "Repository", "Data folder"]) {
    const region = tree(page, name);
    await expect(region.getByRole("list").first()).toBeVisible();
    expect(await region.getByRole("listitem").count()).toBeGreaterThan(10);
  }
  await expect(trees(page).locator("svg")).toHaveAttribute("aria-hidden", "true");
});

test("numbers the steps of an example on the trees", async ({ page }) => {
  await open(page);
  await page.locator(".map-foot").getByRole("button").first().click();
  await expect(page).toHaveURL(/example=.+&step=1$/);
  await expect(trees(page).locator(".map-mark").first()).toBeVisible();
  await panel(page).getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/step=2$/);
  await expect(panel(page).locator('[aria-current="step"]')).toContainText("2");
  await page.goBack();
  await expect(page).toHaveURL(/step=1$/);
});

test("the panel leaves the chosen one in sight, at every width", async ({ page }) => {
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1024, 768],
    [390, 844],
  ]) {
    await open(page, "/map/", { width, height });
    for (const name of ["Chat", "Agent", "Terminal", "Resources"]) {
      const one = feature(page, name);
      await one.click();
      await expect(title(page)).toBeVisible();
      await expect
        .poll(
          () =>
            one.evaluate((button) => {
              const { left, top, width: w, height: h } = button.getBoundingClientRect();
              return [0.1, 0.9].every((at) =>
                button.contains(document.elementFromPoint(left + w * at, top + h / 2)),
              );
            }),
          { message: `${name} at ${width}` },
        )
        .toBe(true);
      await page.keyboard.press("Escape");
    }
  }
});

test("the panel hides nothing that belongs to the choice while there is room beside it", async ({
  page,
}) => {
  const covered = () =>
    page.evaluate(() => {
      const cover = document.querySelector("aside").getBoundingClientRect();
      const marked = '.wt-row:is([data-state="near"], [data-state="on"]) [data-name]';
      return [...document.querySelectorAll(marked)]
        .filter((one) => {
          const box = one.getBoundingClientRect();
          return (
            box.right > cover.left &&
            box.left < cover.right &&
            box.bottom > cover.top &&
            box.top < cover.bottom
          );
        })
        .map((one) => one.textContent);
    });
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
  ]) {
    for (const path of ["/map/capabilities/agent/", "/map/libraries/session/"]) {
      await open(page, path, { width, height });
      await expect(title(page)).toBeVisible();
      await expect.poll(covered, { message: `${path} at ${width}` }).toEqual([]);
    }
    // A step of an example scrolls to what it is about first.
    await page.locator(".map-foot").getByRole("button").first().click();
    await expect.poll(covered, { message: `an example at ${width}` }).toEqual([]);
  }
});

test("copies the setup prompt, and the one of a repository", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page);
  await page.getByRole("button", { name: "Copy setup prompt" }).click();
  await expect(page.locator(".map-copy")).toContainText("Copied");
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  expect(await copied()).toContain("https://github.com/Prism-Shadow/penguin-harness");
  await page
    .getByRole("region", { name: "penguin-harness-apps", exact: true })
    .getByRole("button", { name: "Copy contributing prompt" })
    .click();
  await expect.poll(copied).toContain("penguin-harness-apps");
});

test("copies the setup prompt where the browser has no Clipboard API", async ({ page }) => {
  // A page served over plain http from another computer has none.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
    document.addEventListener("copy", () => {
      window.copiedText = document.activeElement?.value;
    });
  });
  await open(page);
  await page.getByRole("button", { name: "Copy setup prompt" }).click();
  await expect(page.locator(".map-copy")).toContainText("Copied");
  expect(await page.evaluate(() => window.copiedText)).toContain(
    "https://github.com/Prism-Shadow/penguin-harness",
  );
});

test("what is good to know is closed until it is asked for", async ({ page }) => {
  await open(page);
  const parts = page.locator("#know details");
  await expect(parts).toHaveCount(3);
  for (const part of await parts.all()) {
    await expect(part).not.toHaveAttribute("open");
    await part.locator("summary").click();
    await expect(part).toHaveAttribute("open", "");
  }
  expect(await untidy(page)).toEqual([]);
});

test("the text of a place stays when it cannot be formatted", async ({ page }) => {
  await page.route(/map-markdown/, (route) => route.abort());
  // Built, the site first loads the page afresh once, in case it was a new release.
  await page.goto("/map/capabilities/chat/");
  await expect(page.locator(".map-about p").first()).toContainText("Session");
});
