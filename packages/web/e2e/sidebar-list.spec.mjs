/**
 * The conversation list under the pointer and at every size.
 *
 * Seeded: a folder of 70 conversations whose oldest is titled "Harbour lights", so no first page
 * holds it, and two folders of three, one of them with a conversation the command line opened (it
 * wears its source as its mark).
 *
 * - The pointer passing over a row, a folder and the list's heading moves nothing.
 * - A row's "more" button leaves with the pointer, though its menu left the focus on it; the
 *   keyboard still brings it.
 * - The heading's icons stand over the rows' marks and more buttons, at the ordinary text size and the
 *   largest, and every icon grows with the text; what opens a folder starts where titles start.
 * - A folder's path is read beside the sidebar, over no row, and breaks at its separators.
 * - One click shows a long folder whole, each row in its place from the first frame.
 * - What is clicked to close a folder, or to put its rows away again, stays under the pointer, on every
 *   frame, wherever the list is scrolled to; a second click there opens the folder again.
 * - A conversation that rises past what is on screen moves none of it, on any frame.
 * - The search finds a conversation the list never loaded, and says so when there is none.
 * - A conversation that finishes while the reader is elsewhere goes from the turning ring to a
 *   message mark with a name and a heavier title, both gone once it is opened; its row never moves.
 * - No row changes its place for a start, and none moves at all while the pointer is on the list: with
 *   the folders or the Agents as groups, during a drag, and with a modifier key pressed.
 * - The phone's drawer opens without a hint over the rows.
 * - Under a finger, on a phone and on a tablet, every row and button of the list is 40 px, none over
 *   another, and a row's menu button shows without a hover.
 * - A conversation keeps its place while it runs, and no row changes place under the pointer: what
 *   has risen or come meanwhile shows once the pointer has left the sidebar, and what was archived
 *   elsewhere goes then. The search finds a conversation that still waits.
 * - A row that rises from the top of a scrolled list leaves the others where they are.
 * - In the middle of a long list, a conversation that comes or goes above it moves nothing on
 *   screen; at the top, the folder that stood just under the view glides into it.
 * - A conversation that leaves from under the folder's pinned name moves nothing on screen, nor do
 *   two; what has to move, at the top or at the end of the list, glides there and nowhere else.
 * - The row that shows the rest of a folder glides with it, fades where it stood once nothing is
 *   left to show, and hands the keyboard's focus on to a row that stays.
 * - Under the manual order a conversation and a folder are dragged to another place: the picture is
 *   the row alone, the others make room, the drop moves nothing more, and the order is kept.
 * - A conversation opened from elsewhere shows its row, as its folder opens or in one step without
 *   motion, whatever stands below that folder.
 */
import { test, expect, request } from "@playwright/test";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
// One user per worker process: a failed test restarts the worker, which seeds again.
const U = `sidebarlist${process.pid}`;
const P = "password123";
const MANY = 70;
/** How many of a folder's conversations show before it is opened whole. */
const FIRST_PAGE = 10;
const OLDEST = "Harbour lights";
const FINISHES = "The one that finishes";
/** Set as the data is made: the conversation the run belongs to, the oldest one, two of the folders. */
let run = null;
let oldest = null;
let many = null;
let few = null;
/** Makes one conversation in a folder. */
let create = null;
let ctx = null;
const LONG = "a-folder-with-a-rather-long-name-that-the-column-cannot-show-whole";

/** The user's Project, able to run on the mock. */
async function projectOf(who) {
  const { projects } = await (await who.get(`${BASE}/api/projects`)).json();
  const projectId = projects[0].projectId;
  const put = await who.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey: "sk-mock",
          baseUrl: MOCK,
          contextWindow: 200000,
        },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  return projectId;
}

test.beforeAll(async () => {
  test.setTimeout(240_000);
  ctx = await request.newContext();
  await provisionAndLogin(ctx, U, P);
  const projectId = await projectOf(ctx);
  // Real directories: a Workspace is validated by realpath and must exist.
  const root = await mkdtemp(join(tmpdir(), "penguin-list-"));
  const folder = async (name) => {
    const dir = join(root, name);
    await mkdir(dir);
    return dir;
  };
  create = async (workspace, data = {}) => {
    const res = await ctx.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { workspace, ...data },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    return (await res.json()).session.sessionId;
  };
  many = await folder("many");
  oldest = await create(many);
  const renamed = await ctx.patch(`${BASE}/api/sessions/${oldest}`, { data: { title: OLDEST } });
  expect(renamed.ok(), "rename").toBeTruthy();
  // Only the oldest has to come first.
  for (let left = MANY - 1; left > 0; left -= 10)
    await Promise.all(Array.from({ length: Math.min(10, left) }, () => create(many)));
  for (const name of ["few", LONG]) {
    const dir = await folder(name);
    for (let i = 0; i < 2; i++) await create(dir);
    // A CLI conversation is archived until kept: unarchiving puts it in the sidebar.
    const third = await create(dir, name === LONG ? { source: "cli" } : {});
    const change = name === LONG ? { archived: false } : { title: FINISHES };
    const changed = await ctx.patch(`${BASE}/api/sessions/${third}`, { data: change });
    expect(changed.ok(), "keep or rename").toBeTruthy();
    if (name === "few") [run, few] = [third, dir];
  }
});
test.afterAll(() => ctx?.dispose());

const sidebarOf = (page) => page.getByRole("complementary");
const rowsOf = (page) => sidebarOf(page).locator('[data-testid="session-row"]');

async function openList(page, prefs = {}) {
  await login(page.request, U, P);
  await setAccountPrefs(page.request, { lang: "zh", textSize: "m", ...prefs });
  await page.goto(`${BASE}/chat`);
  // Each folder's first page, the short ones whole.
  await expect(rowsOf(page)).toHaveCount(FIRST_PAGE + 6);
  // The rows' entrance is over once nothing in the column animates.
  await page.waitForFunction(() =>
    document
      .querySelector('[data-sidebar="content"]')
      ?.getAnimations({ subtree: true })
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );
}

/** Where everything that shows in the list stands, by its order in the page. */
const places = (page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '[data-sidebar="content"] :is(li, [data-session-group-head], [data-session-group-head] button, [data-testid="session-row"], [data-testid="session-row"] > *)',
      ),
    ]
      // A control that shows on hover takes its own place over the row; what was there stays.
      .filter((el) => !el.closest('[data-sidebar="menu-action"]'))
      .map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y, width, height].map((v) => Math.round(v * 10) / 10).join(" ");
      }),
  );

test("the pointer moves nothing in the list", async ({ page }) => {
  // Tall enough for the whole list, or reaching a target scrolls it.
  await page.setViewportSize({ width: 1280, height: 1200 });
  await openList(page);
  await page.mouse.move(900, 400);
  const rest = await places(page);
  const targets = [
    rowsOf(page).first(),
    rowsOf(page).nth(3),
    sidebarOf(page).locator("[data-session-group-head]").first(),
    sidebarOf(page)
      .getByRole("button", { name: /展开其余/ })
      .first(),
  ];
  for (const target of targets) {
    await target.hover();
    await page.waitForTimeout(250);
    expect(await places(page)).toEqual(rest);
  }
});

test("a row's more button leaves with the pointer and comes with the keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openList(page);
  const row = rowsOf(page).nth(1);
  const more = row.locator("xpath=ancestor::li[1]").locator('[data-sidebar="menu-action"]');
  await row.hover();
  await expect(more).toHaveCSS("opacity", "1");
  // The menu gives the focus back to its button as it closes.
  await more.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.mouse.click(900, 300);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(more).toHaveCSS("opacity", "0");
  await row.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(more).toHaveCSS("opacity", "1");
});

/** The middle and the width of the icons down the list's right edge and of the folders' icons. */
const icons = (page) =>
  page.evaluate(() => {
    const of = (sel) =>
      [...document.querySelectorAll(`[data-sidebar="content"] ${sel}`)].map((el) => {
        const { x, width } = el.getBoundingClientRect();
        return { x: x + width / 2, width };
      });
    return {
      heading: of("[data-session-list-head] button svg"),
      marks: of("[data-glyph] svg"),
      more: of('[data-testid="session-row"] ~ [data-sidebar="menu-action"] svg'),
      folders: of("[data-session-group-head] button[aria-expanded] span:first-child svg"),
    };
  });

