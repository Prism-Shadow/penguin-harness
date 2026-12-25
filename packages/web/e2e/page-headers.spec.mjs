/**
 * The top row at every width: the page's title and actions, the window's buttons beside them.
 *
 * - Given the desktop window on macOS or Windows, in Chinese or English, with the sidebar open or
 *   folded, when the window goes from 1440 to 768 px, then on every page nothing on the row lies
 *   over another part of it or leaves the row's line; the title keeps 10rem, or its own width when
 *   that is less, and is a hint in full once it is cut; a field shows its placeholder whole; and
 *   every action the page has at 1440 is still there, on the row or in its "…" menu.
 * - Given a narrower window, down to 320 px, then the header stands in the page, where nothing of
 *   it lies over the rest or leaves the window.
 * - And the same holds at the extra large text size, but for a conversation's title: it may be
 *   narrower there, down to 5rem (the narrowest measured is 5.5rem, 111 px beside
 *   the open sidebar at 780). A channel's name keeps 5rem at every size, down to 320 px.
 * - Given a company's pages at that size in the Windows window at 780 px, then Finance's periods are
 *   one row of the "…" menu, where they can be chosen, and a channel's Invite is in the channel's
 *   menu, as its members are: its list opens from there, and Escape gives the focus back to the
 *   menu's button. When the window gets wide or narrow under an open one, the menu closes for good
 *   and the focus is on what came out of it, and the list goes to the button that is there. A
 *   channel's button that goes into its menu gives it the focus, the lists stay in a phone's window,
 *   and the name moves no faster than the window as the channel's mark goes.
 * - Given a channel with a long name on a phone or beside the sidebar, at that size, then the hint in
 *   its box ends before the send button, with an ellipsis; a short name is there whole.
 * - Given the Agents page in a window of 1440 px, then every action is on the row and there is no
 *   "…" menu; at 900 px the grouping still fits and stays there, and the menu has the two that
 *   don't, each a row from the menu's one edge to the other that starts at its leading edge; and
 *   at 1440 px again they are back on the row.
 * - Given any page's "…" menu at 768 px, then each of its rows has the same gap between icon and
 *   word, the same icon size and the same text size, also one that is an icon alone on the bar.
 */
import { test, expect } from "@playwright/test";
import {
  eachShellPage,
  openShellPage,
  shellPages,
  shellRoutes,
  standInBridge,
} from "./shell-pages.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;

/** Every 40 px, and the widths at which something changed or broke once. */
const WIDTHS = [
  ...new Set([
    ...Array.from({ length: 29 }, (_, i) => 1440 - 40 * i),
    1100,
    1024,
    900,
    860,
    780,
    768,
  ]),
].sort((a, b) => b - a);

/** What a control is called, without a number in it: the chart's zoom follows the window. */
const nameOf = (el) =>
  (el.getAttribute("aria-label") ?? el.placeholder ?? el.textContent)
    .replace(/\d+/g, "#")
    .trim()
    .slice(0, 40);

/** A page's title: its heading, or the trail that stands in its place on an Agent's page. */
const TITLE = 'h1, [data-slot="page-header-title"]';

