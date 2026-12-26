/**
 * The Settings pages as they are laid out, in a browser.
 *
 * - Given any page or page under one, its top is the same: the icon at one size, centred on the
 *   title and not on the line under it, the title at one size and one height.
 * - Given a page longer than the pane, at any width, the rows at its edges are faded, not cut:
 *   at the bottom from the start, under the bar once scrolled.
 * - Given the narrowest phone, the list of settings keeps clear of the screen's edges, and nothing
 *   on any page runs past them.
 * - Given any word a page shows for a setting, searching for it and opening the first result lands
 *   on the page with that row on screen.
 * - Given a storage cleanup, it has an address of its own: a link opens it, back returns to the
 *   Storage part where it was scrolled, and forward to the choice as it was made.
 * - Given any page, no list has a coloured drawing beside line icons in grey tiles.
 * - Given any page opened by its address, whatever the order of the server's answers, no row that
 *   was on screen moves up or down, or goes away.
 * - Given Settings reloaded, Esc still returns to the page it was opened from.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { mixedIconLists } from "./one-icon-kind.mjs";
import { BACKEND, withSandboxBackend } from "./sandbox-backend.mjs";

const BASE = process.env.BASE_URL;
const PAGES = [
  "appearance",
  "appearance/customize",
  "chat",
  "keyboard",
  "account",
  "access",
  `access/${encodeURIComponent(BACKEND)}`,
  "storage",
  "storage/archived",
  "storage/storage/temporary-files",
  "storage/storage/old-chats",
  "storage/storage/all-chats",
  "server",
  "general",
];

test.use({
  viewport: { width: 1280, height: 800 },
  contextOptions: { reducedMotion: "reduce" },
});

test.beforeEach(async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await withSandboxBackend(page);
});

/** The title of the page on screen; one that is leaving is marked or inert until it is gone. */
const titleOf = (page) => page.locator("h1:not(:is([inert], [data-leaving]) *)");

/** What scrolls on the page on screen. */
const frameOf = (page) =>
  page.locator('[data-settings-page] [data-slot="page-frame"]:not(:is([inert], [data-leaving]) *)');

/** Moves within the app, so a sweep is one page load: the router, once mounted, follows a popstate. */
async function go(page, path) {
  await expect(titleOf(page)).toBeVisible();
  await page.evaluate((to) => {
    history.pushState(null, "", to);
    dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

/** The icon of a page's top: a line drawing, or on a plugin's page the plugin's own icon. */
const DRAWING = ":is(svg, .pk-app-icon)";

const middle = (box) => box.y + box.height / 2;

for (const width of [320, 1280])
  test(`every page has the same top at ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: 720 });
    await page.goto(`${BASE}/settings/${PAGES[0]}`);
    const tops = new Map();
    let last = "";
    for (const path of PAGES) {
      await go(page, `/settings/${path}`);
      await expect(page).toHaveURL(
        (url) => decodeURIComponent(url.pathname) === `/settings/${decodeURIComponent(path)}`,
      );
      const title = titleOf(page);
      if (path !== PAGES[0]) await expect(title).not.toHaveText(last);
      last = await title.innerText();
      const icon = page
        .locator(`[data-slot="settings-hero-media"]:not(:is([inert], [data-leaving]) *) ${DRAWING}`)
        .first();
      await expect(icon).toBeVisible();
      const [t, i] = [await title.boundingBox(), await icon.boundingBox()];
      const [size, line] = await title.evaluate((e) => {
        const style = getComputedStyle(e);
        return [style.fontSize, parseFloat(style.lineHeight)];
      });
      // Its first line: a long title takes two on a phone.
      expect(Math.abs(t.y + line / 2 - middle(i)), `${path}: icon beside its title`).toBeLessThan(
        2,
      );
      tops.set(path, [t.x, t.y, i.x, i.width].map(Math.round).join(" ") + ` ${size}`);
    }
    expect([...new Set(tops.values())], JSON.stringify([...tops])).toHaveLength(1);
  });

for (const width of [320, 1280]) {
  test(`a long page's rows fade at its edges at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto(`${BASE}/settings/keyboard`);
    const frame = frameOf(page);
    await expect(titleOf(page)).toBeVisible();
    const fade = (side) =>
      frame.evaluate(
        (e, name) => Number.parseFloat(getComputedStyle(e).getPropertyValue(name)),
        `--scroll-fade-${side}`,
      );
    await expect.poll(() => fade("b")).toBeGreaterThan(16);
    expect(await fade("t")).toBe(0);
    await frame.evaluate((e) => (e.scrollTop = 200));
    await expect.poll(() => fade("t")).toBeGreaterThan(16);
    await frame.evaluate((e) => (e.scrollTop = e.scrollHeight));
    await expect.poll(() => fade("b")).toBe(0);
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 320, height: 700 }, hasTouch: true });

  test("nothing touches the screen's edges or runs past them", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto(`${BASE}/settings`);
    const row = page.locator('nav a[href="/settings/account"]');
    await expect(row).toBeVisible();
    const box = await row.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(12);
    expect(box.x + box.width).toBeLessThanOrEqual(320 - 12);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    for (const path of PAGES) {
      await go(page, `/settings/${path}`);
      await expect(
        page.locator(`[data-slot="settings-hero-media"] ${DRAWING}`).first(),
      ).toBeVisible();
      const past = await page.evaluate(() =>
        [
          document.scrollingElement,
          ...document.querySelectorAll(
            "[data-settings-page], [data-settings-page] [data-slot=page-frame]",
          ),
        ]
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => `${e.tagName} ${e.scrollWidth} > ${e.clientWidth}`),
      );
      expect(past, path).toEqual([]);
    }
  });
});