test("the list's icons stand on one line and grow with the text", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const seen = {};
  for (const textSize of ["m", "xl"]) {
    await openList(page, { textSize });
    const at = await icons(page);
    expect(at.marks.length, "a row wears its source").toBeGreaterThan(0);
    // The words, not their boxes: a label's box may start before it.
    const starts = await page.evaluate(() => {
      const left = (el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().left;
      };
      const list = document.querySelector('[data-sidebar="content"]');
      const more = [...list.querySelectorAll("button")].find((b) => /展开其余/.test(b.textContent));
      const words = document.createTreeWalker(more, NodeFilter.SHOW_TEXT).nextNode();
      return [left(list.querySelector('[data-row-part="title"]')), left(words)];
    });
    expect(Math.abs(starts[0] - starts[1])).toBeLessThan(0.6);
    // The heading's two icons are the columns: a row's mark under the last, and its more button
    // there too, or beside the mark.
    const off = ({ x }) => Math.min(...at.heading.map((icon) => Math.abs(x - icon.x)));
    expect(at.heading).toHaveLength(2);
    for (const icon of [...at.marks, ...at.more]) expect(off(icon)).toBeLessThan(0.6);
    for (const { x } of at.folders) expect(Math.abs(x - at.folders[0].x)).toBeLessThan(0.6);
    seen[textSize] = at;
  }
  // The text goes from 16 to 20 px, and every icon with it.
  for (const kind of ["heading", "marks", "more", "folders"])
    expect(seen.xl[kind][0].width / seen.m[kind][0].width, kind).toBeCloseTo(1.25, 1);
});

test("App Center's name comes before its count", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openList(page, { lang: "en", textSize: "xl" });
  // A new Project has models to add.
  const count = sidebarOf(page).locator("[data-nav-count]");
  await expect(count).toHaveText(/^\d+ (updates?|waiting)$/);
  const box = await page.getByRole("separator").first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, 400);
  await page.mouse.down();
  const seen = [];
  for (let width = 400; width >= 200; width -= 8) {
    await page.mouse.move(width, 400);
    await page.waitForTimeout(100);
    seen.push(
      await count.evaluate((el) => {
        const item = el.closest('[data-sidebar="menu-item"]');
        const { top } = el.getBoundingClientRect();
        const name = [...item.querySelectorAll("span")].findLast(
          (at) => at.textContent === "App Center",
        );
        return {
          cut: name.scrollWidth > name.clientWidth,
          shows: top < item.getBoundingClientRect().bottom - 6,
        };
      }),
    );
  }
  await page.mouse.up();
  expect(seen.filter(({ cut }) => cut)).toEqual([]);
  expect(seen[0].shows, "with room").toBe(true);
  expect(seen.at(-1).shows, "without").toBe(false);
});

test("a folder's path is read beside the sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openList(page);
  await sidebarOf(page).locator("[data-session-group-head]", { hasText: LONG }).hover();
  const hint = page.locator('[data-slot="tooltip-content"]', { hasText: LONG });
  await expect(hint).toBeVisible();
  const [box, list] = await Promise.all([
    hint.boundingBox(),
    page.locator('[data-sidebar="content"]').first().boundingBox(),
  ]);
  // The pointer's row reaches the list's edge less its own padding.
  expect(box.x).toBeGreaterThan(list.x + list.width - 16);
  expect(await hint.locator("wbr").count()).toBeGreaterThan(1);
});

test("one click shows a long folder whole", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openList(page);
  const more = sidebarOf(page).getByRole("button", { name: /展开其余/ });
  await expect(more).toHaveCount(1);
  await more.click();
  await expect(rowsOf(page)).toHaveCount(MANY + 6);
  await expect(more).toHaveCount(0);
  await expect(sidebarOf(page).getByText(OLDEST)).toHaveCount(1);
});

/** How far something moved. Rows stand on fractions of a pixel, and are made up for in whole ones. */
const spread = (tops) => Math.max(...tops) - Math.min(...tops);

/** Clicks the middle of `target`, and returns how far `follow` moved in the frames painted after. */
async function clickAndFollow(page, target, follow) {
  const box = await target.boundingBox();
  await follow.evaluate((el) => {
    const seen = (window.__seen = []);
    const channel = new MessageChannel();
    // After the frame: what a change of size puts right before the paint is right by then.
    channel.port1.onmessage = () => {
      seen.push(Math.round(el.getBoundingClientRect().top));
      requestAnimationFrame(() => channel.port2.postMessage(0));
    };
    channel.port2.postMessage(0);
  });
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(900);
  return spread(await page.evaluate(() => window.__seen));
}

test("what is clicked stays where it is as its folder closes or gets shorter", async ({ page }) => {
  // Low enough for the list to scroll even with its folders closed to their first page.
  await page.setViewportSize({ width: 1280, height: 520 });
  await openList(page);
  const folder = sidebarOf(page)
    .locator("[data-group-key]")
    .filter({ has: page.locator("[data-session-group-head]", { hasText: "many" }) });
  const head = folder.locator("[data-session-group-head]");
  await folder.getByRole("button", { name: /展开其余/ }).click();
  await expect(rowsOf(page)).toHaveCount(MANY + 6);
  const less = folder.getByRole("button", { name: "收起" });
  // The list of that one row, in which the other takes its place.
  const last = folder.locator("ul").last();
  await less.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const y = (await less.boundingBox()).y;
  expect(await clickAndFollow(page, less, last)).toBeLessThanOrEqual(1);
  await expect(rowsOf(page)).toHaveCount(FIRST_PAGE + 6);
  expect(
    Math.abs((await folder.getByRole("button", { name: /展开其余/ }).boundingBox()).y - y),
  ).toBeLessThanOrEqual(1);

  // Scrolled into the folder, so that its row is pinned over its conversations.
  const list = sidebarOf(page).locator('[data-slot="sidebar-content"]');
  const group = await folder.boundingBox();
  await list.evaluate(
    (el, by) => (el.scrollTop += by),
    group.y - (await list.boundingBox()).y + 120,
  );
  await page.waitForTimeout(400);
  const button = head.locator('[data-sidebar="menu-button"]');
  expect(await clickAndFollow(page, button, head)).toBeLessThanOrEqual(1);
  await expect(button).toHaveAttribute("aria-expanded", "false");
  expect(await clickAndFollow(page, button, head)).toBeLessThanOrEqual(1);
  await expect(button).toHaveAttribute("aria-expanded", "true");
});

test("a list left too short to hold what was clicked goes up in one glide", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openList(page);
  await page.evaluate(() => localStorage.setItem("penguin.sidebarGroupMode", "time"));
  await page.reload();
  await expect(rowsOf(page)).toHaveCount(FIRST_PAGE);
  await page.waitForTimeout(800);
  const list = sidebarOf(page).locator('[data-slot="sidebar-content"]');
  const more = list.locator("[data-list-more]").last();
  await more.getByRole("button", { name: /展开其余/ }).click();
  await expect(rowsOf(page)).toHaveCount(MANY + 6);
  const less = more.getByRole("button", { name: "收起" });
  await less.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  const box = await less.boundingBox();
  await list.evaluate((el) => {
    const seen = (window.__seen = []);
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      const row = el.querySelector("[data-session-id]");
      const button = [...el.querySelectorAll("[data-list-more]")].at(-1);
      const top = (at) => at.getBoundingClientRect().top;
      seen.push([el.querySelectorAll("[data-session-id]").length, top(row), top(button)]);
      requestAnimationFrame(() => channel.port2.postMessage(0));
    };
    channel.port2.postMessage(0);
  });
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(rowsOf(page)).toHaveCount(FIRST_PAGE);
  await page.waitForTimeout(900);
  const all = await page.evaluate(() => window.__seen);
  const seen = all.filter(([rows]) => rows === FIRST_PAGE);
  const before = all.filter(([rows]) => rows !== FIRST_PAGE).at(-1)[2];
  // The button sets out from where it was clicked, and the rows come up with it.
  expect(Math.abs(seen[0][2] - before)).toBeLessThan(12);
  expect(before - seen.at(-1)[2]).toBeGreaterThan(40);
  for (const at of [1, 2]) {
    const steps = seen.slice(1).map((frame, i) => frame[at] - seen[i][at]);
    expect(Math.max(...steps), "in one direction").toBeLessThanOrEqual(0.5);
    expect(steps.filter((by) => by < -0.5).length, "over several frames").toBeGreaterThan(3);
  }
});