/** What is wrong with the header now, and the names of the actions on it. */
function header(phone) {
  const seen = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const CONTROL = "button, a[href], input, select, [role=combobox], [role=tab], [role=radio]";
  const head =
    [...document.querySelectorAll('[data-slot="page-header"], [data-session-toolbar]')].find(
      (el) => seen(el) && !el.closest('[role="dialog"]'),
    ) ?? null;
  const box = (el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return { left, right, top, bottom };
  };
  const faults = [];
  /** The text of a title that is cut and has no `title` with the whole of it. */
  let cut = null;
  // The row's line is the sidebar's own button's.
  const nav = document.querySelector('[data-slot="window-nav"] button')?.getBoundingClientRect();
  const line = nav && (nav.top + nav.bottom) / 2;
  const inHead = (el) => head !== null && head.contains(el);
  const parts = [...document.querySelectorAll(`${CONTROL}, ${TITLE}`)]
    .filter((el) => seen(el) && !el.closest("[data-popup-open] *, [inert]"))
    .map((el) => ({ el, name: nameOf(el), ...box(el) }))
    .filter((part) => part.right - part.left > 1 && part.bottom - part.top > 1)
    .filter((part) =>
      phone ? inHead(part.el) : inHead(part.el) || (part.top + part.bottom) / 2 < line + 16,
    )
    .filter(({ el }) => !el.closest('[data-slot="popover-content"], [data-slot="sidebar"]'));
  for (const [i, a] of parts.entries()) {
    if (a.left < -0.5 || a.right > innerWidth + 0.5) faults.push(`${a.name} leaves the window`);
    if (!phone && inHead(a.el)) {
      const off = (a.top + a.bottom) / 2 - line;
      if (Math.abs(off) > 2) faults.push(`${a.name} is ${off.toFixed(1)} px off the row's line`);
    }
    for (const b of parts.slice(i + 1)) {
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      const field = a.el.closest('[data-slot="input-group"]');
      if (field !== null && field === b.el.closest('[data-slot="input-group"]')) continue;
      if (across > 1 && down > 1) faults.push(`${a.name} lies over ${b.name} by ${across | 0} px`);
    }
  }
  // A channel's name stands over its purpose, so its row is no `head` with one line.
  const title =
    head?.querySelector(TITLE) ??
    [...document.querySelectorAll('[data-top-row] [aria-level="1"]')].find(seen);
  if (title) {
    const texts = [title, ...title.querySelectorAll("*")].filter((el) =>
      [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim()),
    );
    const own = Math.max(...texts.map((el) => el.scrollWidth));
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    // At the largest text the buttons beside a conversation's title leave it less, and a channel's
    // name always has the members and the "?" beside it.
    const channel = head === null;
    const less = channel || (rem > 16 && head.matches("[data-session-toolbar]"));
    const least = Math.min(own, (less ? 5 : 10) * rem);
    const shown = title.getBoundingClientRect().width;
    if ((!phone || channel) && shown < least - 1.5)
      faults.push(`the title is ${shown | 0} px wide, under ${least | 0}`);
    for (const el of texts) {
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      if (getComputedStyle(el).textOverflow !== "ellipsis")
        faults.push("the title ends in no dots");
      if (el.closest("[title]") === null) cut = el.textContent.trim();
    }
  }
  for (const field of head?.querySelectorAll("input[placeholder]") ?? []) {
    if (!seen(field) || field.closest('[data-slot="popover-content"]')) continue;
    const style = getComputedStyle(field);
    const pen = document.createElement("canvas").getContext("2d");
    pen.font = style.font;
    const room =
      field.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    const needs = pen.measureText(field.placeholder).width;
    if (needs > room + 1) faults.push(`"${field.placeholder}" is cut: ${needs | 0} in ${room | 0}`);
  }
  const page = document.scrollingElement;
  if (page.scrollWidth > innerWidth + 1) faults.push("the window scrolls sideways");
  const actions = head?.querySelector('[data-slot="page-header-actions"]');
  const names = [...(actions?.querySelectorAll(CONTROL) ?? [])].filter(seen).map(nameOf);
  return {
    faults,
    cut,
    names: [...new Set(names)].filter((name) => !/^(更多操作|More actions)$/.test(name)).sort(),
  };
}

test("every page the shell has is in the list these specs walk", async ({ page }) => {
  const listed = (await shellPages(page, "heads_list", "password123")).map(({ path }) => path);
  const routes = shellRoutes();
  expect(routes.length).toBeGreaterThan(15);
  const missing = routes.filter(({ pattern }) => !listed.some((path) => pattern.test(path)));
  expect(missing.map(({ path }) => path)).toEqual([]);
});

const LONG_NAME = "Release coordination and planning for the spring edition";