test("what search finds is on screen once opened", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`${BASE}/settings/account`);
  const field = page.locator('[data-sidebar] input[type="search"], [data-sidebar] input').first();
  for (const [word, anchor] of [
    ["头像", "avatar"],
    ["通知", "notifications"],
    ["代理地址", "proxy-address"],
    ["每位用户运行的终端数", "limit-terminals"],
    ["单条消息附件合计", "upload-total"],
    ["导入对话记录", "import-trace"],
    ["GitHub", "links"],
    ["更新日志", "release-notes"],
    ["允许 Chrome 扩展连接", "chrome-extension"],
    ["存储空间", "storage"],
    ["自定义主题", "customize"],
    // Behind a fold, which opens for it.
    ["工具短名", "tool-aliases"],
    ["短工具名", "tool-aliases"],
    ["中文字体", "cjk-font"],
    ["代码字体", "code-font"],
    ["终端主题", "terminal-theme"],
    ["主题包", "theme-packs"],
  ]) {
    await field.fill(word);
    await expect(
      page.locator(`nav a[href$="#${anchor}"], ul a[href$="#${anchor}"]`).first(),
    ).toBeVisible();
    await page.locator(`a[href$="#${anchor}"]`).first().click();
    const row = page.locator(`[data-settings-anchor="${anchor}"]`);
    await expect(row, word).toBeInViewport();
    await field.fill("");
  }
});

test("a storage cleanup is a page: linked to, left and come back to as it was", async ({
  page,
}) => {
  await page.goto(`${BASE}/settings/storage#storage`);
  const row = page
    .locator('[data-settings-anchor="all-chats"]')
    .getByRole("button", { name: /^(管理全部对话|Manage all chats)$/ });
  await row.scrollIntoViewIfNeeded();
  const frame = frameOf(page);
  const before = await frame.evaluate((e) => e.scrollTop);
  await row.click();
  await expect(page).toHaveURL(/\/settings\/storage\/storage\/all-chats$/);
  const days = page.locator(
    '[data-slot="storage-review"]:not(:is([inert], [data-leaving]) *) input[type="number"]',
  );
  await days.fill("12");
  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/storage#storage$/);
  await expect.poll(() => frame.evaluate((e) => e.scrollTop)).toBeGreaterThanOrEqual(before - 1);
  await page.goForward();
  await expect(days).toHaveValue("12");
  await page.reload();
  const back = page.locator('nav[data-slot="breadcrumb"] a');
  await expect(back).toHaveAttribute("href", "/settings/storage");
  expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(24);
});