test("the last folder stays under the pointer however often it is clicked", async ({ page }) => {
  // So low that this folder alone fills the view at the list's end, with its row pinned.
  await page.setViewportSize({ width: 1280, height: 360 });
  await openList(page);
  await sidebarOf(page)
    .locator('[data-slot="sidebar-content"]')
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await page.waitForTimeout(400);
  const head = sidebarOf(page).locator("[data-session-group-head]").last();
  const button = head.locator('[data-sidebar="menu-button"]');
  for (const open of ["false", "true", "false", "true"]) {
    expect(await clickAndFollow(page, button, head)).toBeLessThanOrEqual(1);
    await expect(button).toHaveAttribute("aria-expanded", open);
  }

  // Closed, it stands alone over the room kept under it: the list comes down once the pointer has gone.
  await clickAndFollow(page, button, head);
  await head.evaluate((el) => {
    const seen = (window.__seen = []);
    const look = () => {
      seen.push(el.getBoundingClientRect().top);
      requestAnimationFrame(look);
    };
    look();
  });
  await page.mouse.move(900, 200);
  await page.waitForTimeout(1500);
  const tops = await page.evaluate(() => window.__seen);
  const steps = tops.slice(1).map((top, i) => top - tops[i]);
  expect(Math.min(...steps), "in one direction").toBeGreaterThanOrEqual(-0.5);
  expect(steps.filter((by) => by > 0.5).length, "over several frames").toBeGreaterThan(3);
  // The list ends at the view's end again, but for its own margin.
  const under = await head.evaluate((el) => {
    const view = el.closest('[data-slot="sidebar-content"]');
    return view.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom;
  });
  expect(under).toBeLessThan(48);
});

test("the search reaches what the list has not loaded", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openList(page);
  await expect(sidebarOf(page).getByText(OLDEST)).toHaveCount(0);
  await sidebarOf(page).getByRole("button", { name: "列表选项" }).click();
  await page.getByRole("menuitem", { name: "搜索对话" }).click();
  const box = sidebarOf(page).getByRole("searchbox", { name: "搜索对话" });
  await box.fill("harbour");
  await expect(rowsOf(page)).toHaveCount(1);
  await expect(sidebarOf(page).getByText(OLDEST)).toBeVisible();
  await box.fill("no such conversation");
  await expect(rowsOf(page)).toHaveCount(0);
  await expect(sidebarOf(page).getByRole("status").first()).toBeVisible();
});

test("a conversation that finishes elsewhere stands out until it is opened", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1200 });
  await openList(page);
  const row = rowsOf(page).filter({ hasText: FINISHES });
  const title = row.locator('[data-row-part="title"]');
  const look = (el) => {
    const { fontWeight, color } = getComputedStyle(el);
    return { weight: Number(fontWeight), color };
  };
  const quiet = await title.evaluate(look);
  const task = await page.request.post(`${BASE}/api/sessions/${run}/tasks`, {
    data: { input: [{ type: "text", text: "slow text test" }] },
  });
  expect(task.ok(), await task.text()).toBeTruthy();
  await expect(row.locator('[data-glyph="running"]')).toBeVisible();
  await page.waitForTimeout(800);
  const place = await row.boundingBox();

  const unread = row.locator('[data-glyph="unread"]');
  await expect(unread).toBeVisible({ timeout: 40_000 });
  await expect(unread.locator("svg")).toHaveCount(1);
  await expect(row).toHaveAccessibleName(/未读/);
  const loud = await title.evaluate(look);
  expect(loud.weight).toBeGreaterThan(quiet.weight);
  // Where the font has no heavier face, the ink still says it.
  expect(loud.color).not.toBe(quiet.color);
  expect(await row.boundingBox()).toEqual(place);

  await row.click();
  await expect(unread).toHaveCount(0);
  await expect.poll(async () => (await title.evaluate(look)).weight).toBe(quiet.weight);
});

test("the phone's drawer opens without a hint over its rows", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page.request, U, P);
  await setAccountPrefs(page.request, { lang: "zh", textSize: "m" });
  await page.goto(`${BASE}/chat`);
  // The conversation that loads puts the caret into its message box, and would take the key.
  await expect(page.getByRole("textbox", { name: "消息" })).toBeFocused();
  await page.getByRole("button", { name: /^对话/ }).press("Enter");
  // The drawer is a dialog; the pinned column is still in the document, hidden.
  await expect(
    page.locator('[data-testid="session-row"]').filter({ visible: true }).first(),
  ).toBeVisible();
  // Past a hint's own delay.
  await page.waitForTimeout(900);
  await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCount(0);
});

for (const [name, width, height] of [
  ["a phone", 390, 844],
  ["a tablet", 1180, 820],
])
  test.describe(`under a finger, on ${name}`, () => {
    test.use({ hasTouch: true, viewport: { width, height } });

    test("each row and each button of the list has 40 px of its own", async ({ page }) => {
      await login(page.request, U, P);
      await setAccountPrefs(page.request, { lang: "zh", textSize: "m" });
      await page.goto(`${BASE}/chat`);
      if (width < 768) await page.getByRole("button", { name: /^对话/ }).tap();
      const list = page.locator('[data-sidebar="content"]').filter({ visible: true });
      const rows = list.locator('[data-testid="session-row"]');
      await expect(rows).toHaveCount(FIRST_PAGE + 6);
      const controls = () =>
        list.evaluate((el) =>
          [...el.querySelectorAll("button")]
            .filter((b) => b.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
            .map((b) => {
              const { x, y, right, bottom } = b.getBoundingClientRect();
              const row = b.closest("li") ?? b.parentElement;
              return {
                name: b.getAttribute("aria-label") ?? b.textContent,
                action: b.dataset.sidebar === "menu-action",
                row: [...el.querySelectorAll("li, div")].indexOf(row),
                box: [x, y, right, bottom],
              };
            }),
        );
      const shown = await controls();
      // Every conversation offers its menu without a hover.
      expect(shown.filter((c) => c.action).length).toBeGreaterThanOrEqual(FIRST_PAGE + 6);
      const short = shown.filter(({ box: [x, y, r, b] }) => r - x < 39.9 || b - y < 39.9);
      expect(short, "smaller than a finger").toEqual([]);
      // A button lies on its own row and beside the row's other buttons.
      const actions = shown.filter((c) => c.action);
      const over = actions.flatMap((a, i) =>
        actions.slice(i + 1).filter((b) => {
          const [ax, ay, ar, ab] = a.box;
          const [bx, by, br, bb] = b.box;
          return ax < br - 0.1 && bx < ar - 0.1 && ay < bb - 0.1 && by < ab - 0.1;
        }),
      );
      expect(over, "over another button").toEqual([]);
      // The rows a long list draws later hold the place they will take.
      const box = list.locator("[data-session-rows]").first();
      const tall = () =>
        box.evaluate((el) => [el.offsetHeight, parseFloat(getComputedStyle(el).minBlockSize)]);
      const [height0, reserved] = await tall();
      expect(Math.abs(height0 - reserved)).toBeLessThan(1);
    });
  });

/** Opens a conversation the way a link or another part of the app does: not from the list. */
const openElsewhere = (page, sessionId) =>
  page.evaluate((id) => {
    history.pushState({}, "", `/chat/${id}`);
    dispatchEvent(new PopStateEvent("popstate", { state: {} }));
  }, sessionId);

/** Where the open conversation's row stands in the part of the list one can read. */
const openRow = (page) =>
  page.evaluate(() => {
    const list = document.querySelector('[data-sidebar="content"]');
    const row = list.querySelector('[data-testid="session-row"][aria-current="page"]');
    if (row === null) return { row: null, scrolled: list.scrollTop };
    const box = row.getBoundingClientRect();
    const heads = [...list.querySelectorAll("[data-session-list-head], [data-session-group-head]")]
      .map((head) => head.getBoundingClientRect())
      .filter((head) => head.top <= box.top);
    const view = list.getBoundingClientRect();
    return {
      row: row.textContent,
      above: Math.round(box.top - Math.max(...heads.map((head) => head.bottom))),
      below: Math.round(view.bottom - box.bottom),
      inView: Math.round(box.top - view.top),
      scrolled: list.scrollTop,
    };
  });

test("a conversation opened from elsewhere shows its row, and a click moves nothing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await openList(page);
  const folder = sidebarOf(page).getByRole("button", { name: "many", exact: true });
  await folder.click();
  await expect(rowsOf(page)).toHaveCount(6);

  // Far past its folder's first page, in a folder that is closed.
  await openElsewhere(page, oldest);
  await expect(folder).toHaveAttribute("aria-expanded", "true");
  await expect(rowsOf(page)).toHaveCount(FIRST_PAGE + 1 + 6);
  await expect.poll(async () => (await openRow(page)).below).toBeGreaterThan(20);
  const shown = await openRow(page);
  expect(shown.row).toContain(OLDEST);
  expect(shown.above).toBeGreaterThanOrEqual(0);

  // Another conversation, clicked in the list: every row stays, this one too.
  await page.waitForTimeout(500);
  const before = await places(page);
  await rowsOf(page).filter({ hasNotText: OLDEST }).last().click();
  await expect(rowsOf(page).filter({ hasText: OLDEST })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.waitForTimeout(700);
  expect(await places(page)).toEqual(before);
});

test("a conversation found by the search shows its row as its folder opens", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await openList(page);
  const folder = sidebarOf(page).getByRole("button", { name: "many", exact: true });
  await folder.click();
  await expect(rowsOf(page)).toHaveCount(6);

  // In the window's top bar, beside the sidebar's own button.
  await page
    .locator('[data-slot="window-nav"]')
    .getByRole("button", { name: "搜索", exact: true })
    .click();
  const palette = page.getByRole("dialog");
  await palette.getByRole("combobox").pressSequentially(OLDEST);
  const found = palette.getByRole("option", { name: OLDEST }).first();
  await expect(found).toBeVisible();
  // From here on, for every painted frame: where the list is, and whether the folder is opening.
  await page.evaluate(() => {
    const list = document.querySelector('[data-sidebar="content"]');
    const frames = (globalThis.frames = []);
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      const opening = list
        .getAnimations({ subtree: true })
        .some((a) => a.transitionProperty === "height" && a.playState === "running");
      frames.push({ top: list.scrollTop, opening });
      requestAnimationFrame(() => channel.port2.postMessage(0));
    };
    channel.port2.postMessage(0);
  });
  await found.click();
  await expect(folder).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => (await openRow(page)).below).toBeGreaterThan(20);
  const shown = await openRow(page);
  expect(shown.row).toContain(OLDEST);
  expect(shown.above).toBeGreaterThanOrEqual(0);
  await page.waitForTimeout(700);
  const frames = await page.evaluate(() => globalThis.frames);
  const [from, to] = [frames[0].top, frames.at(-1).top];
  expect(to).toBeGreaterThan(from);
  const between = ({ top }) => top > from && top < to;
  expect(
    frames.some((frame) => frame.opening && between(frame)),
    "on its way with the folder",
  ).toBe(true);
  expect(
    frames.filter((frame) => !frame.opening && between(frame)),
    "a stop of its own",
  ).toEqual([]);
  const tops = frames.map(({ top }) => top);
  expect(tops, "never back").toEqual([...tops].sort((a, b) => a - b));
});