/** The entry of a channel with a long name in the company of `pages`, made here. */
async function longChannel(page, pages) {
  const release = pages.find((one) => one.name === "company channels/release");
  const [, , project, org] = release.path.split("/");
  const made = await page.request.post(
    `${BASE}/api/projects/${project}/organizations/${org}/channels`,
    { data: { channelId: "longname", name: LONG_NAME, purpose: "What goes out when" } },
  );
  // Two of the forms share an account, whose channel is there already.
  expect([200, 201, 409]).toContain(made.status());
  const path = release.path.replace(/release$/, "longname");
  return { ...release, name: "company channels/longname", path };
}

test("what a company's page has no room for is in a menu that works", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const pages = await shellPages(page, "heads_menu", "password123");
  await setAccountPrefs(page.request, { lang: "en", textSize: "xl" });
  await page.addInitScript({ content: `(${standInBridge})("win32")` });
  const size = (width) => page.setViewportSize({ width, height: 900 });
  const open = async (name) => {
    await size(1440);
    await openShellPage(
      page,
      pages.find((one) => one.name === name),
      {},
    );
  };
  const popup = page.locator('[data-slot="popover-content"]');
  // By key: a button that the mouse pressed has no focus afterwards.
  const press = async (button) => {
    await button.focus();
    await page.keyboard.press("Enter");
  };

  await open("company finance");
  await size(780);
  const row = page.locator('[data-slot="page-header-actions"]');
  const more = row.getByRole("button", { name: "More actions" });
  await press(more);
  const before = popup.getByRole("radio", { name: /^Previous period/ });
  await expect(popup.getByRole("radio", { name: /^This period/ })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(before).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  // The window gets wide under the open menu: it is gone for good, and the focus is on what came out.
  await press(more);
  await expect(popup).toBeVisible();
  await size(1300);
  await expect(more).toHaveCount(0);
  await expect(row.getByRole("radio", { name: /^Previous period/ })).toBeFocused();
  await size(780);
  await expect(more).toBeFocused();
  await expect(popup).toHaveCount(0);

  await open("company channels/release");
  await size(780);
  const menu = page.getByRole("button", { name: /^Channel actions/ }).filter({ visible: true });
  const search = page.getByPlaceholder("Search employees and members");
  await press(menu);
  await expect(page.getByRole("menuitem", { name: /^Members/ })).toBeVisible();
  await page.keyboard.press("m");
  await expect(popup.getByText("heads_menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await press(menu);
  await expect(page.getByRole("menuitem", { name: /^Invite/ })).toBeVisible();
  await page.keyboard.press("i");
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  // One that is open stands at the button that is there: its end is the button's, at every width.
  const invite = page.getByRole("button", { name: /^Invite/ }).filter({ visible: true });
  const from = async (button) => {
    const [own, over] = await Promise.all([button.boundingBox(), popup.boundingBox()]);
    return (
      Math.abs(own.x + own.width - over.x - over.width) + Math.abs(own.y + own.height - over.y)
    );
  };
  await size(1300);
  await press(invite);
  await expect(search).toBeFocused();
  await expect.poll(() => from(invite)).toBeLessThan(16);
  await size(780);
  await expect(invite).toHaveCount(0);
  await expect.poll(() => from(menu)).toBeLessThan(16);
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  // One that has the focus as its button goes into the menu gives it to the menu's.
  const members = page.getByRole("button", { name: /^Channel members ·/ });
  for (const button of [invite, members]) {
    await size(1300);
    await button.focus();
    await size(768);
    await expect(menu).toBeFocused();
  }
  // On a phone the lists stay in the window; the members' button is still on the row there.
  await size(390);
  for (const button of [members, menu]) {
    await press(button);
    if (button === menu) await page.getByRole("menuitem", { name: /^Invite/ }).press("Enter");
    await expect(popup).toBeVisible();
    const { x, width } = await popup.boundingBox();
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(390);
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
  }
  // The name moves with the row as the channel's mark goes, and never by more than the window did.
  const left = () =>
    page
      .locator('[data-top-row] [aria-level="1"]')
      .filter({ visible: true })
      .evaluate((el) => el.getBoundingClientRect().left);
  await size(830);
  let last = await left();
  for (let width = 828; width >= 768; width -= 2) {
    await size(width);
    const now = await left();
    expect(Math.abs(now - last), `the name's step at ${width} px`).toBeLessThan(4);
    last = now;
  }
});

test("the hint in a channel's box ends before the send button, with an ellipsis", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const pages = await shellPages(page, "heads_hint", "password123");
  await setAccountPrefs(page.request, { lang: "en", textSize: "xl" });
  const box = page.locator('[data-slot="prompt-input-textarea"]').filter({ visible: true });
  /** The hint, and by how much it goes over the end of the text's line. */
  const hint = () =>
    box.evaluate((el) => {
      const { font, paddingLeft, paddingRight } = getComputedStyle(el);
      const pen = document.createElement("canvas").getContext("2d");
      pen.font = font;
      const line =
        el.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight);
      return {
        words: el.placeholder,
        over: Math.max(0, pen.measureText(el.placeholder).width - line),
      };
    });
  await openShellPage(page, await longChannel(page, pages));
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => (await hint()).words).toMatch(/^Message #Rel.*…$/);
    expect((await hint()).over).toBeLessThan(1);
    // The browser itself draws no ellipsis in a box that has the focus.
    await box.focus();
    expect((await hint()).words).toMatch(/…$/);
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await openShellPage(
    page,
    pages.find((one) => one.name === "company channels/release"),
  );
  await expect.poll(async () => (await hint()).words).toBe("Message #发布");
});

