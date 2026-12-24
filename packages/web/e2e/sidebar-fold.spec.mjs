/**
 * Folding the sidebar to its icons and back, sampled on every frame.
 *
 * - Given the desktop window on a page, when the sidebar folds, unfolds, and is turned back halfway
 *   in both directions, then the bar across the window's top stands still on every frame (within
 *   half a pixel): the sidebar's button, back, forward and search, the page's own actions and the
 *   panels' buttons. So do the icons of the sidebar's rows, which both states show: the Project or
 *   the organization, the navigation, the account. They are the same elements throughout.
 * - And the window's buttons, the page's title and its actions share one line, and the page's
 *   content starts right under it.
 * - And of the content card only the start edge moves: its top, its end and its bottom never do.
 * - And the page's surface comes up over the whole window with that edge, on every frame, and goes
 *   with it: hidden, the window is one surface, and open, a card on the chrome.
 * - And folded, what the card's edge said is still seen: a hairline under the bar while something is
 *   scrolled under it, the panels' lines from the icons out to the window's edges, and a page down to
 *   its bottom.
 * - And every control on screen can be pressed where it stands, in both states, from the frame in
 *   which the edge arrives; folded, a channel's unread count is a dot at its icon's corner.
 * - And a notice of the shell's stands under the row, whose title and actions stay on it.
 * - With every theme pack, at the default and at a dragged sidebar width, and at the smallest and
 *   the largest text; on a conversation, a page with a header, Settings and company mode; on macOS,
 *   on Windows (whose window buttons stand clear of the page's actions) and in a browser.
 * - And the sidebar's edge is dragged from either side of the card's visible edge, and its handle
 *   says the width one sees.
 * - And help, the archived chats and Settings are at the foot in both states: after the account's
 *   name, and folded over its picture.
 * - And the organization's row leaves a Project's name out before it is cut to a letter or two.
 * - And the focus in the sidebar waits on its button and comes back with it, and a channel that
 *   fails to load says so clear of the card's corners.
 * - Given reduced motion, the change is there on the next frame.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { allowCompanyMode, standInBridge } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
const P = "password123";
const THEMES = ["modern", "geek", "github", "doodle"];
/** Text sizes and the root font size each sets, in px. */
const SIZES = [
  ["m", 16],
  ["s", 15],
  ["xl", 20],
];
/** The most a shared icon may stand from where it was, in px. */
const STILL = 0.5;

test.use({ viewport: { width: 1280, height: 800 } });