test("without motion too a conversation in a closed folder shows its row", async ({ page }) => {
  test.setTimeout(180_000);
  // A folder with more of the list below it, which the reader sees before it opens.
  const who = `listbelow${process.pid}`;
  const api = await request.newContext();
  await provisionAndLogin(api, who, P);
  await setAccountPrefs(api, { lang: "zh", textSize: "m" });
  const projectId = await projectOf(api);
  const root = await mkdtemp(join(tmpdir(), "penguin-list-"));
  const add = async (folder) => {
    const res = await api.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { workspace: join(root, folder) },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    return (await res.json()).session.sessionId;
  };
  const ids = {};
  for (const folder of ["low", "middle", "opens"]) {
    await mkdir(join(root, folder));
    ids[folder] = [];
    for (let i = 0; i < FIRST_PAGE + 2; i++) ids[folder].push(await add(folder));
  }
  // The one that stays open is in the folder on top, so nothing has to come into view for it.
  await mkdir(join(root, "top"));
  const here = await add("top");
  await api.dispose();

  await login(page.request, who, P);
  const folder = sidebarOf(page).getByRole("button", { name: "opens", exact: true });
  const [last, first] = [ids.opens[0], ids.opens.at(-1)];
  const [low, high] = [
    { width: 1280, height: 560 },
    { width: 1440, height: 900 },
  ];
  const still = {};
  for (const [motion, size] of [
    ["reduce", low],
    ["reduce", high],
    ["no-preference", high],
  ]) {
    await page.emulateMedia({ reducedMotion: motion });
    await page.setViewportSize(size);
    for (const [which, id] of Object.entries({ first, last }))
      for (const from of ["the top", "the end"]) {
        await page.goto(`${BASE}/chat/${here}`);
        await expect(rowsOf(page).first()).toBeVisible();
        if ((await folder.getAttribute("aria-expanded")) === "true") await folder.click();
        await expect(folder).toHaveAttribute("aria-expanded", "false");
        // Longer than the folder takes to close, and than the list takes a scroll for one that goes on.
        await page.waitForTimeout(700);
        await page.locator('[data-sidebar="content"]').evaluate((list, end) => {
          list.scrollTop = end ? list.scrollHeight : 0;
        }, from === "the end");
        await page.waitForTimeout(700);
        await openElsewhere(page, id);
        await expect(folder).toHaveAttribute("aria-expanded", "true");
        await page.waitForTimeout(1000);
        const shown = await openRow(page);
        const at = `the ${which} one from ${from}, ${size.width}x${size.height}`;
        if (motion !== "reduce") {
          // On its way with the folder the list ends where the one step takes it, the row's gap to
          // the pinned heading included.
          const off = Math.abs(shown.inView - still[at]);
          expect.soft(off, `${at}: off its place without motion`).toBeLessThanOrEqual(1);
          continue;
        }
        still[at] = shown.inView;
        expect.soft(shown.row, at).not.toBeNull();
        expect.soft(shown.above, `${at}: under the heads`).toBeGreaterThanOrEqual(0);
        expect.soft(shown.inView, `${at}: under the list's top`).toBeGreaterThanOrEqual(0);
        expect.soft(shown.below, `${at}: over the list's end`).toBeGreaterThan(20);
      }
  }
});

test("the list stays where the reader is scrolling it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await openList(page);
  const list = page.locator('[data-sidebar="content"]');
  await list.hover();
  await page.mouse.wheel(0, 2000);
  await openElsewhere(page, run);
  await expect(rowsOf(page).filter({ hasText: FINISHES })).toHaveAttribute("aria-current", "page");
  await page.waitForTimeout(700);
  const end = await list.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
  expect(end).toBeLessThan(2);
});

test("a folder keeps its place while something starts in it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1200 });
  await openList(page);
  const names = () => sidebarOf(page).locator("[data-session-group-head]").allInnerTexts();
  const before = await names();
  expect(before.at(-1)?.trim()).toBe("many");
  const started = await create(many);
  const task = await page.request.post(`${BASE}/api/sessions/${started}/tasks`, {
    data: { input: [{ type: "text", text: "slow text test" }] },
  });
  expect(task.ok(), await task.text()).toBeTruthy();
  await expect(rowsOf(page).locator('[data-glyph="running"]')).toHaveCount(1);
  await page.waitForTimeout(800);
  expect(await names()).toEqual(before);

  // The next start puts them in order of last use again.
  await page.reload();
  await expect.poll(async () => (await names())[0]?.trim()).toBe("many");
});

/** Where the rows of the list stand, on every painted frame until `stop` says to. */
const watchRows = (list) =>
  list.evaluate((box) => {
    const frames = (window.__frames = []);
    const channel = new MessageChannel();
    const view = box.getBoundingClientRect();
    channel.port1.onmessage = () => {
      frames.push(
        [...box.querySelectorAll("[data-session-id]")].flatMap((row) => {
          const { top, bottom } = row.getBoundingClientRect();
          // Under the pinned headings and above the edge: what the reader sees.
          return top > view.top + 70 && bottom < view.bottom
            ? [[row.getAttribute("data-session-id"), Math.round(top)]]
            : [];
        }),
      );
      if (window.__frames === frames) requestAnimationFrame(() => channel.port2.postMessage(0));
    };
    channel.port2.postMessage(0);
  });

test("a row that rises past the view, from below it to above, moves nothing on screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  await openList(page);
  await page.mouse.move(900, 400);
  const list = sidebarOf(page).locator('[data-slot="sidebar-content"]');
  // Three rows into the long folder; the one that will run is under the list's lower edge.
  const rises = await list.evaluate((box) => {
    const head = [...box.querySelectorAll("[data-session-group-head]")].find((el) =>
      el.textContent.includes("many"),
    );
    const rows = [...head.closest("[data-group-key]").querySelectorAll("[data-session-id]")];
    box.style.maxHeight = "12rem";
    box.scrollTop += rows[2].getBoundingClientRect().top - box.getBoundingClientRect().top - 64;
    return rows.at(-1).dataset.sessionId;
  });
  await page.waitForTimeout(400);
  await watchRows(list);
  const task = await page.request.post(`${BASE}/api/sessions/${rises}/tasks`, {
    data: { input: [{ type: "text", text: "slow text test" }] },
  });
  expect(task.ok(), await task.text()).toBeTruthy();
  const first = list.locator("[data-group-key]", { hasText: "many" }).locator("[data-session-id]");
  await expect(first.first()).toHaveAttribute("data-session-id", rises, { timeout: 60_000 });
  await page.waitForTimeout(600);
  const frames = await page.evaluate(() => {
    const { __frames } = window;
    window.__frames = null;
    return __frames;
  });
  const seen = new Map();
  for (const frame of frames)
    for (const [id, top] of frame) seen.set(id, (seen.get(id) ?? new Set()).add(top));
  expect(seen.size).toBeGreaterThan(1);
  // It glides past them itself.
  seen.delete(rises);
  for (const [id, tops] of seen) expect(spread([...tops]), id).toBeLessThanOrEqual(1);
});