test("the App Center's actions are on its row while they fit, and rows of the menu otherwise", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "heads_room", "password123");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/apps");
  const row = page.locator('[data-slot="page-header-actions"]');
  const more = row.getByRole("button", { name: "更多操作" });
  const newGroup = row.getByRole("button", { name: "新建分组" });
  const create = row.getByRole("button", { name: "用 AI 创建" });
  const wide = async () => {
    await expect(newGroup).toBeVisible();
    await expect(create).toBeVisible();
    await expect(row.getByRole("searchbox")).toBeVisible();
  };
  await wide();
  await page.setViewportSize({ width: 780, height: 900 });
  await expect(newGroup).toHaveCount(0);
  await more.click();
  const menu = page.locator(".pk-page-header-menu");
  await expect(menu.getByRole("button")).toHaveText(["新建分组", "已隐藏的应用", "恢复默认排列"]);
  const rows = await menu.locator("button").evaluateAll((all) =>
    all.map((el) => {
      const [box, around] = [el, el.parentElement].map((one) => one.getBoundingClientRect());
      const [first] = el.children;
      return {
        before: Math.round(box.left - around.left),
        after: Math.round(around.right - box.right),
        words: Math.round(first.getBoundingClientRect().left - box.left),
      };
    }),
  );
  for (const { before, after, words } of rows) {
    expect(before).toBe(rows[0].before);
    expect(after).toBe(before);
    expect(words).toBeLessThan(12);
  }
  await page.keyboard.press("Escape");
  await expect(create).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await wide();
});

test("every row of every page's menu has one gap, one icon size and one text size", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const pages = await shellPages(page, "heads_rows", "password123");
  await setAccountPrefs(page.request, { lang: "en" });
  await page.setViewportSize({ width: 768, height: 800 });
  const looks = {};
  let mode = "dev";
  for (const { name, path, mode: wanted, ready } of pages) {
    // A conversation's bar has a menu of its own, of ordinary entries.
    if (!ready.includes("page-bar-row")) continue;
    if (wanted !== mode) await setAccountPrefs(page.request, { workMode: wanted });
    mode = wanted;
    await page.goto(path);
    await expect(page.locator(ready).first()).toBeVisible();
    const more = page.locator('[data-slot="page-header-actions"]').getByRole("button", {
      name: "More actions",
      exact: true,
    });
    await page.waitForTimeout(400);
    if ((await more.count()) === 0) continue;
    await more.first().click();
    const menu = page.locator(".pk-page-header-menu");
    await expect(menu).toBeVisible();
    const rows = await menu
      .locator("> .pk-button, > div > .pk-button:only-child")
      .evaluateAll((all) =>
        all.flatMap((el) => {
          const icon = el.querySelector("svg");
          const { columnGap, fontSize } = getComputedStyle(el);
          if (icon === null || el.getAttribute("role") === "combobox") return [];
          const look = `gap ${columnGap}, icon ${getComputedStyle(icon).width}, text ${fontSize}`;
          return [[el.ariaLabel ?? el.textContent, look]];
        }),
      );
    for (const [row, look] of rows) (looks[look] ??= []).push(`${name}: ${row}`);
    await page.keyboard.press("Escape");
  }
  const seen = Object.values(looks).flat();
  // One that left the row for want of room, and one that is always in the menu.
  expect(seen).toContain("app center: New group");
  expect(seen).toContain("models: Restore defaults");
  expect(Object.keys(looks), JSON.stringify(looks, null, 1)).toHaveLength(1);
});