test("Esc returns to where Settings was opened from, also after a reload", async ({ page }) => {
  await page.goto(`${BASE}/models`);
  await go(page, "/settings/general");
  await expect(titleOf(page)).toHaveText(/通用|General/);
  await page.reload();
  await expect(titleOf(page)).toHaveText(/通用|General/);
  await titleOf(page).click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/models$/);
});

test("every list has one kind of icon", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`${BASE}/settings/account`);
  let last = "";
  let marks = 0;
  for (const path of PAGES) {
    await go(page, `/settings/${path}`);
    if (last !== "") await expect(titleOf(page)).not.toHaveText(last);
    last = await titleOf(page).innerText();
    // Lists read from the server come after the page; a new account has nothing in some of them.
    await expect(frameOf(page).locator('[data-slot="skeleton"]')).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(await page.evaluate(mixedIconLists), path).toEqual([]);
    marks += await frameOf(page).locator('[data-slot="item-media"]').count();
  }
  // The pages were drawn when they were looked at.
  expect(marks).toBeGreaterThan(30);
});

/**
 * Notes, in every frame, each heading and row that has moved up or down since it was first seen, or
 * gone. Counted from the page's title: a notice over the whole app moves that along.
 */
function watchRows() {
  const NAMES = ["inset-group-label", "item-title", "fold-trigger"]
    .map((slot) => `[data-settings-page] [data-slot="${slot}"]`)
    .join(", ");
  const known = new Map();
  window.__rows = { seen: 0, faults: [] };
  const look = () => {
    const now = new Map();
    const title = document.querySelector("[data-settings-page] h1")?.getBoundingClientRect().top;
    for (const el of document.querySelectorAll(NAMES)) {
      if (!el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })) continue;
      const name = el.textContent.trim().slice(0, 40);
      let key = name;
      for (let n = 2; now.has(key); n += 1) key = `${name} (${n})`;
      now.set(key, el.getBoundingClientRect().top - (title ?? 0));
    }
    for (const [key, top] of known) {
      const next = now.get(key);
      if (next === undefined) window.__rows.faults.push(`${key} went away`);
      // Up to 2 px is the line of a font's sample, which is as tall as the face that draws it.
      else if (Math.abs(next - top) > 2)
        window.__rows.faults.push(`${key} moved by ${Math.round(next - top)}`);
      if (next === undefined) known.delete(key);
    }
    for (const [key, top] of now) known.set(key, top);
    window.__rows.seen = known.size;
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

for (const late of ["nothing", "the list of Projects"])
  test(`no row moves or goes away on a page opened by its address, with ${late} late`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    // In English, whose hints are the longer ones: a line that breaks once more moves the rows below.
    await setAccountPrefs(page.request, { lang: "en" });
    // Tall enough for every row, so what a page draws below is judged too.
    await page.setViewportSize({ width: 1280, height: 5000 });
    let release = () => undefined;
    let held = Promise.resolve();
    const socket = await watchSocket(page);
    socket.answerLate(
      (call) => call.method === "GET" && call.path.split("?")[0] === "/api/projects",
      () => held,
    );
    const open = async (path) => {
      await page.goto(`${BASE}/settings/${path}`);
      await expect(titleOf(page)).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
    };
    // A first visit fetches the fonts; from then on they are there when the page is drawn.
    for (const path of PAGES) await open(path);
    await page.addInitScript(watchRows);
    const faults = [];
    let judged = 0;
    for (const path of PAGES) {
      if (late !== "nothing") held = new Promise((resolve) => (release = resolve));
      await open(path);
      await page.waitForTimeout(700);
      release();
      await page.waitForTimeout(700);
      const rows = await page.evaluate(() => window.__rows);
      judged += rows.seen;
      faults.push(...rows.faults.map((fault) => `${path}: ${fault}`));
    }
    // The next spec on this server finds the account's language as it was.
    await setAccountPrefs(page.request, { lang: null });
    expect(faults).toEqual([]);
    // Some pages have no row here (no archived chats); the others have many.
    expect(judged).toBeGreaterThan(PAGES.length * 3);
  });