test("a row that rises out of a scrolled list leaves the others in their places", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await openList(page);
  await page.mouse.move(900, 400);
  const list = sidebarOf(page).locator('[data-slot="sidebar-content"]');
  // The first row under the pinned headings is the one that is about to run.
  const { rises, stays } = await list.evaluate((box) => {
    const head = [...box.querySelectorAll("[data-session-group-head]")].find((el) =>
      el.textContent.includes("many"),
    );
    const rows = [...head.closest("[data-group-key]").querySelectorAll("[data-session-id]")];
    const pinned = parseFloat(getComputedStyle(head).top) + head.offsetHeight;
    box.scrollTop +=
      rows[5].getBoundingClientRect().top - box.getBoundingClientRect().top - pinned - 2;
    return { rises: rows[5].dataset.sessionId, stays: rows[7].dataset.sessionId };
  });
  const place = async () => ({
    row: (await list.locator(`[data-session-id="${stays}"]`).boundingBox()).y,
    scrolled: await list.evaluate((box) => box.scrollTop),
  });
  const before = await place();
  expect(before.scrolled).toBeGreaterThan(100);
  const task = await page.request.post(`${BASE}/api/sessions/${rises}/tasks`, {
    data: { input: [{ type: "text", text: "slow text test" }] },
  });
  expect(task.ok(), await task.text()).toBeTruthy();
  const first = list.locator("[data-group-key]", { hasText: "many" }).locator("[data-session-id]");
  await expect(first.first()).toHaveAttribute("data-session-id", rises, { timeout: 60_000 });
  await page.waitForTimeout(600);
  expect(await place()).toEqual(before);
});

/**
 * How far one name lay over the next while `act` was taken up, in the worst frame painted. And
 * `mixed`: the names whose letters stood on each other's in some frame, both of them legible.
 */
async function worstOverlap(page, act) {
  await page.evaluate(() => {
    const over = (window.__over = { worst: 0, frames: 0, names: "", raised: 0, mixed: [] });
    const legible = (el) => {
      let shown = 1;
      for (let at = el; at.dataset.sidebar !== "content"; at = at.parentElement)
        shown *= Number(getComputedStyle(at).opacity);
      return shown > 0.3;
    };
    const letters = () => {
      const titles = [
        ...document.querySelectorAll('[data-sidebar="content"] [data-row-part="title"]'),
      ]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => ({ el, top: el.getBoundingClientRect().top }))
        .sort((a, b) => a.top - b.top);
      for (const [i, { el, top }] of titles.entries()) {
        const next = titles[i + 1];
        // A line's letters are 14 px high: at 10 the two are plainly on each other.
        if (!next || next.top - top > 10 || !legible(el) || !legible(next.el)) continue;
        over.mixed.push(`${el.textContent} on ${next.el.textContent}, ${next.top - top} px`);
      }
    };
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      const names = [
        ...document.querySelectorAll(
          '[data-sidebar="content"] :is([data-session-group-head] [data-sidebar="menu-button"], [data-session-id])',
        ),
      ].flatMap((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        const { opacity, zIndex } = getComputedStyle(el.closest("li"));
        // One that is fading prints over none, and what is under a raised row makes way.
        const shows = bottom > top && opacity > 0.5 && zIndex === "auto";
        return shows ? [{ top, bottom, text: el.textContent, opacity }] : [];
      });
      names.sort((a, b) => a.top - b.top);
      for (const [i, name] of names.entries()) {
        const by = i > 0 ? Math.round(names[i - 1].bottom - name.top) : 0;
        if (by <= over.worst) continue;
        over.worst = by;
        over.names = JSON.stringify([over.frames, names[i - 1], name]);
      }
      letters();
      over.raised += document.querySelector('[data-sidebar="content"] li[style*="z-index"]')
        ? 1
        : 0;
      over.frames++;
      if (window.__over === over) requestAnimationFrame(() => channel.port2.postMessage(0));
    };
    channel.port2.postMessage(0);
  });
  await act();
  await page.waitForTimeout(600);
  return page.evaluate(() => {
    const over = window.__over;
    window.__over = null;
    return over;
  });
}

test("the keyboard goes up the list to rows that show", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  await openList(page);
  await rowsOf(page).last().focus();
  const hidden = [];
  // Up to the first row's folder: far enough for every row to come up to the pinned headings.
  for (let stop = 0; stop < 38; stop++) {
    await page.keyboard.press("Shift+Tab");
    const under = await page.evaluate(() => {
      const at = document.activeElement;
      const { x, y, width, height } = at.getBoundingClientRect();
      const top = document.elementFromPoint(x + width / 2, y + 2);
      const end = document.elementFromPoint(x + width / 2, y + height - 2);
      const shows = (el) => el !== null && (at.contains(el) || el.contains(at));
      return shows(top) && shows(end) ? null : `${at.getAttribute("aria-label") ?? at.textContent}`;
    });
    if (under !== null) hidden.push(`${stop}: ${under}`);
  }
  expect(hidden).toEqual([]);
});

// It leaves other conversations in the folder "few" than it found, and as many.
test("no row leaves its place for a start, nor under the pointer", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1200 });
  await openList(page);
  const folder = sidebarOf(page)
    .locator("[data-group-key]")
    .filter({ has: page.locator("[data-session-group-head]", { hasText: "few" }) });
  const order = () =>
    folder
      .locator("[data-session-id]")
      .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-session-id")));
  const before = await order();
  expect(before).toHaveLength(3);
  const last = before[2];
  await page.mouse.move(900, 600);
  const task = await page.request.post(`${BASE}/api/sessions/${last}/tasks`, {
    data: { input: [{ type: "text", text: "slow text test" }] },
  });
  expect(task.ok(), await task.text()).toBeTruthy();
  const row = folder.locator(`[data-session-id="${last}"]`);
  await expect(row.locator('[data-glyph="running"]')).toBeVisible();
  await page.waitForTimeout(800);
  expect(await order()).toEqual(before);

  // The run ends and another conversation comes while the pointer is on the first row.
  await folder.locator("[data-session-id]").first().hover();
  const came = await create(few);
  const second = await page.request.post(`${BASE}/api/sessions/${came}/tasks`, {
    data: { input: [{ type: "text", text: "slow text test" }] },
  });
  expect(second.ok(), await second.text()).toBeTruthy();
  await expect(row.locator('[data-glyph="unread"]')).toBeVisible({ timeout: 40_000 });
  await page.waitForTimeout(800);
  expect(await order()).toEqual(before);

  // Then the list catches up: one row comes in, one rises, and the folders below make room.
  const over = await worstOverlap(page, async () => {
    await page.mouse.move(900, 600);
    await expect.poll(async () => (await order()).slice().sort()).toEqual([came, ...before].sort());
  });
  expect(over.frames).toBeGreaterThan(5);
  // Half a row, for one that fades in as the next still leaves its place.
  expect(over.worst, over.names).toBeLessThan(13);
  expect(over.raised, "frames with a row over the others").toBeGreaterThan(2);
  expect(over.mixed).toEqual([]);
  expect((await order()).indexOf(last)).toBeLessThan(2);
  expect((await order()).slice(2)).toEqual(before.slice(0, 2));

  // One above the pointer is archived elsewhere: it stays, dimmed, and cannot be pressed.
  const now = await order();
  await page.waitForTimeout(400);
  await folder.locator("[data-session-id]").nth(3).hover();
  const put = await page.request.patch(`${BASE}/api/sessions/${now[1]}`, {
    data: { archived: true },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  await expect(folder.locator("[data-gone]")).toHaveCount(1);
  expect(await order()).toEqual(now);
  await page.mouse.move(900, 600);
  await expect.poll(order).toEqual(now.filter((id) => id !== now[1]));

  // One that waits for the pointer to leave is found by the search.
  await folder.locator("[data-session-id]").first().hover();
  const waits = await create(few);
  const named = await page.request.patch(`${BASE}/api/sessions/${waits}`, {
    data: { title: "Waiting for the hand" },
  });
  expect(named.ok(), await named.text()).toBeTruthy();
  const started = await page.request.post(`${BASE}/api/sessions/${waits}/tasks`, {
    data: { input: [{ type: "text", text: "slow text test" }] },
  });
  expect(started.ok(), await started.text()).toBeTruthy();
  await page.waitForTimeout(1500);
  expect(await order()).toHaveLength(3);
  await page.keyboard.press("ControlOrMeta+Alt+KeyS");
  await page.keyboard.type("Waiting for");
  await expect(rowsOf(page).filter({ hasText: "Waiting for the hand" })).toHaveCount(1);
  // The next cases find the seeded list as long as this one did.
  const away = await page.request.patch(`${BASE}/api/sessions/${waits}`, {
    data: { archived: true },
  });
  expect(away.ok(), await away.text()).toBeTruthy();
});

