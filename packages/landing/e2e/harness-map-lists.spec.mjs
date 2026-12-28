/**
 * The Harness Map's lists behind one switch: one tree at a time wired to the components, and the
 * tables of what to know.
 */
import { expect, test } from "@playwright/test";

const part = (page) => page.locator("#lists");
const tab = (page, name) => part(page).getByRole("tab", { name, exact: true });
const feature = (page, name) =>
  part(page).getByRole("region", { name: "Features" }).getByRole("button", { name });
const entry = (page, id) => part(page).locator(`[data-entry="${id}"]`);
const TREES = ["code", "cli", "data", "skills"];
const LISTS = {
  zh: ["代码", "CLI 命令", "数据文件夹", "Skill", "默认设置", "版本号"],
  en: ["Code", "CLI", "Data folder", "Skills", "Defaults", "Versions"],
};

async function open(page, path, { locale = "en", width = 1440, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(part(page).getByRole("tabpanel")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // The late chunk brings what is told of the repositories and moves what is below it.
  await expect(page.locator(".rp-details").first()).toBeAttached();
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
    const root = document.querySelector("#lists");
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
});

test("works from the keyboard: tabs, features and tree are one stop each", async ({ page }) => {
  await open(page, "/map/?tree=code");
  await tab(page, "Code").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab(page, "CLI")).toBeFocused();
  await expect(tab(page, "CLI")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(tab(page, "Documents")).toBeFocused();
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

test("on a phone the feature comes from a list, and nothing is cut or covered", async ({
  page,
}) => {
  for (const locale of ["zh", "en"])
    for (const tree of TREES) {
      await open(page, `/map/?tree=${tree}`, { locale, width: 390, height: 844 });
      await expect(part(page).locator("[data-wire]")).toHaveCount(0);
      expect(await untidy(page), `${tree} ${locale}`).toEqual([]);
    }
  await page.goto("/map/?tree=cli");
  await part(page).getByRole("combobox", { name: "Feature" }).selectOption({ label: "Session" });
  await expect(page).toHaveURL(/tree=cli&mark=session$/);
  await expect.poll(() => marked(page)).toContain("session");
});

test("a number over the switch shows the list of what it counts", async ({ page }) => {
  await open(page, "/map/");
  for (const [name, list] of [
    [/lines of code$/, "Code"],
    [/CLI commands$/, "CLI"],
    [/Skills$/, "Skills"],
  ]) {
    await part(page).locator(".ls-numbers").getByRole("link", { name }).click();
    await expect(tab(page, list)).toHaveAttribute("aria-selected", "true");
  }
});

for (const width of [1440, 1024, 390])
  for (const locale of ["zh", "en"])
    test(`from list to list the switch stays where it is, ${width} ${locale}`, async ({ page }) => {
      await open(page, "/map/?tree=code", { locale, width });
      const placeOf = () =>
        part(page)
          .getByRole("tab")
          .evaluateAll((tabs) =>
            tabs.map((one) => {
              const { left, top, width } = one.getBoundingClientRect();
              return [left, top, width].map(Math.round).join();
            }),
          );
      const before = await placeOf();
      expect(before).toHaveLength(6);
      for (const name of [...LISTS[locale], ...LISTS[locale]].reverse()) {
        await tab(page, name).click();
        await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
        expect(await placeOf(), name).toEqual(before);
      }
    });

test("a rule and a job of a release each show their table", async ({ page }) => {
  for (const [path, list, name] of [
    ["/map/rules/defaults/spending/", "Defaults", "No spending cap"],
    ["/map/?at=release:ci", "Versions", "CI"],
    ["/map/rules/versions/plugins/", "Versions", "Plugins"],
  ]) {
    await open(page, path);
    await expect(tab(page, list), path).toHaveAttribute("aria-selected", "true");
    const chosen = part(page).getByRole("tabpanel").locator('[aria-pressed="true"]');
    await expect(chosen, path).toContainText(name);
    await expect(chosen, path).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("complementary")).toHaveCount(0);
    await expect(tab(page, list), path).toHaveAttribute("aria-selected", "true");
  }
  await open(page, "/map/?tree=versions");
  await expect(tab(page, "Versions")).toHaveAttribute("aria-selected", "true");
});

test("a Skill says what it is easily taken for", async ({ page }) => {
  await open(page, "/map/extensions/skills/model-development/ollama/");
  const details = page.getByRole("complementary");
  await expect(details.getByRole("heading", { name: "Easily mixed up with" })).toBeVisible();
  await expect(details.locator(".map-unlike")).toContainText("vllm");
});

test("the addresses of the parts that are gone show the top of the page", async ({ page }) => {
  for (const path of ["/map/?run=chat", "/map/?modules=update", "/map/?at=runs:chat/send"]) {
    await open(page, path);
    await expect(page.getByRole("complementary"), path).toHaveCount(0);
    expect(await page.evaluate(() => scrollY), path).toBe(0);
  }
});