/**
 * What a header has only while its page is narrow: Tasks is sorted there by these, elsewhere by its
 * table's heads. At the largest text that is so beside the sidebar at 1440 px too.
 */
const NARROW_ONLY = ["Sort by", "High to low, press to reverse", "排序方式", "从高到低，点按反转"];

/** The page's header at every width, open and folded: what is wrong and the widths it is wrong at. */
async function survey(widths) {
  const drawn = () =>
    new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))),
    );
  const turn = async (folded) => {
    const state = folded ? "collapsed" : "expanded";
    if (!document.querySelector(`.ui-shell[data-sidebar="${state}"]`))
      document.querySelector('[data-slot="window-nav"] button').click();
    await drawn();
  };
  const at = async (width) => {
    window.frameElement.style.width = `${width}px`;
    await drawn();
  };
  /** The actions that are neither on the row nor in its menu; each set of them is looked up once. */
  const looked = new Map();
  const missing = async (whole, names) => {
    const away = whole.filter((name) => !names.includes(name));
    const key = away.join("|");
    if (away.length > 0 && !looked.has(key)) {
      const more = [...document.querySelectorAll('[data-slot="page-header-actions"] button')].find(
        (el) => /^(更多操作|More actions)$/.test(el.ariaLabel) && el.checkVisibility(),
      );
      more?.click();
      await drawn();
      const held = [...document.querySelectorAll(".pk-page-header-menu *")].map(nameOf);
      more?.click();
      await drawn();
      looked.set(
        key,
        away.filter((name) => !held.includes(name)),
      );
    }
    return looked.get(key) ?? [];
  };
  const wrong = {};
  let cut = null;
  // What must stay is all the header has on the widest page, beside the sidebar and without it.
  const widest = new Set();
  await at(widths[0]);
  for (const folded of [false, true]) {
    await turn(folded);
    // The answer to a width that has lasted, as below.
    await new Promise((done) => setTimeout(done, 200));
    await drawn();
    for (const name of header(false).names) widest.add(name);
  }
  const whole = [...widest].filter((name) => !NARROW_ONLY.includes(name));
  for (const folded of [false, true]) {
    await at(widths[0]);
    await turn(folded);
    for (const width of widths) {
      const phone = width < 768;
      if (phone && folded) continue;
      await at(width);
      let now = header(phone);
      // The sidebar beside an open panel answers a width once it has lasted (WIDTH_LASTS_MS, 150),
      // and the panel answers the room the sidebar has left. What stays wrong is wrong.
      for (let i = 0; i < 4 && (now.faults.length > 0 || now.cut !== null); i++) {
        await new Promise((done) => setTimeout(done, 200));
        await drawn();
        now = header(phone);
      }
      const gone = await missing(whole, now.names);
      for (const fault of [...now.faults, ...gone.map((name) => `${name} is gone`)])
        (wrong[fault] ??= []).push(`${width}${folded ? " folded" : ""}`);
      if (now.cut !== null && !phone) cut ??= { width, folded, text: now.cut };
    }
    await at(widths[0]);
  }
  // Where it was cut: open and folded are cut at different widths.
  await turn(cut?.folded ?? false);
  if (cut !== null) {
    await at(cut.width);
    // The title has its place once the panel has answered the width: until then a button comes to
    // stand where its middle was.
    let place = "";
    let whole = false;
    let same = 0;
    for (const until = performance.now() + 3000; same < 3 && performance.now() < until;) {
      await new Promise((done) => setTimeout(done, 100));
      const { left, right } = [
        ...document.querySelectorAll(
          '[data-session-toolbar] h1, .pk-page-header [data-slot="page-header-title"], [data-top-row] [aria-level="1"]',
        ),
      ]
        .find((el) => el.checkVisibility({ visibilityProperty: true }))
        .getBoundingClientRect();
      whole = header(false).cut === null;
      same = !whole && place === `${left} ${right}` ? same + 1 : 0;
      place = `${left} ${right}`;
    }
    if (same < 3) {
      const fault = whole ? "is whole when looked at again" : "has no steady place after 3 s";
      wrong[`the title cut there ${fault}`] = [`${cut.width}${cut.folded ? " folded" : ""}`];
      cut = null;
    }
  }
  return { wrong, cut };
}