test("no row moves by Agent, while one is dragged, or for a modifier key", async ({ page }) => {
  await provisionAndLogin(page.request, `${U}b`, P);
  await setAccountPrefs(page.request, { lang: "zh", textSize: "m" });
  const api = `${BASE}/api/projects/${await projectOf(page.request)}/agents`;
  const second = await page.request.post(api, { data: { agentId: "second", name: "Second" } });
  expect(second.ok(), await second.text()).toBeTruthy();
  const root = await mkdtemp(join(tmpdir(), "penguin-list-"));
  const add = async (agent) => {
    const made = await page.request.post(`${api}/${agent}/sessions`, { data: { workspace: root } });
    expect(made.ok(), await made.text()).toBeTruthy();
    return (await made.json()).session.sessionId;
  };
  // More than one page of them for the first Agent, whose rows stand over the other's.
  for (let i = 0; i < 3; i++) await add("second");
  for (let i = 0; i < 14; i++) await add("default_agent");
  await page.addInitScript(() => {
    localStorage.setItem("penguin.sidebarGroupMode", "agent");
    localStorage.setItem("penguin.sidebarSortMode", "manual");
  });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(`${BASE}/chat`);
  await expect(rowsOf(page)).toHaveCount(FIRST_PAGE + 3);
  const group = sidebarOf(page)
    .locator("[data-group-key]")
    .filter({ has: page.locator("[data-session-group-head]", { hasText: "Second" }) });
  const row = group.locator("[data-session-id]").nth(1);
  const tops = () =>
    rowsOf(page).evaluateAll((rows) =>
      rows.map((el) => {
        const id = el.closest("[data-session-id]")?.getAttribute("data-session-id");
        return `${id} ${Math.round(el.getBoundingClientRect().top)}`;
      }),
    );
  /** A chat comes elsewhere: nothing moves until the pointer is gone, then it is there. */
  const comes = async (agent, during = async () => {}, after = async () => {}) => {
    await row.hover();
    await page.waitForTimeout(1200);
    await during();
    const before = await tops();
    const id = await add(agent);
    await page.waitForTimeout(2500);
    expect(await tops()).toEqual(before);
    await after();
    await page.mouse.move(900, 500);
    await expect(sidebarOf(page).locator(`[data-session-id="${id}"]`)).toHaveCount(1);
    await page.waitForTimeout(600);
  };
  await comes("default_agent");
  await comes("second", async () => {
    await page.keyboard.press("Shift");
    await page.keyboard.press("Meta");
  });
  await comes(
    "second",
    async () => {
      const { x, y, width } = await row.boundingBox();
      await page.mouse.down();
      await page.mouse.move(x + width / 2 + 12, y + 8, { steps: 4 });
      await page.waitForTimeout(400);
    },
    () => page.mouse.up(),
  );
});

const handOf = (page) => page.locator(".pk-drag-picture");
/** Takes a thing by its middle to a height, on the way there one step at a time. */
const take = async (page, thing, y) => {
  await thing.scrollIntoViewIfNeeded();
  const box = await thing.boundingBox();
  const x = box.x + box.width / 2;
  await page.mouse.move(x, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, box.y + box.height / 2 + 8);
  await expect(handOf(page)).toHaveCount(1);
  await page.mouse.move(x, await y(), { steps: 8 });
};
/** Lets go of the row in the hand, and how far from where it stands then the picture ended. */
const landing = async (page, row, letGo) => {
  await page.evaluate(() => {
    window.pictureTop = null;
    const look = () => {
      const picture = document.querySelector(".pk-drag-picture");
      if (picture === null && window.pictureTop !== null) return;
      if (picture !== null) window.pictureTop = picture.getBoundingClientRect().top;
      requestAnimationFrame(look);
    };
    look();
  });
  await letGo();
  await expect(handOf(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  const top = await page.evaluate(() => window.pictureTop);
  return Math.abs(top - (await row.boundingBox()).y);
};

test("a conversation and a folder are put in order by hand, each drawn alone", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("penguin.sidebarSortMode", "manual"));
  await openList(page);
  const list = sidebarOf(page);
  const hand = handOf(page);
  const folders = () =>
    list
      .locator("[data-group-key]")
      .evaluateAll((all) => all.map((el) => el.dataset.groupKey.split("/").at(-1)));
  const folder = list.locator('[data-group-key$="/few"]');
  const rows = folder.locator("[data-session-id]");
  const ids = () => rows.evaluateAll((all) => all.map((el) => el.dataset.sessionId));
  const middleOf = (thing) => async () => {
    const box = await thing.boundingBox();
    return box.y + box.height / 2;
  };

  const [first, second, third] = await ids();
  const last = middleOf(rows.nth(2));
  await take(page, rows.nth(0), async () => (await last()) + 4);
  await expect(hand.locator("[data-session-id]")).toHaveCount(1);
  // It is as large as it was, and stands over the row whose place it takes.
  const [held, row] = [await hand.boundingBox(), await rows.nth(1).boundingBox()];
  expect(Math.abs(held.height - row.height * 1.03)).toBeLessThan(1.5);
  await expect(folder.locator("li[data-lifted]")).toHaveCount(1);
  await page.waitForTimeout(500);
  const stood = await places(page);
  await page.mouse.up();
  // The release's own frame is the picture's: the list hears of the drop right after it.
  await expect.poll(ids).toEqual([second, third, first]);
  await expect(hand).toHaveCount(0);
  // The others had made room, so the drop itself moved nothing.
  expect((await places(page)).toSorted()).toEqual(stood.toSorted());

  // Called off after the others made room, it goes home, not to the room.
  await take(page, rows.nth(0), last);
  await page.waitForTimeout(500);
  expect(await landing(page, rows.nth(0), () => page.keyboard.press("Escape"))).toBeLessThan(4);
  await page.mouse.up();
  expect(await ids()).toEqual([second, third, first]);
  // Let go while they still make it, it goes where it then stands.
  await take(page, rows.nth(0), async () => (await last()) + 4);
  const dropped = folder.locator(`[data-session-id="${second}"]`);
  expect(await landing(page, dropped, () => page.mouse.up())).toBeLessThan(4);
  expect(await ids()).toEqual([third, first, second]);
  await expect(folder.locator("[data-lifted]")).toHaveCount(0);

  const before = await folders();
  const at = before.indexOf("few");
  const [target, order] = at === 0 ? [1, "after"] : [at - 1, "before"];
  const other = list.locator("[data-group-key]").nth(target);
  await take(page, folder.locator("[data-session-group-head]"), async () => {
    // Every folder closes for this: where the other one stands counts once it has.
    await expect.poll(async () => (await other.boundingBox()).height).toBeLessThan(44);
    await page.waitForTimeout(500);
    const box = await other.boundingBox();
    return order === "after" ? box.y + box.height - 4 : box.y + 4;
  });
  // The folder's own row alone is in the hand, and the open folders are their own rows, one under
  // the other, with an empty place no taller than one of them.
  await expect(hand.locator("[data-session-id]")).toHaveCount(0);
  const [place, next] = [list.locator("[data-lifted]"), await other.boundingBox()];
  expect(next.height).toBeLessThan(44);
  expect((await place.boundingBox()).height).toBeLessThan(44);
  expect(
    await landing(page, folder.locator("[data-session-group-head] button").first(), () =>
      page.mouse.up(),
    ),
  ).toBeLessThan(4);
  await expect(rows.first()).toBeVisible();
  const moved = before.with(at, before[target]).with(target, "few");
  await expect.poll(folders).toEqual(moved);

  await page.reload();
  await expect.poll(folders).toEqual(moved);
  expect(await ids()).toEqual([third, first, second]);
});

