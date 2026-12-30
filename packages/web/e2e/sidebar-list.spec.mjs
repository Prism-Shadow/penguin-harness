/**
 * The conversation list in a real browser: what the unit tests cannot see of it.
 *
 * Seeded: a folder of 70 conversations whose oldest is titled "Harbour lights", so no first page
 * holds it, and a folder of three.
 *
 * - One click shows a long folder whole, and the search finds what the list never loaded.
 * - A conversation that finishes while the reader is elsewhere stands out until it is opened.
 * - No row changes its place for a start, nor while the pointer is on the list, or a press would
 *   open or archive another conversation. What came or went meanwhile shows once the pointer is gone.
 * - A row that rises out of a scrolled list leaves the others where they are.
 * - A conversation opened from elsewhere shows its row; a click on one moves nothing.
 * - A conversation and a folder are put in order by hand, and the order is kept.
 * - An archive takes its own row alone and can be undone; a deletion opens the newest one.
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
/** Set as the data is made: the conversation the run belongs to, the oldest one, the two folders. */
let run = null;
let oldest = null;
let many = null;
let few = null;
/** Makes one conversation in a folder. */
let create = null;
let ctx = null;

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
  create = async (workspace) => {
    const res = await ctx.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { workspace },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    return (await res.json()).session.sessionId;
  };
  many = await folder("many");
  oldest = await create(many);
  const renamed = await ctx.patch(`${BASE}/api/sessions/${oldest}`, {
    data: { title: OLDEST },
  });
  expect(renamed.ok(), "rename").toBeTruthy();
  // Only the oldest has to come first.
  for (let left = MANY - 1; left > 0; left -= 10)
    await Promise.all(Array.from({ length: Math.min(10, left) }, () => create(many)));
  few = await folder("few");
  run = await create(few);
  const named = await ctx.patch(`${BASE}/api/sessions/${run}`, {
    data: { title: FINISHES },
  });
  expect(named.ok(), "rename").toBeTruthy();
  // The app opens on the newest, and a reply on screen is read.
  for (let i = 0; i < 2; i++) await create(few);
});
test.afterAll(() => ctx?.dispose());

const sidebarOf = (page) => page.getByRole("complementary");
const rowsOf = (page) => sidebarOf(page).locator('[data-testid="session-row"]');

async function openList(page, prefs = {}) {
  await login(page.request, U, P);
  await setAccountPrefs(page.request, { lang: "zh", textSize: "m", ...prefs });
  await page.goto(`${BASE}/chat`);
  // Each folder's first page, the short ones whole.
  await expect(rowsOf(page)).toHaveCount(FIRST_PAGE + 3);
  // The rows' entrance is over once nothing in the column animates.
  await page.waitForFunction(() =>
    document
      .querySelector('[data-sidebar="content"]')
      ?.getAnimations({ subtree: true })
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );
}

test("one click shows a long folder whole", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openList(page);
  const more = sidebarOf(page).getByRole("button", { name: /展开其余/ });
  await expect(more).toHaveCount(1);
  await more.click();
  await expect(rowsOf(page)).toHaveCount(MANY + 3);
  await expect(more).toHaveCount(0);
  await expect(sidebarOf(page).getByText(OLDEST)).toHaveCount(1);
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
  const task = await page.request.post(`${BASE}/api/sessions/${run}/tasks`, {
    data: { input: [{ type: "text", text: "slow text test" }] },
  });
  expect(task.ok(), await task.text()).toBeTruthy();
  await expect(row.locator('[data-glyph="running"]')).toBeVisible();
  const unread = row.locator('[data-glyph="unread"]');
  await expect(unread).toBeVisible({ timeout: 40_000 });
  await expect(row).toHaveAccessibleName(/未读/);
  await row.click();
  await expect(unread).toHaveCount(0);
});

/** Opens a conversation the way a link or another part of the app does: not from the list. */
const openElsewhere = (page, sessionId) =>
  page.evaluate((id) => {
    history.pushState({}, "", `/chat/${id}`);
    dispatchEvent(new PopStateEvent("popstate", { state: {} }));
  }, sessionId);

test("a conversation opened from elsewhere shows its row, and a click moves nothing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await openList(page);
  const folder = sidebarOf(page).getByRole("button", {
    name: "many",
    exact: true,
  });
  await folder.click();
  await expect(rowsOf(page)).toHaveCount(3);

  // Far past its folder's first page, in a folder that is closed.
  await openElsewhere(page, oldest);
  await expect(folder).toHaveAttribute("aria-expanded", "true");
  await expect(rowsOf(page)).toHaveCount(FIRST_PAGE + 1 + 3);
  const shown = rowsOf(page).filter({ hasText: OLDEST });
  await expect(shown).toHaveAttribute("aria-current", "page");
  await expect(shown).toBeInViewport({ ratio: 1 });

  // Another conversation, clicked in the list: every row stays, this one too.
  await page.waitForTimeout(500);
  const tops = () =>
    rowsOf(page).evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().top));
  const before = await tops();
  await rowsOf(page).filter({ hasNotText: OLDEST }).last().click();
  await expect(shown).not.toHaveAttribute("aria-current", "page");
  await page.waitForTimeout(700);
  expect(await tops()).toEqual(before);
});

test("a row that rises out of a scrolled list leaves the others in their places", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 520 });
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
    return {
      rises: rows[5].dataset.sessionId,
      stays: rows[7].dataset.sessionId,
    };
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
  await expect(first.first()).toHaveAttribute("data-session-id", rises, {
    timeout: 60_000,
  });
  await page.waitForTimeout(600);
  expect(await place()).toEqual(before);
});

// It leaves other conversations in the folder "few" than it found, and as many.
test("no row leaves its place for a start, nor under the pointer", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1200 });
  await openList(page);
  const folder = sidebarOf(page)
    .locator("[data-group-key]")
    .filter({
      has: page.locator("[data-session-group-head]", { hasText: "few" }),
    });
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
  await expect(row.locator('[data-glyph="unread"]')).toBeVisible({
    timeout: 40_000,
  });
  await page.waitForTimeout(800);
  expect(await order()).toEqual(before);

  // Then the list catches up: one row comes in, one rises.
  await page.mouse.move(900, 600);
  await expect.poll(async () => (await order()).toSorted()).toEqual([came, ...before].toSorted());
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

test("a conversation and a folder are put in order by hand", async ({ page }) => {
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
  await page.waitForTimeout(500);
  await page.mouse.up();
  await expect.poll(ids).toEqual([second, third, first]);
  await expect(hand).toHaveCount(0);

  // Called off, it goes home.
  await take(page, rows.nth(0), last);
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await expect(hand).toHaveCount(0);
  await page.mouse.up();
  expect(await ids()).toEqual([second, third, first]);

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
  await page.mouse.up();
  await expect(rows.first()).toBeVisible();
  const moved = before.with(at, before[target]).with(target, "few");
  await expect.poll(folders).toEqual(moved);

  await page.reload();
  await expect.poll(folders).toEqual(moved);
  expect(await ids()).toEqual([second, third, first]);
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
    const named = await page.request.patch(`${BASE}/api/sessions/${id}`, {
      data: { title },
    });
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
  // By script: a click would take the pointer off the list, and a key elsewhere counts as leaving it.
  await page.getByRole("button", { name: /^撤销/ }).evaluate((button) => button.click());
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