/** Installs the recorder: what both states share, and a sample of it on every frame. */
function installRecorder() {
  const shell = () => document.querySelector(".ui-shell");
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  };
  const seen = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  /** The page's top bar that holds something, whoever draws it. */
  const bar = () =>
    [...document.querySelectorAll('[data-slot="page-bar-row"], [data-top-row]')].find(
      (el) => el.childElementCount > 0 && seen(el),
    );
  /** The drawing in a cell: the glyph, the picture, or the cell's own mark. */
  const drawing = (cell) => cell.querySelector("svg, img, [data-slot=avatar]") ?? cell;
  const icons = () => {
    const found = new Map();
    const add = (name, el) => el !== null && el !== undefined && seen(el) && found.set(el, name);
    for (const button of document.querySelectorAll('[data-slot="window-nav"] button'))
      add(`top row: ${button.getAttribute("aria-label")}`, drawing(button));
    for (const cell of document.querySelectorAll(
      '[data-slot="sidebar-container"] .sidebar-row-icon',
    ))
      add(`sidebar: ${cell.closest("a, button, .sidebar-search")?.textContent}`, drawing(cell));
    for (const control of bar()?.querySelectorAll(
      ':is([data-slot="chat-header-actions"], [data-slot="page-header-actions"]) :is(button, a)',
    ) ?? [])
      add(`page: ${control.getAttribute("aria-label") ?? control.textContent}`, drawing(control));
    for (const button of document.querySelectorAll(".panel-switches button"))
      add(`panel: ${button.getAttribute("aria-label")}`, drawing(button));
    return found;
  };
  window.__fold = {
    /** The icons a sample measures: none until `icons` has looked for them. */
    shared: [],
    icons: () => {
      window.__fold.shared = [...icons()];
      return window.__fold.shared.map(([, name]) => name);
    },
    /** Keeps the icons still shown now: those both states share. */
    share: () => {
      const now = icons();
      window.__fold.shared = window.__fold.shared.filter(([el]) => now.has(el));
      return window.__fold.shared.map(([, name]) => name);
    },
    toggle: () => document.querySelector('[data-slot="window-nav"] button').click(),
    folded: () => shell().dataset.sidebar === "collapsed",
    sample: () => {
      const card = document.querySelector(".shell-card");
      const ground = document.querySelector(".shell-ground");
      const nav = box(document.querySelector('[data-slot="window-nav"] button'));
      const top = bar();
      const title = top?.querySelector("h1, [data-slot=chat-header-title]");
      const content = [...document.querySelectorAll('[data-slot="page-bar"]')].filter(seen)[0];
      return {
        fold: Number.parseFloat(getComputedStyle(card).getPropertyValue("--fold")),
        card: box(card),
        /** The page's surface under everything: how much of it shows, and what it leaves uncovered. */
        surface: {
          shown: Number.parseFloat(getComputedStyle(ground).opacity),
          short: Math.max(
            box(ground).left,
            box(ground).top,
            innerWidth - box(ground).right,
            innerHeight - box(ground).bottom,
          ),
        },
        row: {
          center: (nav.top + nav.bottom) / 2,
          end: Math.max(
            ...[...document.querySelectorAll('[data-slot="window-nav"] button')].map(
              (b) => box(b).right,
            ),
          ),
        },
        /** How far the page reaches below the card on the way, where the chrome still shows. */
        past: [...document.querySelectorAll("[data-folding] .pk-page-frame")]
          .filter(seen)
          .map((el) => box(el).bottom - box(document.querySelector(".shell-card")).bottom),
        bar: top === undefined ? null : box(top),
        title: title === null || title === undefined ? null : box(title),
        /** The lines of text or controls that stand above the page's content. */
        contentTop: box(content.querySelector('[data-slot="page-bar-content"]')).top,
        /** The top of the first thing a framed page shows. */
        firstLine:
          [...content.querySelectorAll('[data-slot="page-frame-content"] > *')]
            .map(box)
            .find((r) => r.bottom > r.top)?.top ?? null,
        icons: window.__fold.shared.map(([el]) => (el.isConnected ? box(el) : null)),
      };
    },
    /** The buttons whose place answers for something else than what one sees there. */
    covered: () =>
      [
        ...document.querySelectorAll(
          ':is([data-slot="window-nav"], .panel-switches, [data-slot="sidebar-container"], [data-slot="page-bar-row"], [data-top-row]) :is(a, button)',
        ),
      ]
        .filter((el) => seen(el) && getComputedStyle(el).pointerEvents !== "none")
        .filter((el) => {
          const at = box(el);
          if (at.right - at.left < 8 || at.bottom > innerHeight) return false;
          // Past the column's edge it is cut off, and what one sees there is the page.
          const column = el.closest('[data-slot="sidebar-container"]');
          if (column !== null && at.left >= box(column).right) return false;
          const hit = document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
          return !el.contains(hit);
        })
        .map((el) => el.getAttribute("aria-label") ?? el.textContent),
    /** Presses the button, samples every frame until the fold rests, turning back at `turnAt`. */
    record: (turnAt) =>
      new Promise((resolve) => {
        const frames = [];
        let turned = turnAt === null;
        let still = 0;
        /** The state it comes to rest in: turned back, the one it starts from. */
        const end = turnAt === null ? !window.__fold.folded() : window.__fold.folded();
        window.__fold.toggle();
        const tick = () => {
          const frame = window.__fold.sample();
          const last = frames.at(-1);
          frames.push(frame);
          if (!turned && Math.abs(frame.fold - (window.__fold.folded() ? 1 : 0)) >= turnAt) {
            turned = true;
            window.__fold.toggle();
          }
          still = last !== undefined && last.fold === frame.fold ? still + 1 : 0;
          const there = window.__fold.folded() === end && frame.fold === (end ? 0 : 1);
          if (still > 8 && turned && there) resolve(frames);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  };
}

/** The most any shared icon stood from where it was at rest, by name, over the frames. */
function mostMoved(names, rest, frames) {
  const moved = {};
  for (const frame of frames)
    names.forEach((name, i) => {
      const at = frame.icons[i];
      const was = rest.icons[i];
      const by =
        at === null
          ? Infinity
          : Math.max(
              Math.abs(at.left - was.left),
              Math.abs(at.top - was.top),
              Math.abs(at.right - was.right),
              Math.abs(at.bottom - was.bottom),
            );
      moved[name] = Math.max(moved[name] ?? 0, by);
    });
  return moved;
}

/** Folds, unfolds and turns back, and holds every frame to the rules. Returns the most any moved. */
async function holdStill(page, { expected, title = true }) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__fold.icons());
  const open = await page.evaluate(() => window.__fold.record(null));
  const shared = await page.evaluate(() => window.__fold.share());
  for (const name of expected)
    expect(
      shared.some((s) => s.includes(name)),
      `shared icons hold ${name}: ${shared}`,
    ).toBe(true);
  // From here every recording holds the shared icons only.
  const folded = await page.evaluate(() => window.__fold.sample());
  expect(await page.evaluate(() => window.__fold.covered()), "pressable folded").toEqual([]);
  const unfold = await page.evaluate(() => window.__fold.record(null));
  const rest = await page.evaluate(() => window.__fold.sample());
  expect(await page.evaluate(() => window.__fold.covered()), "pressable open").toEqual([]);
  const fold = await page.evaluate(() => window.__fold.record(null));
  const foldBack = await page.evaluate(() => window.__fold.record(0.4));
  const unfoldBack = await page.evaluate(async () => {
    const frames = await window.__fold.record(null);
    return [...frames, ...(await window.__fold.record(0.4)), ...(await window.__fold.record(null))];
  });
  expect(open.length).toBeGreaterThan(5);

  const frames = [...unfold, ...fold, ...foldBack, ...unfoldBack, folded];
  const values = foldBack.map((f) => f.fold);
  expect(Math.max(...values), "the turned-back fold was on its way").toBeGreaterThan(0.3);
  expect(values.at(-1), "and went back").toBe(0);
  // It turned from where it was: no frame jumps to an end and starts again.
  const turn = values.indexOf(Math.max(...values));
  for (let i = turn; i < values.length - 1; i++)
    expect(values[i + 1]).toBeLessThanOrEqual(values[i] + 0.01);

  const moved = mostMoved(shared, rest, frames);
  for (const [name, by] of Object.entries(moved)) expect(by, name).toBeLessThanOrEqual(STILL);

  for (const frame of frames) {
    // One row: the page's title and actions are on the window's buttons' line, and the page starts
    // right under that row, at one height.
    if (frame.bar !== null) {
      expect(Math.abs((frame.bar.top + frame.bar.bottom) / 2 - frame.row.center)).toBeLessThan(1);
      expect(Math.abs(frame.contentTop - frame.bar.bottom)).toBeLessThan(1);
    }
    expect(Math.abs(frame.contentTop - rest.contentTop)).toBeLessThan(STILL);
    if (rest.firstLine !== null)
      expect(Math.abs(frame.firstLine - rest.firstLine)).toBeLessThan(STILL);
    if (title) {
      expect(frame.title.left).toBeGreaterThan(frame.row.end);
      expect(frame.title.left).toBeGreaterThan(frame.card.left);
      expect(frame.title.top).toBeGreaterThan(frame.row.center - 30);
      expect(frame.title.bottom).toBeLessThan(frame.contentTop + 1);
    }
    // The card: between its two places, its bottom and its end where they always are.
    expect(frame.card.left).toBeLessThanOrEqual(rest.card.left + STILL);
    expect(frame.card.left).toBeGreaterThanOrEqual(folded.card.left - STILL);
    expect(Math.abs(frame.card.top - rest.card.top)).toBeLessThan(STILL);
    expect(Math.abs(frame.card.right - rest.card.right)).toBeLessThan(STILL);
    expect(Math.abs(frame.card.bottom - rest.card.bottom)).toBeLessThan(STILL);
    // As much of the page's surface as the edge has come of its way, over the whole window.
    expect(Math.abs(frame.surface.shown - (1 - frame.fold))).toBeLessThan(0.02);
    expect(frame.surface.short).toBeLessThanOrEqual(0);
  }
  expect([rest.surface.shown, folded.surface.shown]).toEqual([0, 1]);
  // The card begins under the row.
  expect(Math.abs(rest.card.top - rest.contentTop)).toBeLessThan(1);
  return Math.max(...Object.values(moved));
}

/** The colours on screen at some points of the window, read off a picture of it. */
async function colours(page, points) {
  const picture = (await page.screenshot()).toString("base64");
  return page.evaluate(
    async ([picture, points]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${picture}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
      canvas.drawImage(image, 0, 0);
      const px = image.width / innerWidth;
      return points.map(([x, y]) => canvas.getImageData(x * px, y * px, 1, 1).data.join());
    },
    [picture, points],
  );
}