test("a conversation dragged by hand scrolls its folder to the end, and no further", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("penguin.sidebarSortMode", "manual"));
  await openList(page);
  const list = sidebarOf(page);
  // Let go while the list still scrolls under it, the row stands where the picture ends, and the
  // list scrolls no further than the end of the folder.
  const long = list.locator('[data-group-key$="/many"]');
  await long.getByRole("button", { name: /展开其余/ }).click();
  await expect.poll(() => long.locator("[data-session-id]").count()).toBeGreaterThan(FIRST_PAGE);
  const top = long.locator("[data-session-id]").nth(1);
  const id = await top.getAttribute("data-session-id");
  const column = await list.locator('[data-slot="sidebar-content"]').boundingBox();
  await take(page, top, () => column.y + column.height - 20);
  await page.waitForTimeout(700);
  const taken = long.locator(`[data-session-id="${id}"]`);
  expect(await landing(page, taken, () => page.mouse.up())).toBeLessThan(4);
  await take(page, taken, () => column.y + column.height - 20);
  const end = async () => {
    const box = await long.boundingBox();
    return Math.round(box.y + box.height);
  };
  await page.waitForTimeout(4000);
  const stopped = await end();
  await page.waitForTimeout(500);
  expect(await end()).toBe(stopped);
  expect(stopped).toBeGreaterThan(column.y + column.height - 60);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("an archive here takes only its own row, and a deletion leaves the list where it is", async ({
  page,
}) => {
  await provisionAndLogin(page.request, `${U}c`, P);
  await setAccountPrefs(page.request, { lang: "zh", textSize: "m" });
  const api = `${BASE}/api/projects/${await projectOf(page.request)}/agents`;
  const root = await mkdtemp(join(tmpdir(), "penguin-list-"));
  const add = async (title) => {
    const made = await page.request.post(`${api}/default_agent/sessions`, {
      data: { workspace: root },
    });
    expect(made.ok(), await made.text()).toBeTruthy();
    const id = (await made.json()).session.sessionId;
    const named = await page.request.patch(`${BASE}/api/sessions/${id}`, { data: { title } });
    expect(named.ok(), await named.text()).toBeTruthy();
    return id;
  };
  for (let i = 0; i < 9; i++) await add(`Chat ${i}`);
  await page.setViewportSize({ width: 1280, height: 460 });
  await page.goto(`${BASE}/chat`);
  await expect(rowsOf(page)).toHaveCount(9);
  const row = (name) => rowsOf(page).filter({ hasText: name });
  const names = () => rowsOf(page).evaluateAll((rows) => rows.map((r) => r.textContent.trim()));
  const act = async (name, entry) => {
    await row(name).hover();
    const item = row(name).locator("xpath=ancestor::li[1]");
    await item.locator('[data-sidebar="menu-action"]').click();
    // By key: the pointer stays on the list, which otherwise catches up once it has left.
    await page.getByRole("menu").getByRole("menuitem", { name: entry }).press("Enter");
  };
  const scrolled = () =>
    sidebarOf(page)
      .locator('[data-slot="sidebar-content"]')
      .evaluate((el) => Math.round(el.scrollTop));

  // Three come elsewhere while the pointer is on the list, and wait.
  await row("Chat 6").hover();
  for (const name of ["Came 1", "Came 2", "Came 3"]) await add(name);
  await page.waitForTimeout(1500);
  const before = await names();
  expect(before).toHaveLength(9);
  await act("Chat 7", /^归档/);
  await expect(row("Chat 7")).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(await names()).toEqual(before.filter((name) => !name.includes("Chat 7")));
  // Undone while the pointer is still there, it is back at its place.
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(row("Chat 7")).toHaveCount(1);
  await page.waitForTimeout(600);
  expect(await names()).toEqual(before);
  await page.mouse.move(900, 200);
  await expect(rowsOf(page)).toHaveCount(FIRST_PAGE);
  await sidebarOf(page)
    .getByRole("button", { name: /展开其余/ })
    .click();
  await expect(rowsOf(page)).toHaveCount(12);

  // The open one is deleted in the middle of the list: the newest opens, and the list stays. Rows
  // above it are in view, and it is by them that the list keeps its place.
  await page.setViewportSize({ width: 1280, height: 520 });
  await row("Chat 4").click();
  await expect(page).toHaveURL(/\/chat\/session-/);
  const url = page.url();
  await row("Chat 4").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(800);
  const at = await scrolled();
  expect(at).toBeGreaterThan(60);
  await act("Chat 4", /^删除/);
  await page.getByRole("alertdialog").getByRole("button", { name: /^删除/ }).click();
  await expect(row("Chat 4")).toHaveCount(0);
  await expect(page).not.toHaveURL(url);
  await expect(rowsOf(page).first()).toHaveAttribute("aria-current", "page");
  await page.waitForTimeout(1500);
  expect(await scrolled()).toBe(at);
});

/** Where every part of the list stands in each drawn frame while `act` is taken up. */
async function filmed(page, act) {
  await page.evaluate(() => {
    const list = document.querySelector('[data-sidebar="content"]');
    const film = (window.__film = { on: true, frames: 0, parts: new Map() });
    // The row under a list and not the list around it, which takes its place at once.
    const parts = '[data-session-group-head], [data-testid="session-row"], [data-list-more] > li';
    // The page's last resize observer hears of each frame once the list has made up for its changes.
    const box = document.body.appendChild(document.createElement("div"));
    box.style.cssText = "position:fixed;visibility:hidden;height:1px";
    const sizes = new ResizeObserver(() => {
      const view = list.getBoundingClientRect();
      for (const el of list.querySelectorAll(parts)) {
        const { top, bottom, height } = el.getBoundingClientRect();
        if (height === 0) continue;
        const id = el.dataset.sessionId ?? el.textContent.trim();
        if (!film.parts.has(id)) film.parts.set(id, []);
        film.parts.get(id).push([top, bottom > view.top && top < view.bottom]);
      }
      film.frames++;
    });
    sizes.observe(box);
    const step = (n) => {
      box.style.width = `${1 + (n % 2)}px`;
      if (film.on) requestAnimationFrame(() => step(n + 1));
      else sizes.disconnect();
    };
    step(1);
  });
  await act();
  await page.waitForTimeout(900);
  return page.evaluate(() => {
    window.__film.on = false;
    const { frames, parts } = window.__film;
    return { frames, parts: [...parts].map(([id, seen]) => ({ id, seen })) };
  });
}

/** Fourteen folders of four conversations each, `top` the first of them, in a low window. */
async function longList(page, user) {
  await provisionAndLogin(page.request, user, P);
  await setAccountPrefs(page.request, { lang: "zh", textSize: "m" });
  const api = `${BASE}/api/projects/${await projectOf(page.request)}/agents`;
  const root = await mkdtemp(join(tmpdir(), "penguin-list-"));
  const add = async (workspace) => {
    const made = await page.request.post(`${api}/default_agent/sessions`, { data: { workspace } });
    expect(made.ok(), await made.text()).toBeTruthy();
    return (await made.json()).session.sessionId;
  };
  const archive = async (id) => {
    const done = await page.request.patch(`${BASE}/api/sessions/${id}`, {
      data: { archived: true },
    });
    expect(done.ok(), await done.text()).toBeTruthy();
  };
  const FOLDERS = 14;
  let top = null;
  for (let i = FOLDERS; i > 0; i--) {
    top = join(root, `folder-${String(i).padStart(2, "0")}`);
    await mkdir(top);
    for (let k = 0; k < 4; k++) await add(top);
  }
  await page.setViewportSize({ width: 1280, height: 620 });
  await page.goto(`${BASE}/chat`);
  await expect(rowsOf(page)).toHaveCount(FOLDERS * 4);
  await page.mouse.move(900, 300);
  const list = sidebarOf(page).locator('[data-slot="sidebar-content"]');
  return { add, archive, top, list, count: FOLDERS * 4 };
}