/** No motion: a width or a fold is answered in the frame it comes in. */
function still() {
  const style = document.createElement("style");
  style.textContent =
    "*, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; animation-duration: 0s !important; animation-delay: 0s !important; }";
  document.addEventListener("DOMContentLoaded", () => document.head.append(style));
}

for (const [platform, locale, textSize] of [
  ["darwin", "zh", "m"],
  ["darwin", "en", "m"],
  ["win32", "zh", "m"],
  ["win32", "en", "m"],
  ["darwin", "en", "xl"],
  ["win32", "zh", "xl"],
])
  test(`the header at every width: ${platform}, ${locale}, text ${textSize}`, async ({ page }) => {
    test.setTimeout(900_000);
    await page.setViewportSize({ width: WIDTHS[0], height: 900 });
    const pages = await shellPages(page, `heads_${platform}`, "password123");
    await setAccountPrefs(page.request, { lang: locale, textSize });
    const script = `(${standInBridge})("${platform}"); (${still})(); const nameOf = ${nameOf}; const TITLE = ${JSON.stringify(TITLE)}; const NARROW_ONLY = ${JSON.stringify(NARROW_ONLY)}; ${header} window.survey = ${survey};`;
    const visit = async (app, entry) => {
      const { wrong, cut } = await app.evaluate((widths) => window.survey(widths), WIDTHS);
      expect.soft(wrong, entry.name).toEqual({});
      const shoot = async (width) => {
        await app.evaluate((to) => (window.frameElement.style.width = `${to}px`), width);
        const body = await app.page().screenshot({ clip: { x: 0, y: 0, width, height: 240 } });
        await test.info().attach(`${entry.name} at ${width}`, { body, contentType: "image/png" });
      };
      for (const width of new Set(Object.values(wrong).map(([first]) => Number.parseInt(first))))
        await shoot(width);
      if (cut === null) return;
      // The whole of a title that is cut is there when it is pointed at.
      const title = app
        .locator(
          '[data-session-toolbar] h1, .pk-page-header [data-slot="page-header-title"], [data-top-row] [aria-level="1"]',
        )
        .filter({ visible: true })
        .first();
      // As a hand comes, in more than one move: a cut line draws itself anew at the first one, to have
      // its hint, and a pointer that then never moves again is not over the new line.
      await title.hover({ position: { x: 12, y: 8 }, timeout: 15_000 });
      await app.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      );
      await title.hover({ timeout: 15_000 });
      await expect
        .soft(
          app
            .locator('[data-slot="tooltip-content"]', { hasText: cut.text })
            .or(app.locator(`h2[title="${cut.text}"]`))
            .first(),
          `${entry.name} at ${cut.width}${cut.folded ? " folded" : ""}: the whole title`,
        )
        .toBeVisible();
      await app.page().mouse.move(5, 895);
      await app.evaluate((to) => (window.frameElement.style.width = `${to}px`), WIDTHS[0]);
    };
    const all = [...pages, await longChannel(page, pages)];
    await eachShellPage(page, all, script, visit, { framed: true });
  });