/** A user of its own, in Chinese, in one theme pack; the last browser choices apply on load. */
async function prepare(page, { platform = "darwin", theme = "modern", choices = {}, prefs = {} }) {
  if (platform !== null) await page.addInitScript(standInBridge, platform);
  await page.addInitScript(installRecorder);
  await page.addInitScript((stored) => {
    for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value);
  }, choices);
  await setAccountPrefs(page.request, {
    themeId: theme,
    initialPasswordBannerDismissed: true,
    ...prefs,
  });
}

/** The user's first Project, with a model that answers from the mock. */
async function project(page) {
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const id = projects[0].projectId;
  const put = await page.request.put(`${BASE}/api/projects/${id}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey: "sk-mock",
          baseUrl: process.env.MOCK_URL,
          contextWindow: 200000,
        },
      ],
    },
  });
  expect(put.ok()).toBe(true);
  return id;
}

/** One titled conversation in the user's first Project. */
async function conversation(page) {
  const id = await project(page);
  const made = await page.request.post(`${BASE}/api/projects/${id}/agents/default_agent/sessions`, {
    data: { provider: "custom", modelId: "claude-4-8" },
  });
  expect(made.ok()).toBe(true);
  const { session } = await made.json();
  await page.request.patch(`${BASE}/api/sessions/${session.sessionId}`, {
    data: { title: "Fold" },
  });
  return `/chat/${session.sessionId}`;
}

const WINDOW = ["top row: ", "后退", "前进", "搜索"];
const NAV = ["新建对话", "Agent", "应用中心"].map((name) => `sidebar: ${name}`);

for (const theme of THEMES) {
  test(`shared icons stand still on every frame of the fold: ${theme}`, async ({ page }) => {
    test.setTimeout(240_000);
    const user = `fold_${theme}`;
    await provisionAndLogin(page.request, user, P);
    await prepare(page, { theme });
    const chat = await conversation(page);
    let most = 0;
    for (const [size, rootPx] of SIZES)
      for (const width of [null, "410"]) {
        await setAccountPrefs(page.request, { textSize: size });
        await page.goto(`${BASE}${chat}`);
        await page.evaluate((width) => {
          localStorage.setItem("penguin.sidebarCollapsed", "0");
          if (width === null) localStorage.removeItem("penguin.sidebarWidth");
          else localStorage.setItem("penguin.sidebarWidth", width);
        }, width);
        await page.goto(`${BASE}${chat}`);
        await expect(page.locator("[data-session-toolbar] h1")).toBeVisible();
        await test.step(`text ${size}, sidebar ${width ?? "as it comes"}`, async () => {
          const root = await page.evaluate(() =>
            Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
          );
          expect(root).toBe(rootPx);
          const by = await holdStill(page, {
            expected: [...WINDOW, ...NAV, user, "panel: 下侧栏", "panel: 右侧栏"],
          });
          most = Math.max(most, by);
        });
      }
    test.info().annotations.push({ type: "most moved (px)", description: String(most) });
  });
}

test("a page with a header of its own keeps its title and actions on the window's row", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await provisionAndLogin(page.request, "fold_pages", P);
  await prepare(page, {});
  // The largest text too: the page then takes its narrow layout beside the open sidebar only.
  for (const size of ["m", "xl"]) {
    await setAccountPrefs(page.request, { textSize: size });
    await page.goto(`${BASE}/agents`);
    await expect(page.locator('[data-slot="page-bar-row"] h1')).toBeVisible();
    await expect(
      page.locator('[data-slot="page-frame-content"] [data-slot="item"]'),
    ).not.toHaveCount(0);
    await holdStill(page, { expected: [...WINDOW, ...NAV, "page: "] });
    // It ends folded, and the next load starts as this one did.
    await page.evaluate(() => localStorage.setItem("penguin.sidebarCollapsed", "0"));
  }
  // The page itself holds no second header.
  await expect(
    page.locator('[data-slot="page-bar-content"] [data-slot="page-header"]'),
  ).toHaveCount(0);
});

test("help, the archived chats and Settings are one press away at the foot, open and folded", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await provisionAndLogin(page.request, "fold_foot_with_a_long_name", P);
  await prepare(page, {});
  const foot = page.locator('[data-slot="sidebar-container"] [data-slot="sidebar-footer"]');
  const button = (name) => foot.locator(`button[aria-label="${name}"]:visible`);
  const box = async (locator) => (await locator.boundingBox()) ?? { x: 0, y: 0 };
  for (const size of ["m", "xl"]) {
    await setAccountPrefs(page.request, { textSize: size });
    await page.goto(`${BASE}/agents`);
    const account = foot.locator('button[aria-label^="fold_foot_with_a_long_name"]');
    await expect(account).toBeVisible();
    for (const folded of [false, true]) {
      if (folded) await page.evaluate(() => window.__fold.record(null));
      const picture = await box(account.locator('[data-slot="avatar"]'));
      const places = [];
      for (const name of ["帮助", "已归档对话", "设置"]) {
        await expect(button(name), `${name}, ${folded ? "folded" : "open"}`).toHaveCount(1);
        places.push(await box(button(name).locator("svg")));
      }
      const [help, archived, settings] = places;
      if (folded) {
        // Over the picture, on its line, in this order.
        for (const at of places)
          expect(Math.abs(at.x + at.width / 2 - picture.x - picture.width / 2)).toBeLessThan(1);
        expect(help.y).toBeLessThan(archived.y);
        expect(archived.y).toBeLessThan(settings.y);
        expect(settings.y + settings.height).toBeLessThan(picture.y);
      } else {
        // After the name, on its line, in this order.
        const row = await box(account);
        expect(row.x + row.width).toBeLessThan(help.x);
        expect(help.x).toBeLessThan(archived.x);
        expect(archived.x).toBeLessThan(settings.x);
        for (const at of places)
          expect(Math.abs(at.y + at.height / 2 - picture.y - picture.height / 2)).toBeLessThan(1);
      }
      expect(await page.evaluate(() => window.__fold.covered())).toEqual([]);
      await button("帮助").click();
      await expect(page.getByRole("menuitem", { name: "使用文档" })).toBeVisible();
      await page.keyboard.press("Escape");
    }
    await button("已归档对话").click();
    await expect(page).toHaveURL(/\/settings\/.*archived/);
    await page.goBack();
    await button("设置").click();
    await expect(page).toHaveURL(/\/settings/);
    await page.evaluate(() => localStorage.setItem("penguin.sidebarCollapsed", "0"));
  }
});

test("Settings keeps its rows where they are", async ({ page }) => {
  await provisionAndLogin(page.request, "fold_settings", P);
  await prepare(page, {});
  await page.goto(`${BASE}/settings/general`);
  await expect(page.locator('nav a[href="/settings/appearance"]')).toBeVisible();
  await holdStill(page, { expected: [...WINDOW, "返回应用", "账户", "外观"], title: false });
});

test("company mode keeps the organization, its pages, its channels and its desks", async ({
  page,
}) => {
  await allowCompanyMode();
  await provisionAndLogin(page.request, "fold_company", P);
  await prepare(page, { prefs: { workMode: "company" } });
  const id = await project(page);
  const made = await page.request.post(`${BASE}/api/projects/${id}/organizations`, {
    data: { orgId: "folding", name: "Folding", mission: "Fold" },
  });
  expect([200, 201, 409], await made.text()).toContain(made.status());
  await page.goto(`${BASE}/org`);
  await expect(page.locator('[data-slot="sidebar-container"] nav a').first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Folding CEO/ }).first()).toBeVisible();
  await holdStill(page, {
    expected: [...WINDOW, "Folding", "概览", "全员频道", "Folding CEO", "fold_company"],
  });
});

for (const [name, platform] of [
  ["Windows", "win32"],
  ["a browser", null],
]) {
  test(`the same holds in ${name}`, async ({ page }) => {
    await provisionAndLogin(page.request, `fold_${platform ?? "web"}`, P);
    await prepare(page, { platform });
    const chat = await conversation(page);
    await page.goto(`${BASE}${chat}`);
    await expect(page.locator("[data-session-toolbar] h1")).toBeVisible();
    await holdStill(page, { expected: ["top row: ", "搜索", ...NAV, "panel: 右侧栏"] });
    if (platform === null) return;
    // The window's buttons are on the row's end, clear of the page's actions in both states.
    const clear = () =>
      page.evaluate(() => {
        const actions = [...document.querySelectorAll(".panel-switches button")]
          .at(-1)
          .getBoundingClientRect();
        const buttons = document
          .querySelector('[data-slot="title-bar-controls"]')
          .getBoundingClientRect();
        return buttons.left - actions.right;
      });
    const folded = await clear();
    expect(folded).toBeGreaterThan(0);
    await page.evaluate(() => window.__fold.record(null));
    expect(await clear()).toBeCloseTo(folded, 0);
  });
}

test("an app's window stays in the card, beside the open sidebar and under the row", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "fold_app", P);
  await prepare(page, {});
  await page.goto(`${BASE}/apps?app=default_agent%2Fimages`);
  const frame = page.locator("[data-window] iframe");
  await expect(frame).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => window.__fold.icons());
  for (let state = 0; state < 2; state++) {
    const box = await frame.boundingBox();
    const place = await page.evaluate(() => window.__fold.sample());
    expect(box.x).toBeCloseTo(place.card.left, 0);
    expect(box.y).toBeCloseTo(place.contentTop, 0);
    expect(await page.evaluate(() => window.__fold.covered())).toEqual([]);
    await page.evaluate(() => window.__fold.record(null));
  }
});

for (const [name, platform] of [
  ["macOS", "darwin"],
  ["Windows", "win32"],
  ["Linux", "linux"],
]) {
  test(`a right dock's header is on the row, clear of the window's buttons, docked and grown: ${name}`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await provisionAndLogin(page.request, `fold_dock_${platform}`, P);
    await prepare(page, { platform });
    const chat = await conversation(page);
    await page.goto(`${BASE}${chat}`);
    await page.getByRole("button", { name: "右侧栏" }).click();
    const dock = page.locator('.pk-dock[data-side="right"]');
    await dock.getByRole("button", { name: "应用中心" }).first().click();
    const hide = page.getByTestId("dock-toggle-right");
    const controls = page.locator('[data-slot="title-bar-controls"]');
    /** The panel's button ends before the window's own; both on the row's line. */
    const clear = async () => {
      const [button, place] = [
        await hide.boundingBox(),
        await page.evaluate(() => window.__fold.sample()),
      ];
      if (platform !== "darwin")
        expect(button.x + button.width).toBeLessThan((await controls.boundingBox()).x);
      expect(Math.abs(button.y + button.height / 2 - place.row.center)).toBeLessThan(1);
      return button.x;
    };
    await expect(dock.getByRole("tab").first()).toBeVisible();
    await page.waitForTimeout(600);
    await page.evaluate(() => window.__fold.icons());
    const ends = [await clear()];
    await dock.getByRole("button", { name: "全屏", exact: true }).click();
    await expect(dock).toHaveAttribute("data-fullscreen", "full");
    for (let state = 0; state < 2; state++) {
      ends.push(await clear());
      const place = await page.evaluate(() => window.__fold.sample());
      const tab = await dock.getByRole("tab").first().boundingBox();
      const title = await page
        .locator('[data-pane="right"] [data-slot="page-header"] h1')
        .boundingBox();
      expect(tab.x).toBeGreaterThan(Math.max(place.row.end, place.card.left));
      expect(Math.abs(tab.y + tab.height / 2 - place.row.center)).toBeLessThan(1);
      // The page in it is the card's content: no second header slides under the first.
      expect(title.x).toBeGreaterThan(place.card.left);
      expect(title.x - place.card.left).toBeLessThan(200);
      expect(title.y).toBeGreaterThan(place.contentTop);
      expect((await dock.locator("[data-dock-content]").boundingBox()).x).toBeCloseTo(
        place.card.left,
        0,
      );
      await expect(page.locator("[data-session-toolbar] h1")).toBeHidden();
      await page.evaluate(() => window.__fold.record(null));
    }
    for (const x of ends) expect(x).toBeCloseTo(ends[0], 0);
  });
}

test("a full page has its title on the row, after the traffic lights", async ({ page }) => {
  await provisionAndLogin(page.request, "fold_full", P);
  await prepare(page, {});
  await page.goto(`${BASE}/apps`);
  await expect(page.locator(".shell-card")).toBeVisible();
  // As a page's full screen opens it (lib/page-workspace.tsx).
  await page.evaluate(() => {
    const state = { nativeAppFullScreen: "app:system_agent/usage", returnTo: "/apps" };
    history.pushState({ usr: state, key: "full", idx: history.state.idx + 1 }, "", "/usage");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.locator('.ui-shell[data-sidebar="none"]')).toBeVisible();
  const row = page.locator('[data-pane="full"] [data-slot="page-bar-row"]');
  const title = await row.getByRole("heading", { level: 1 }).boundingBox();
  const [box, card] = [await row.boundingBox(), await page.locator(".shell-card").boundingBox()];
  expect(title.x).toBeGreaterThan(68);
  expect(title.x).toBeLessThan(100);
  expect(Math.abs(title.y + title.height / 2 - box.y - box.height / 2)).toBeLessThan(1);
  expect(box.x).toBeCloseTo(card.x, 0);
});

test("with the sidebar folded a page runs to the window's bottom, with a hairline under the bar once it is scrolled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await provisionAndLogin(page.request, "fold_scroll", P);
  await prepare(page, {});
  await page.goto(`${BASE}/models`);
  const frame = page.locator(".pk-page-frame:visible");
  await expect(frame.locator("button").first()).toBeVisible();
  await page.waitForTimeout(600);
  // Long enough to scroll, whatever the page holds here.
  await frame.evaluate((el) => {
    const more = document.createElement("div");
    more.style.height = "900px";
    el.firstElementChild.append(more);
  });
  const row = await page.evaluate(() => window.__fold.sample().contentTop);
  /** The line's pixel where the page begins beside the icons, under the open sidebar, and one above it. */
  const line = async () => {
    const [on, over] = await colours(page, [
      [60, row - 0.5],
      [60, row - 8],
    ]);
    return on !== over;
  };
  const top = () =>
    frame.evaluate((el) => {
      const first = el.firstElementChild.getBoundingClientRect().top;
      return [
        first,
        el.scrollTop,
        el.scrollHeight - el.clientHeight,
        el.getBoundingClientRect().bottom,
      ];
    });
  const open = await top();
  const hiding = await page.evaluate(() => window.__fold.record(null));
  expect(hiding.some((frame) => frame.past.length > 0)).toBe(true);
  expect(Math.max(...hiding.flatMap((frame) => frame.past))).toBeLessThanOrEqual(0.5);
  const hidden = await top();
  expect(hidden.slice(0, 3)).toEqual(open.slice(0, 3));
  expect(hidden[3]).toBe(420);
  expect(open[3]).toBeLessThan(420);
  expect(await line(), "at the top").toBe(false);
  await frame.evaluate((el) => el.scrollTo(0, 1e6));
  await page.waitForTimeout(400);
  expect(await line(), "scrolled").toBe(true);
  const end = await top();
  await page.evaluate(() => window.__fold.record(null));
  // Nothing moves at the end of the scroll either, and beside the open sidebar the card's edge is
  // the only line.
  expect((await top()).slice(0, 3)).toEqual(end.slice(0, 3));
  expect(await line(), "open").toBe(false);
  // Back in the hidden state, a page that has become too short to scroll has nothing under the bar.
  await page.evaluate(() => window.__fold.record(null));
  expect(await line(), "hidden again").toBe(true);
  await frame.evaluate((el) => el.firstElementChild.lastElementChild.remove());
  await frame.evaluate((el) => el.firstElementChild.style.setProperty("display", "none"));
  await page.waitForTimeout(400);
  expect(await line(), "too short to scroll").toBe(false);
});

test("Trace's own header stays at the bar's edge as its panel scrolls, beside the sidebar and without it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 620 });
  await provisionAndLogin(page.request, "fold_trace_head", P);
  await prepare(page, {});
  const chat = await conversation(page);
  // Its header needs a run to show.
  const session = `${BASE}/api/sessions/${chat.split("/").pop()}`;
  const sent = await page.request.post(`${session}/tasks`, {
    data: { input: [{ type: "text", text: "Hello" }] },
  });
  expect(sent.ok(), await sent.text()).toBe(true);
  await expect
    .poll(async () => {
      const { session: now } = await (await page.request.get(session)).json();
      return now.status === "idle" && now.hasTrace;
    })
    .toBe(true);
  await page.goto(`${BASE}${chat}`);
  await page.getByTestId("dock-toggle-right").click();
  const dock = page.locator('.pk-dock[data-side="right"]');
  await dock.getByRole("button", { name: /Trace/ }).click();
  const head = dock.locator('[data-dock-panel] [data-slot="toolbar"]:visible').first();
  await expect(head).toBeVisible();
  for (const state of ["open", "hidden"]) {
    const off = await head.evaluate((bar) => {
      let box = bar.parentElement;
      while (!/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
      const more = document.createElement("div");
      more.style.cssText = "height: 1200px; flex: none";
      bar.parentElement.append(more);
      box.scrollTo(0, 300);
      const by = [box.scrollTop, bar.getBoundingClientRect().top - box.getBoundingClientRect().top];
      more.remove();
      return by;
    });
    expect(off[0], state).toBeGreaterThan(200);
    expect(Math.abs(off[1]), state).toBeLessThan(1);
    await page.evaluate(() => window.__fold.record(null));
  }
});

test("a panel's scroller under the bar draws the hairline too, and only while it is shown", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await provisionAndLogin(page.request, "fold_panel_line", P);
  await prepare(page, { choices: { "penguin.sidebarCollapsed": "1" } });
  const chat = await conversation(page);
  await page.goto(`${BASE}${chat}`);
  await page.getByTestId("dock-toggle-right").click();
  const dock = page.locator('.pk-dock[data-side="right"]');
  await dock.getByRole("button", { name: "定时任务" }).click();
  await expect(dock.getByRole("tab", { name: "定时任务" })).toBeVisible();
  await page.waitForTimeout(800);
  const row = await page.evaluate(() => window.__fold.sample().contentTop);
  const line = async () => {
    await page.waitForTimeout(400);
    const [on, over] = await colours(page, [
      [60, row - 0.5],
      [60, row - 8],
    ]);
    return on !== over;
  };
  expect(await line(), "at the top").toBe(false);
  // Whatever scrolls at the bar's edge there, by where it stands.
  await dock.evaluate((el, row) => {
    const scroller = [...el.querySelectorAll("[data-dock-panel] *")].find(
      (box) =>
        /auto|scroll/.test(getComputedStyle(box).overflowY) &&
        Math.abs(box.getBoundingClientRect().top - row) < 2,
    );
    const more = document.createElement("div");
    more.style.cssText = "height: 900px; flex: none";
    scroller.append(more);
    scroller.scrollTo(0, 40);
  }, row);
  expect(await line(), "scrolled").toBe(true);
  await page.getByTestId("dock-toggle-right").click();
  await page.waitForTimeout(600);
  expect(await line(), "closed").toBe(false);
});

test("with the sidebar folded the panels' lines run from its icons to the window's edges", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "fold_lines", P);
  await prepare(page, {});
  const chat = await conversation(page);
  await page.goto(`${BASE}${chat}`);
  await page.getByTestId("dock-toggle-bottom").click();
  await page.waitForTimeout(800);
  const at = (side) =>
    page
      .locator(`.pk-dock[data-side="${side}"]`)
      .evaluate((el) => [el.getBoundingClientRect().left, el.getBoundingClientRect().top]);
  /** Whether a line is there at the first point and not at the second. */
  const drawn = async (on, beside) => {
    const [a, b] = await colours(page, [on, beside]);
    return a !== b;
  };
  const [, bottom] = await at("bottom");
  const sides = async () => [
    await drawn([60, bottom + 0.5], [60, bottom - 6]),
    await drawn([1278, bottom + 0.5], [1278, bottom - 6]),
  ];
  expect(await sides(), "open").toEqual([false, false]);
  await page.evaluate(() => window.__fold.record(null));
  expect(await sides(), "hidden").toEqual([true, true]);
  expect((await at("bottom"))[1]).toBe(bottom);
  await page.getByTestId("dock-toggle-right").click();
  await page.waitForTimeout(800);
  const [right] = await at("right");
  const foot = () => drawn([right + 0.5, 798], [right - 6, 798]);
  expect(await foot(), "hidden").toBe(true);
  await page.evaluate(() => window.__fold.record(null));
  const [beside] = await at("right");
  expect(await drawn([beside + 0.5, 798], [beside - 6, 798]), "open").toBe(false);
});

test("a notice stands under the row, and the page's title and actions stay on it", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "fold_notice", P);
  await prepare(page, { prefs: { initialPasswordBannerDismissed: false } });
  // The notice of an account still on its first password.
  await page.route("**/api/me", async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    if (me.user) me.user.passwordIsInitial = true;
    await route.fulfill({ response, json: me });
  });
  const chat = await conversation(page);
  for (const path of [chat, "/agents"]) {
    await page.goto(`${BASE}${path}`);
    const title = page.locator(
      ':is([data-slot="page-bar-row"], [data-session-toolbar]) h1:visible',
    );
    await expect(title).toBeVisible();
    await expect(page.locator("[data-shell-notices] [data-banner]")).toBeVisible();
    const places = () =>
      page.evaluate(() => {
        const at = (selector) =>
          [...document.querySelectorAll(selector)]
            .map((el) => el.getBoundingClientRect())
            .find((r) => r.height > 0);
        const middle = (r) => (r.top + r.bottom) / 2;
        const row = at('[data-slot="window-nav"] button');
        const title = at(':is([data-slot="page-bar-row"], [data-session-toolbar]) h1');
        const notice = at("[data-shell-notices]");
        return { off: Math.abs(middle(title) - middle(row)), under: notice.top - title.bottom };
      });
    for (let state = 0; state < 2; state++) {
      const { off, under } = await places();
      expect(off, `${path}: the title is on the row`).toBeLessThan(1);
      expect(under, `${path}: the notice is under it`).toBeGreaterThan(0);
      await page.evaluate(() => window.__fold.icons());
      await page.evaluate(() => window.__fold.record(null));
    }
  }
});

test("the sidebar's edge is taken from both sides of the line one sees", async ({ page }) => {
  await provisionAndLogin(page.request, "fold_edge", P);
  await prepare(page, {});
  await page.goto(`${BASE}/agents`);
  await expect(page.locator('[data-slot="page-bar-row"] h1')).toBeVisible();
  const edge = () => page.locator(".shell-card").evaluate((el) => el.getBoundingClientRect().left);
  const handle = await page.locator('[data-slot="sidebar-resize-handle"]').boundingBox();
  expect(Math.abs(handle.x + handle.width / 2 - (await edge()))).toBeLessThan(STILL);
  for (const side of [-3, 3]) {
    const from = await edge();
    await page.mouse.move(from + side, 400);
    await page.mouse.down();
    await page.mouse.move(from + side + 30, 400, { steps: 5 });
    await page.mouse.up();
    // The edge goes to the pointer, so it lands within the handle's own width.
    await expect.poll(edge, `taken ${side} px beside the edge`).toBeGreaterThan(from + 20);
  }
});

test("the sidebar's handle says and steps the width one sees", async ({ page }) => {
  await provisionAndLogin(page.request, "fold_edge_keys", P);
  await prepare(page, {});
  await page.goto(`${BASE}/agents`);
  const handle = page.locator('[data-slot="sidebar-resize-handle"]');
  await handle.focus();
  const width = Number(await handle.getAttribute("aria-valuenow"));
  const box = await page.locator('[data-slot="sidebar-container"]').boundingBox();
  expect(Math.abs(box.width - width)).toBeLessThan(STILL);
  await page.keyboard.press("ArrowRight");
  await expect(handle).toHaveAttribute("aria-valuenow", String(width + 16));
});

test("a press goes to what is seen as soon as the card is there, not to the other state", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "fold_press", P);
  await prepare(page, {});
  await page.goto(`${BASE}/agents`);
  await expect(page.getByRole("button", { name: "新建工作区" })).toBeVisible();
  for (const state of ["folded", "open"]) {
    const arrived = await page.evaluate(
      (end) =>
        new Promise((resolve) => {
          window.__fold.icons();
          window.__fold.toggle();
          const tick = () => {
            if (window.__fold.sample().fold !== end) return void requestAnimationFrame(tick);
            const running = document.querySelector(".ui-shell").hasAttribute("data-folding");
            resolve({ running, covered: window.__fold.covered() });
          };
          requestAnimationFrame(tick);
        }),
      state === "open" ? 1 : 0,
    );
    // The fold is not yet over, so what the other state shows is still in the page.
    expect(arrived, state).toEqual({ running: true, covered: [] });
    await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);
  }
});

test("the row that has the focus keeps it as the sidebar folds and unfolds", async ({ page }) => {
  await provisionAndLogin(page.request, "fold_focus", P);
  await prepare(page, {});
  await page.goto(`${BASE}/agents`);
  const rows = page.locator('[data-slot="sidebar-container"] .sidebar-row');
  await expect(rows.last()).toContainText("fold_focus");
  for (let i = 0; i < (await rows.count()); i += 1) {
    const row = rows.nth(i);
    if (!(await row.isVisible())) continue;
    await row.focus();
    await row.evaluate((el) => (el.dataset.held = ""));
    for (const state of ["collapsed", "expanded"]) {
      // As the keyboard shortcut does: the focus stays where it is.
      await page.evaluate(() => document.querySelector('[data-slot="window-nav"] button').click());
      // At rest: while the fold runs, the rows of the other state are in the page as well.
      await expect(
        page.locator(`.ui-shell[data-sidebar="${state}"]:not([data-folding])`),
      ).toBeVisible();
      const held = await page.evaluate(() => document.activeElement?.dataset.held);
      expect(held, `row ${i}, ${state}`).toBe("");
    }
    await row.evaluate((el) => delete el.dataset.held);
  }
});

test("the focus on a button of the sidebar's foot is on the same button folded and open", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "fold_focus_foot", P);
  await prepare(page, {});
  await page.goto(`${BASE}/agents`);
  const foot = page.locator('[data-slot="sidebar-container"] [data-slot="sidebar-footer"]');
  const fold = async (state) => {
    await page.evaluate(() => document.querySelector('[data-slot="window-nav"] button').click());
    await expect(
      page.locator(`.ui-shell[data-sidebar="${state}"]:not([data-folding])`),
    ).toBeVisible();
  };
  for (const name of ["帮助", "已归档对话", "设置"]) {
    const button = foot.locator(`button[aria-label="${name}"]:visible`);
    // From the open sidebar, and from the folded one.
    for (const from of ["expanded", "collapsed"]) {
      if (from === "collapsed") await fold("collapsed");
      await button.focus();
      for (const state of from === "expanded" ? ["collapsed", "expanded"] : ["expanded"]) {
        await fold(state);
        await expect(button, `${name}, ${state}`).toBeFocused();
      }
    }
  }
});

test("the focus on a conversation comes back to it, and not to one that is gone", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "fold_focus_list", P);
  await prepare(page, {});
  const id = await project(page);
  const make = async () => {
    const made = await page.request.post(
      `${BASE}/api/projects/${id}/agents/default_agent/sessions`,
      { data: { provider: "custom", modelId: "claude-4-8" } },
    );
    expect([200, 201], await made.text()).toContain(made.status());
    return (await made.json()).session;
  };
  await make();
  const session = await make();
  await page.goto(`${BASE}/agents`);
  const row = page.locator(
    `[data-slot="sidebar-container"] button[data-session-id="${session.sessionId}"]`,
  );
  await row.focus();
  const fold = async (state) => {
    // As the keyboard shortcut does: the button is not pressed, so it does not take the focus.
    await page.evaluate(() => document.querySelector('[data-slot="window-nav"] button').click());
    await expect(
      page.locator(`.ui-shell[data-sidebar="${state}"]:not([data-folding])`),
    ).toBeVisible();
  };
  await fold("collapsed");
  await expect(page.locator("[data-sidebar-toggle]")).toBeFocused();
  await fold("expanded");
  await expect(row).toBeFocused();

  // Deleted elsewhere while the sidebar is hidden: the focus stays on the button.
  await fold("collapsed");
  const deleted = await page.request.delete(`${BASE}/api/sessions/${session.sessionId}`);
  await expect(deleted).toBeOK();
  await expect(
    page.locator(`button[data-session-id="${session.sessionId}"]:not([data-gone] *)`),
  ).toHaveCount(0);
  await expect(page.locator("[data-sidebar-toggle]")).toBeFocused();
  await fold("expanded");
  await expect(page.locator("[data-sidebar-toggle]")).toBeFocused();
});

test("a folded channel shows that messages wait beside its icon, which stays whole", async ({
  page,
}) => {
  await allowCompanyMode();
  await provisionAndLogin(page.request, "fold_unread", P);
  await prepare(page, { prefs: { workMode: "company" } });
  const id = await project(page);
  const made = await page.request.post(`${BASE}/api/projects/${id}/organizations`, {
    data: { orgId: "folding", name: "Folding", mission: "Fold" },
  });
  expect([200, 201, 409], await made.text()).toContain(made.status());
  const channels = `/api/projects/${id}/organizations/folding/channels`;
  const { channels: listed } = await (await page.request.get(`${BASE}${channels}`)).json();
  const socket = await watchSocket(page);
  socket.answer("GET", channels, {
    status: 200,
    body: { channels: listed.map((channel) => ({ ...channel, unread: 3 })) },
  });
  await page.goto(`${BASE}/org`);
  const row = page.getByRole("link", { name: /^全员频道/ }).first();
  const count = row.locator("xpath=..").locator('[data-sidebar="menu-badge"]');
  await expect(count).toHaveText("3");
  await expect(row).toHaveAccessibleName(/3/);
  await page.locator("[data-sidebar-toggle]").click();
  await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);
  const seen = await row.evaluate((el) => {
    const shown = (part) =>
      part.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const icon = el.querySelector(".sidebar-row-icon");
    const drawing = icon.querySelector("svg").getBoundingClientRect();
    const dot = [...icon.querySelectorAll("[data-corner-dot]")].filter(shown).at(-1);
    const box = dot?.getBoundingClientRect();
    const row = el.getBoundingClientRect();
    const radius = parseFloat(getComputedStyle(el).borderTopRightRadius);
    return {
      count: shown(el.parentElement.querySelector('[data-sidebar="menu-badge"]')),
      dot: box?.width,
      // How much of it lies over the icon's box, whose drawing starts a little further in.
      over:
        box &&
        (Math.max(0, drawing.right - box.left) * Math.max(0, box.bottom - drawing.top)) /
          (box.width * box.height),
      // How far it reaches past the row's rounded corner, which would cut it.
      cut:
        box &&
        Math.hypot(
          Math.max(0, radius - (row.right - (box.left + box.right) / 2)),
          Math.max(0, radius - ((box.top + box.bottom) / 2 - row.top)),
        ) +
          box.width / 2 -
          radius,
    };
  });
  expect(seen.count).toBe(false);
  expect(seen.dot).toBeGreaterThan(4);
  expect(seen.over).toBeLessThan(0.3);
  expect(seen.cut).toBeLessThan(0);
  await expect(row).toHaveAccessibleName(/3/);
  // Said where it is, so the sidebar's button does not say it again.
  await expect(page.locator("[data-sidebar-toggle] [data-corner-dot]")).toHaveCount(0);
  // What the dot means is in words, for the eye too.
  await row.hover();
  await expect(page.locator('[data-slot="tooltip-content"]:visible')).toHaveText(
    /全员频道 · 3 条未读/,
  );
});

test("the organization's row leaves out a Project's name that would be cut to a letter or two", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await allowCompanyMode();
  await provisionAndLogin(page.request, "fold_project_name", P);
  await prepare(page, { prefs: { workMode: "company" } });
  const id = await project(page);
  const made = await page.request.post(`${BASE}/api/projects/${id}/organizations`, {
    data: { orgId: "marketplace", name: "Plugin Marketplace", mission: "Fold" },
  });
  expect([200, 201, 409], await made.text()).toContain(made.status());
  // Messages wait in its channel, so their count stands in the row as well.
  const path = `/api/projects/${id}/organizations/marketplace/channels`;
  const { channels } = await (await page.request.get(`${BASE}${path}`)).json();
  const body = { channels: channels.map((channel) => ({ ...channel, unread: 3 })) };
  (await watchSocket(page)).answer("GET", path, { status: 200, body });
  await page.goto(`${BASE}/org`);
  const row = page.locator('[data-slot="sidebar-container"] .sidebar-row').first();
  /** What the row shows of a text: its width on screen and the width it would like. */
  const shown = (text) =>
    row.evaluate((el, text) => {
      const find = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (find.nextNode() && find.currentNode.data !== text);
      const cut = find.currentNode.parentElement;
      const box = cut.getBoundingClientRect();
      const inRow = box.top < el.getBoundingClientRect().bottom - 1;
      return { width: inRow ? box.width : 0, whole: cut.scrollWidth, x: box.x, end: box.right };
    }, text);
  for (const [lang, state] of [
    ["zh", "运行中"],
    ["en", "Running"],
  ]) {
    await setAccountPrefs(page.request, { lang });
    for (const name of ["App", "发布流程与插件市场", "Release pipeline and plugins"]) {
      const renamed = await page.request.patch(`${BASE}/api/projects/${id}`, { data: { name } });
      expect(renamed.ok(), await renamed.text()).toBe(true);
      // The narrowest a reader can drag it, the theme's own, and the widest.
      const cases = { narrowest: "232", default: null, widest: "480" };
      for (const [at, width] of Object.entries(cases)) {
        await page.evaluate((width) => {
          if (width === null) localStorage.removeItem("penguin.sidebarWidth");
          else localStorage.setItem("penguin.sidebarWidth", width);
        }, width);
        await page.reload();
        await expect(row).toContainText(name);
        await expect(row.getByText("3", { exact: true })).toBeVisible();
        const what = `${lang}, ${name}, ${at}`;
        const [project, organization, pill, count] = [
          await shown(name),
          await shown("Plugin Marketplace"),
          await shown(state),
          await shown("3"),
        ];
        // Some four letters of it, the whole of a shorter one, or nothing.
        if (project.width > 0)
          expect(project.width, what).toBeGreaterThan(Math.min(47, project.whole - 1));
        // Nothing of it beside a name that is cut: the name has the room.
        if (organization.width < organization.whole - 1) expect(project.width, what).toBe(0);
        if (at === "widest") expect(project.width, what).toBeGreaterThan(47 * (name !== "App"));
        expect(pill.width, what).toBeGreaterThan(pill.whole - 1);
        expect(count.x - pill.end, what).toBeGreaterThan(4);
        await expect(row).toHaveAccessibleName(new RegExp(name));
      }
    }
  }
});

test("in a low window a company's lists take the room of the foot's icons", async ({ page }) => {
  await allowCompanyMode();
  await provisionAndLogin(page.request, "fold_low", P);
  await prepare(page, { prefs: { workMode: "company" } });
  const id = await project(page);
  const made = await page.request.post(`${BASE}/api/projects/${id}/organizations`, {
    data: { orgId: "folding", name: "Folding", mission: "Fold" },
  });
  expect([200, 201, 409], await made.text()).toContain(made.status());
  const icons = page.locator(".sidebar-foot-rail");
  for (const size of ["m", "xl"]) {
    await setAccountPrefs(page.request, { textSize: size });
    await page.setViewportSize({ width: 1280, height: 480 });
    await page.goto(`${BASE}/org`);
    const channel = page.locator(".main-lists .sidebar-row").first();
    await expect(channel).toBeVisible();
    if ((await page.locator('.ui-shell[data-sidebar="collapsed"]').count()) === 0)
      await page.locator('[data-slot="window-nav"] button').first().click();
    await expect(page.locator('.ui-shell[data-sidebar="collapsed"]')).toHaveCount(1);
    await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);
    await expect(icons, size).toBeHidden();
    const [list, row, account] = await Promise.all(
      [page.locator(".main-lists"), channel, page.locator(".sidebar-foot > .sidebar-row")].map(
        (part) => part.boundingBox(),
      ),
    );
    expect(list.height, size).toBeGreaterThan(row.height * 2.5);
    expect(list.y + list.height, size).toBeLessThanOrEqual(account.y + 1);
    // What the icons open is in the account's menu.
    await page.locator(".sidebar-foot > .sidebar-row").click();
    for (const name of ["帮助", "已归档对话", "设置"])
      await expect(page.getByRole("menuitem", { name }).first(), size).toBeVisible();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(icons, size).toBeVisible();
    // Outside a company the column has the room for them.
    await page.setViewportSize({ width: 1280, height: 480 });
    await setAccountPrefs(page.request, { textSize: size, workMode: "dev" });
    await page.goto(`${BASE}/apps`);
    await expect(page.locator(".main-lists")).toBeAttached();
    await expect(icons, size).toBeVisible();
    await setAccountPrefs(page.request, { textSize: size, workMode: "company" });
  }
});

test("a channel that does not load says so clear of the card's corners", async ({ page }) => {
  await allowCompanyMode();
  await provisionAndLogin(page.request, "fold_failed", P);
  await prepare(page, { prefs: { workMode: "company" } });
  const id = await project(page);
  const made = await page.request.post(`${BASE}/api/projects/${id}/organizations`, {
    data: { orgId: "folding", name: "Folding", mission: "Fold" },
  });
  expect([200, 201, 409], await made.text()).toContain(made.status());
  const socket = await watchSocket(page);
  for (const what of ["", "/messages"])
    socket.answer(
      "GET",
      `/api/projects/${id}/organizations/folding/channels/default_channel${what}`,
      { status: 500, body: { error: { code: "internal", message: "broken" } } },
    );
  await page.goto(`${BASE}/org`);
  await page
    .getByRole("link", { name: /^全员频道/ })
    .first()
    .click();
  const notice = page.locator('[data-slot="page-bar"] [data-slot="alert"]').first();
  await expect(notice).toBeVisible();
  for (const state of ["expanded", "collapsed"]) {
    if (state === "collapsed")
      await page.locator('[data-slot="window-nav"] button').first().click();
    await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);
    const card = await page.locator(".shell-card").boundingBox();
    const box = await notice.boundingBox();
    expect(box.x - card.x, state).toBeGreaterThan(8);
    expect(card.x + card.width - box.x - box.width, state).toBeGreaterThan(8);
    expect(box.y - card.y, state).toBeGreaterThan(8);
  }
});

test("reduced motion folds at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await provisionAndLogin(page.request, "fold_reduced", P);
  await prepare(page, {});
  await page.goto(`${BASE}/agents`);
  await expect(page.locator('[data-slot="page-bar-row"] h1')).toBeVisible();
  await page.evaluate(() => window.__fold.icons());
  const frames = await page.evaluate(() => window.__fold.record(null));
  expect(frames[1].fold).toBe(0);
  expect(await page.locator("[data-folding]").count()).toBe(0);
});