test("a long list stands still for what comes or goes above the view, and glides into it from below", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { add, archive, top, list, count } = await longList(page, `${U}g`);

  await list.evaluate((el) => (el.scrollTop = (el.scrollHeight - el.clientHeight) / 2));
  await page.waitForTimeout(800);
  let came = null;
  const comes = await filmed(page, async () => {
    came = await add(top);
    await expect(rowsOf(page)).toHaveCount(count + 1);
  });
  const leaves = await filmed(page, async () => {
    await archive(came);
    await expect(rowsOf(page)).toHaveCount(count);
  });
  for (const [what, { frames, parts }] of Object.entries({ comes, leaves })) {
    expect(frames, what).toBeGreaterThan(5);
    const seen = parts.filter((part) => part.seen.some(([, inView]) => inView));
    expect(seen.length, what).toBeGreaterThan(8);
    for (const { id, seen: tops } of seen) {
      const all = tops.map(([y]) => y);
      expect(Math.max(...all) - Math.min(...all), `${what}: ${id}`).toBeLessThanOrEqual(1);
    }
  }

  // The window ends just above a folder's name, which comes in as a row leaves the first folder.
  await list.evaluate((el) => (el.scrollTop = 0));
  const below = await list.evaluate((el) => {
    const end = el.getBoundingClientRect().bottom;
    const head = [...el.querySelectorAll("[data-session-group-head]")]
      .filter((one) => one.getBoundingClientRect().top < end - 40)
      .at(-1);
    return { id: head.textContent.trim(), by: end - head.getBoundingClientRect().top };
  });
  await page.setViewportSize({ width: 1280, height: Math.floor(620 - below.by - 6) });
  await page.waitForTimeout(800);
  const first = await rowsOf(page).first().getAttribute("data-session-id");
  const { parts } = await filmed(page, async () => {
    await archive(first);
    await expect(rowsOf(page)).toHaveCount(count - 1);
  });
  const { seen } = parts.find((part) => part.id === below.id);
  expect([seen[0][1], seen.at(-1)[1]], "from under the view into it").toEqual([false, true]);
  const steps = seen.slice(1).map(([y], i) => y - seen[i][0]);
  expect(Math.max(...steps), "in one direction").toBeLessThanOrEqual(0.5);
  expect(steps.filter((by) => by < -0.5).length, "over several frames").toBeGreaterThan(3);
});

test("what leaves from under a pinned name moves nothing on screen, and the rest only glides", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { add, archive, top, list, count } = await longList(page, `${U}h`);
  const rows = (n) => expect(rowsOf(page)).toHaveCount(n);
  const scrollTo = async (y) => {
    await list.evaluate((el, y) => (el.scrollTop = y), y);
    await page.waitForTimeout(700);
  };
  /** The parts on screen, without those in `gone`: how far each went, and that it only glided there. */
  const ways = (what, { frames, parts }, gone) => {
    expect(frames, what).toBeGreaterThan(5);
    const seen = parts.filter(
      ({ id, seen }) => !gone.includes(id) && seen.some(([, inView]) => inView),
    );
    expect(seen.length, what).toBeGreaterThan(8);
    return seen.map(({ id, seen }) => {
      const tops = seen.map(([y]) => y);
      const [from, to] = [tops[0], tops.at(-1)];
      expect(Math.max(...tops), `${what}: ${id} below its way`).toBeLessThan(
        Math.max(from, to) + 1,
      );
      expect(Math.min(...tops), `${what}: ${id} above its way`).toBeGreaterThan(
        Math.min(from, to) - 1,
      );
      const steps = tops.slice(1).filter((y, i) => Math.abs(y - tops[i]) > 0.5).length;
      if (Math.abs(to - from) > 8) expect(steps, `${what}: ${id} in one step`).toBeGreaterThan(2);
      return to - from;
    });
  };
  const furthest = (all) => Math.max(...all.map(Math.abs));

  const [one, two, three] = [await add(top), await add(top), await add(top)];
  await rows(count + 3);
  await scrollTo(110);
  const both = await filmed(page, async () => {
    await archive(three);
    await archive(two);
    await rows(count + 1);
  });
  expect(furthest(ways("two under the name", both, [three, two]))).toBeLessThan(1);

  // Scrolled by less than a row there is not enough to make up for it: the rest of the way is a glide.
  await scrollTo(16);
  const part = await filmed(page, async () => {
    await archive(one);
    await rows(count);
  });
  const up = ways("near the top", part, [one]);
  expect(Math.min(...up)).toBeLessThan(-8);
  // The pinned name comes off its line, two pixels above its own place.
  expect(Math.max(...up)).toBeLessThan(3);

  // At its end too, where the browser moves the view to the new end by itself: the folder just above
  // the view gets shorter.
  for (let left = count - 1; left > count - 4; left--) {
    await scrollTo(100_000);
    const above = await list.evaluate((el) => {
      const view = el.getBoundingClientRect().top;
      const folders = [...el.querySelectorAll("[data-session-group]")];
      const near = folders.filter((folder) => folder.getBoundingClientRect().bottom < view).at(-1);
      return near.querySelector("[data-session-id]").dataset.sessionId;
    });
    const still = await filmed(page, async () => {
      await archive(above);
      await rows(left);
    });
    expect(furthest(ways("just above, at the end", still, [above]))).toBeLessThan(1);
  }

  // At its end the list gets shorter under the view: what stands above comes down.
  await scrollTo(100_000);
  const last = await rowsOf(page).nth(-2).getAttribute("data-session-id");
  const end = await filmed(page, async () => {
    await archive(last);
    await rows(count - 4);
  });
  const down = ways("at the end", end, [last]);
  expect(Math.max(...down)).toBeGreaterThan(20);
  expect(Math.min(...down)).toBeGreaterThan(-1);
});

/** The top folder of a list brought to eleven conversations: ten and the row that shows the rest. */
async function overTheLimit(page, user) {
  const { add, archive, top, list, count } = await longList(page, user);
  await page.setViewportSize({ width: 1280, height: 900 });
  const added = [];
  for (let k = 0; k < 7; k++) added.push(await add(top));
  await expect(rowsOf(page)).toHaveCount(count + 6);
  const folder = sidebarOf(page).locator("[data-session-group]").first();
  const more = folder.getByRole("button", { name: /^展开其余/ });
  const less = folder.getByRole("button", { name: "收起" });
  await expect(more).toHaveText("展开其余 1 个对话");
  await page.waitForTimeout(700);
  return { add, archive, top, list, folder, more, less, added };
}

test("the row that shows the rest goes with its folder, and leaves where it stood", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { archive, top, add, list, more, less, added } = await overTheLimit(page, `${U}i`);
  const way = ({ parts }, label) => parts.find(({ id }) => id.startsWith(label)).seen;

  // Back at ten there is nothing more to show.
  const gone = await filmed(page, async () => {
    await archive(added.pop());
    await expect(more).toHaveCount(0);
  });
  const tops = way(gone, "展开其余").map(([y]) => y);
  expect(Math.max(...tops.map((y) => Math.abs(y - tops[0]))), "as it leaves").toBeLessThan(2);

  added.push(await add(top));
  await more.click();
  await expect(less).toBeVisible();
  // Under the pointer the list stands still.
  await page.mouse.move(900, 300);
  // And scrolled, by the click or by hand, it makes up for what comes on top.
  await list.evaluate((el) => (el.scrollTop = 0));
  await page.waitForTimeout(700);
  const open = await filmed(page, async () => {
    added.push(await add(top));
    await expect(rowsOf(page)).toHaveCount(14 * 4 + 8);
  });
  const down = way(open, "收起").map(([y]) => y);
  const steps = down.slice(1).map((y, i) => y - down[i]);
  expect(down.at(-1) - down[0], "one row down").toBeGreaterThan(25);
  expect(Math.min(...steps), "in one direction").toBeGreaterThan(-0.5);
  expect(steps.filter((by) => by > 0.5).length, "over several frames").toBeGreaterThan(3);
});

test("the keyboard stays in the list when the row it is on leaves", async ({ page }) => {
  test.setTimeout(120_000);
  const { archive, add, top, folder, more, less, added } = await overTheLimit(page, `${U}j`);
  const rows = folder.getByTestId("session-row");
  // Past the last conversation and its own button.
  const goTo = async (button) => {
    await rows.last().focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(button).toBeFocused();
  };
  // Under the keyboard the list stands still. It catches up once the pointer moves elsewhere.
  let x = 900;
  const elsewhere = () => page.mouse.move(++x, 300);

  // A count that changes is no other row.
  await goTo(more);
  added.push(await add(top));
  await elsewhere();
  await expect(more).toHaveText("展开其余 2 个对话");
  await expect(more).toBeFocused();

  // The rest comes where the row was, and "show less" gives its place back to it.
  await page.keyboard.press("Enter");
  await expect(less).toBeVisible();
  await expect(rows).toHaveCount(12);
  await expect(rows.nth(10)).toBeFocused();
  await goTo(less);
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(10);
  await expect(more).toBeFocused();

  await archive(added.pop());
  await archive(added.pop());
  await elsewhere();
  await expect(more).toHaveCount(0);
  await expect(rows.last()).toBeFocused();
});
