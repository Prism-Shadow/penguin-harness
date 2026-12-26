/**
 * In a window without room for the sidebar, a conversation and its open side panel, changing pages
 * never folds the sidebar: the list one chooses in stays, and the panel is kept back until its
 * button is pressed or the window has room for both. With the sidebar folded for a panel, a page
 * without one brings it back. Nothing slides on the way.
 *
 * Every painted frame is read between its layout and its paint (an observer made in the frame's
 * own callback runs behind the app's): the sidebar's width, how much is drawn of what only one of
 * its states shows, the card under the page, the row's own buttons, and for each page drawn its text
 * column and where its title starts.
 * Together they are the frame's picture, and each frame of a change is the picture of the page
 * before it at rest or that of the page after it, once and for all.
 *
 * - From the panel by the command palette, by a click in the list, back, forward, and five clicks
 *   faster than a page loads; the same against Agents, a page without docks.
 * - At 1080 px, and on both sides of the width from which there is room (1126 px, with the
 *   sidebar's own 320), in the desktop window and in a browser.
 * - A reload shows the panel as it was; a wider window brings one that is kept back.
 * - A panel that opens by itself (a subagent at work) is kept back in the same way.
 * - The sidebar opened by hand where there is no room for both takes the panel's place, after a
 *   reload too. The panel comes back with a wider window, with its button, or as the sidebar goes
 *   by hand, and is never drawn under its least width.
 * - New chat has the button too, and it says that its panel is kept back.
 * - What is kept back stays so while the window gets narrower and wide again, and is so too in the
 *   conversation that takes the place of a deleted one, right after a reload.
 * - A window dragged narrower and wider with the panel open folds the sidebar once on the way down
 *   and brings it back once on the way up, and not for a wider window that lasts a moment.
 * - The fold button, and opening and closing the panel by hand, still move the sidebar with a motion.
 * - The list is where it was left when the sidebar comes back, or as much further as shows the row
 *   of the conversation, in its first frame.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { standInBridge } from "./window-bridge.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
const HEIGHT = 720;

const TITLES = { panel: "Harbour notes", plain: "Meadow notes" };

/**
 * Two short conversations of a new account, after so many `older` ones; answers their ids by name,
 * and how to `start` more.
 */
async function setUp(page, account, older = 0) {
  await provisionAndLogin(page.request, `${account}${process.pid}`, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 1_000_000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const start = async (title, text, approvalMode) => {
    const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
      data: { ...MODEL, approvalMode },
    });
    expect(made.ok(), await made.text()).toBeTruthy();
    const id = (await made.json()).session.sessionId;
    const sent = await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
      data: { input: [{ type: "text", text }] },
    });
    expect(sent.ok(), await sent.text()).toBeTruthy();
    await page.request.patch(`${BASE}/api/sessions/${id}`, { data: { title } });
    return id;
  };
  for (let i = 1; i <= older; i++) await start(`Older notes ${i}`, "Older words", "allow-all");
  const ids = { start };
  for (const [name, title] of Object.entries(TITLES))
    ids[name] = await start(title, `${title}, some words to read here`, "allow-all");
  return ids;
}

/** Enter in the palette, on the conversation it has found; the palette is not looked at. */
async function byPalette(page, name) {
  await page.keyboard.press("ControlOrMeta+K");
  const palette = page.getByRole("dialog");
  await palette.getByRole("combobox").fill(TITLES[name]);
  const found = palette.getByRole("option", { name: TITLES[name] }).first();
  await expect(found).toHaveAttribute("aria-selected", "true", { timeout: 60_000 });
  return () => page.keyboard.press("Enter");
}

/** Reads each painted frame until `window.__frames()`; ready with the first, which is from before. */
const watch = (page) =>
  page.evaluate(() => {
    const frames = [];
    let on = true;
    let motions = 0;
    const count = ({ target, propertyName }) => {
      if (propertyName === "--fold" && target.dataset.slot === "shell-card") motions++;
    };
    document.addEventListener("transitionrun", count);
    const left = (el) => (el ? Math.round(el.getBoundingClientRect().left) : null);
    /** Its first words' or first control's place: what a reader sees move. */
    const title = (slot) => {
      const bar = slot.querySelector(".pk-chat-header, .pk-page-header");
      return left(
        [...(bar?.querySelectorAll("*") ?? [])].find(
          (el) => !el.childElementCount && el.textContent.trim() && el.getClientRects().length > 0,
        ),
      );
    };
    const read = () => {
      const frame = { on: null, pages: {}, motions };
      for (const slot of document.querySelectorAll("[data-workspace-page], [data-page-route]")) {
        const strength = Number(getComputedStyle(slot).opacity);
        if (!slot.offsetWidth || getComputedStyle(slot).visibility === "hidden") continue;
        const name = slot.dataset.workspacePage?.slice(5) ?? "route";
        if (slot.matches("[data-pane], [data-page-route]")) frame.on = name;
        const column = slot.querySelector("[data-session-column], .pk-page-bar") ?? slot;
        const width = Math.round(column.getBoundingClientRect().width);
        if (strength > 0) frame.pages[name] = `from ${left(column)}, ${width} wide, ${title(slot)}`;
      }
      if (frame.on === null) return;
      const sidebar = document.querySelector('[data-slot="sidebar-container"]');
      const card = document.querySelector('[data-slot="shell-card"]').getBoundingClientRect();
      frame.sidebar = JSON.stringify({
        width: Math.round(sidebar.getBoundingClientRect().width),
        card: [card.left, card.top].map(Math.round),
        buttons: [...document.querySelectorAll(".shell-nav-line button")].map(left),
      });
      const list = document.querySelector(
        '[data-sidebar-layout="expanded"] [data-slot="sidebar-content"]',
      );
      // Folded away its contents are skipped, and it reads as if it had none.
      // Folded, the box stays for the icons in it, and the conversations are away.
      const rows = list?.querySelector("[data-list]");
      const away = rows && getComputedStyle(rows).contentVisibility === "hidden";
      frame.list = away ? null : (list?.scrollTop ?? null);
      frames.push(frame);
    };
    window.__frames = () => {
      on = false;
      document.removeEventListener("transitionrun", count);
      return frames;
    };
    return new Promise((ready) => {
      const tick = () => {
        if (!on) return;
        const observer = new ResizeObserver(() => {
          observer.disconnect();
          read();
          if (frames.length > 0) ready();
        });
        observer.observe(document.documentElement);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  });

/** The frames painted while `act` runs and until the page has been still for a while. */
async function during(page, act) {
  await watch(page);
  await act();
  await page.waitForTimeout(900);
  return page.evaluate(() => window.__frames());
}

const shows = (frame) => JSON.stringify([frame.sidebar, frame.pages]);
/** The width one sees: up to where the card starts. The hidden column keeps its own. */
const width = ({ sidebar }) => JSON.parse(sidebar).card[0];
const pane = (page, id) => page.locator(`[data-workspace-page="chat:${id}"][data-pane]`);
const row = (page, id) => page.locator(`[data-slot=sidebar] [data-session-id="${id}"]`).first();
const move = (page, by) => page.evaluate((by) => history.go(by), by);
/** To an address, as a link in the app goes. */
const goTo = (page, path) =>
  page.evaluate((to) => {
    history.pushState({ ...history.state, key: to }, "", to);
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  }, path);
const chat = (id) => `${BASE}/chat/${id}`;

for (const [where, size] of [
  ["the desktop window", 1080],
  ["the desktop window", 1125],
  ["the desktop window", 1126],
  ["a browser", 1080],
])
  test(`${where}, ${size} px: a change of page never folds the sidebar`, async ({ page }) => {
    test.setTimeout(480_000);
    if (where !== "a browser") await page.addInitScript(standInBridge);
    const roomy = size >= 1126;
    // The panel is opened where there is room for it and the sidebar.
    await page.setViewportSize({ width: 1440, height: HEIGHT });
    const { panel, plain } = await setUp(page, `step${size}${where.at(-1)}`);
    await page.goto(chat(panel));
    const toggle = pane(page, panel).getByTestId("dock-toggle-right");
    await toggle.click();
    const dock = pane(page, panel).locator('[data-position="right"][data-open="true"]');
    await expect(dock).toBeVisible();
    await page.setViewportSize({ width: size, height: HEIGHT });

    /** Each page at rest: read once, held against in every frame after. */
    const rest = {};
    const read = async (name) => {
      await expect(page.locator(".pk-chat-header, .pk-page-header").first()).toBeVisible();
      await page.waitForTimeout(1200);
      rest[name] = (await during(page, async () => {})).at(-1);
    };
    const agents = page.locator('[data-slot=sidebar] a[href="/agents"]').first();
    // The panel beside it, the sidebar is hidden where there is no room for both.
    await goTo(page, "/agents");
    await read("agents");
    await row(page, plain).click();
    await read("plain");
    await row(page, panel).click();
    await expect(toggle).toHaveAccessibleName(roomy ? /^右侧栏$/ : /此对话已打开/);
    await expect(dock).toHaveCount(roomy ? 1 : 0);
    await read("chosen");
    await page.reload();
    await expect(dock).toBeVisible();
    await read("panel");
    expect(width(rest.panel) < width(rest.plain), "folded for the panel").toBe(!roomy);
    expect(width(rest.chosen), "the list stays").toBe(width(rest.plain));

    /** `on` is the way there: the pages that may be seen, each until the next is. */
    const check = async (what, act, ...on) => {
      const frames = (await during(page, act)).map(shows);
      const seen = frames.filter((frame, i) => frame !== frames[i - 1]);
      const may = on.map((name) => shows(rest[name]));
      expect.soft(seen.at(-1), `${what}: at the end`).toBe(may.at(-1));
      expect.soft(seen.length, `${what}: pictures`).toBeLessThanOrEqual(on.length);
      expect
        .soft(
          seen.filter((frame) => !may.includes(frame)),
          what,
        )
        .toEqual([]);
    };
    await check("from the panel, by the palette", await byPalette(page, "plain"), "panel", "plain");
    await check("to it, by the palette", await byPalette(page, "panel"), "plain", "chosen");
    await check("back", () => move(page, -1), "chosen", "plain");
    await row(page, panel).hover();
    await check("by a click in the list", () => row(page, panel).click(), "plain", "chosen");
    await check("back again", () => move(page, -1), "chosen", "plain");
    await check("forward", () => move(page, 1), "plain", "chosen");
    const quick = async () => {
      for (const id of [plain, panel, plain, panel, plain]) {
        await row(page, id).click({ noWaitAfter: true });
        await page.waitForTimeout(60);
      }
    };
    const there = ["chosen", "plain"];
    await check("five quick clicks", quick, ...there, ...there, ...there);
    await check("to a page without docks", () => agents.click(), "plain", "agents");
    await row(page, panel).click();
    await expect(pane(page, panel)).toBeVisible();
    await page.waitForTimeout(900);
    if (roomy) return;

    // A person's own press is a motion still, right after a change that had none.
    const byHand = async (what, act, at) => {
      const last = (await during(page, act)).at(-1);
      expect(last.motions, `${what}: the sidebar moves there`).toBeGreaterThan(0);
      expect(last.sidebar, what).toBe(rest[at].sidebar);
    };
    await byHand("the panel by its button", () => toggle.click(), "panel");
    const toAgents = () => goTo(page, "/agents");
    await check("from the panel to a page without docks", toAgents, "panel", "agents");
    await check("back from it", () => move(page, -1), "agents", "chosen");
    await page.setViewportSize({ width: 1440, height: HEIGHT });
    await expect(dock, "a wider window brings it").toBeVisible();
    await page.waitForTimeout(900);
    const narrower = () => page.setViewportSize({ width: size, height: HEIGHT });
    await byHand("the window narrower, with both open", narrower, "panel");
    const unfold = page.getByRole("button", { name: "展开侧栏" });
    await byHand("unfolded by hand", () => unfold.click(), "plain");
    // The panel went for it, and is away there still after a visit elsewhere.
    await expect(toggle).toHaveAccessibleName(/此对话已打开/);
    await page.waitForTimeout(900);
    await check("from the sidebar's turn", () => row(page, plain).click(), "chosen", "plain");
    await check("back to it", () => row(page, panel).click(), "plain", "chosen");
    await byHand("the panel by its button again", () => toggle.click(), "panel");
    await byHand("the panel closed by hand", () => toggle.click(), "plain");
  });

test("a docked app leaves from where it stood, and is kept back on the way back", async ({
  page,
}) => {
  test.setTimeout(480_000);
  // Low enough for the list to scroll, and to have room for one row under its headings.
  await page.setViewportSize({ width: 1080, height: 361 });
  const { panel, plain } = await setUp(page, "stepdocked", 2);
  await page.goto(chat(plain));
  await expect(row(page, panel)).toBeVisible();
  const list = page.locator('[data-sidebar-layout="expanded"] [data-slot="sidebar-content"]');
  await list.evaluate((el) => (el.scrollTop = 1000));

  await goTo(page, `/models?beside=${panel}`);
  const app = page.locator('[data-workspace-page="app:system_agent/models"]');
  const toggle = pane(page, panel).getByTestId("dock-toggle-right");
  await expect(toggle, "nothing folds the sidebar").toHaveAccessibleName(/此对话已打开/);
  // Its rows are held in their place while what stands above them comes in, until it folds.
  const folding = await during(page, () => toggle.click());
  const left = folding.map((frame) => frame.list).findLast((top) => top !== null);
  expect(left, "the list scrolls").toBeGreaterThan(0);
  await expect(app).toHaveAttribute("data-pane", "right");
  await expect(app.getByRole("heading").first()).toBeVisible();
  await page.waitForTimeout(1500);
  const stood = (await during(page, async () => {})).at(-1).pages;
  expect(Object.keys(stood), "the conversation and the app beside it").toHaveLength(2);

  const frames = await during(page, () => move(page, -1));
  expect(frames.at(-1).on).toBe(plain);
  for (const [name, place] of Object.entries(stood)) {
    const places = frames.map(({ pages }) => pages[name]).filter(Boolean);
    expect.soft([...new Set(places)], `${name}, to its last frame`).toEqual([place]);
  }
  const lists = (seen) => [
    ...new Set(seen.filter(({ on, list }) => on === plain && list !== null).map((f) => f.list)),
  ];
  // Where it was left, or as much further as shows the row of the conversation.
  const [place, ...moved] = lists(frames);
  expect(place, "the list, from its first frame").toBeGreaterThan(0);
  expect(moved, "the list, after it").toEqual([]);

  await goTo(page, "/settings");
  await expect(page).toHaveURL(/\/settings/);
  await expect(row(page, plain)).toHaveCount(0);
  await page.waitForTimeout(900);
  const back = await during(page, () => move(page, -1));
  expect(lists(back), "the list, back from the settings").toEqual([place]);

  // Between two conversations: the sidebar comes back with the row in view, and stands.
  await row(page, panel).click();
  await expect(toggle).toHaveAccessibleName(/此对话已打开/);
  await list.evaluate((el) => (el.scrollTop = 1000));
  const bottom = await list.evaluate((el) => el.scrollTop);
  await toggle.click();
  await expect(page.locator(".ui-shell")).toHaveAttribute("data-sidebar", "collapsed");
  await page.waitForTimeout(900);
  const chosen = await during(page, await byPalette(page, "plain"));
  expect(chosen.at(-1).on).toBe(plain);
  expect(lists(chosen), "the list, in one place").toHaveLength(1);
  expect(lists(chosen)[0], "as far as its row needs").toBeLessThan(bottom);
});

test("the panel of a subagent at work is kept back until it is asked for", async ({ page }) => {
  test.setTimeout(480_000);
  await page.setViewportSize({ width: 1080, height: HEIGHT });
  const { plain, start } = await setUp(page, "stepsubagent");
  const busy = await start("Tide tables", "run a subagent", "always-ask");
  // The subagent itself is let through; it stays at work, since its own command waits to be.
  await expect(async () => {
    const answer = await page.request.post(
      `${BASE}/api/sessions/${busy}/approvals/toolu_mock_sub`,
      { data: { decision: "allow" } },
    );
    expect(answer.ok(), await answer.text()).toBeTruthy();
  }).toPass();
  await page.goto(chat(plain));
  await expect(row(page, busy)).toBeVisible();
  const [before] = await during(page, async () => {});

  const toggle = pane(page, busy).getByTestId("dock-toggle-right");
  const frames = await during(page, async () => {
    await row(page, busy).click();
    await expect(toggle, "opened by itself").toHaveAccessibleName(/有待审批 · 此对话已打开/);
  });
  expect(frames.at(-1).on).toBe(busy);
  expect([...new Set(frames.map(({ sidebar }) => sidebar))], "the sidebar").toEqual([
    before.sidebar,
  ]);

  await toggle.click();
  await expect(page.getByRole("tab", { name: "Agent 面板", selected: true })).toBeVisible();
  await expect(page.locator(".ui-shell")).toHaveAttribute("data-sidebar", "collapsed");
});

test("a panel is not brought by a narrower window, nor by deleting the conversation on screen", async ({
  page,
}) => {
  test.setTimeout(480_000);
  await page.setViewportSize({ width: 1440, height: HEIGHT });
  const { start, plain } = await setUp(page, "stepaway");
  const third = await start("Tide tables", "Tide tables, some words to read here", "allow-all");
  // The last to have been at work takes the place of a deleted one.
  for (const id of [plain, third])
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`${BASE}/api/sessions/${id}`)).json()).session.status,
      )
      .toBe("idle");
  const panel = await start("Harbour, again", "Harbour, some words to read here", "allow-all");
  await page.goto(chat(panel));
  await pane(page, panel).getByTestId("dock-toggle-right").click();
  const dock = pane(page, panel).locator('[data-testid="dock"][data-open="true"]');
  await expect(dock).toBeVisible();
  await row(page, plain).click();
  await expect(pane(page, plain)).toBeVisible();
  await expect(pane(page, panel)).toHaveCount(0);
  await page.setViewportSize({ width: 1080, height: HEIGHT });
  await row(page, panel).click();
  const kept = pane(page, panel).getByRole("button", { name: /此对话已打开/ });
  await expect(kept).toBeVisible();

  const narrower = await during(page, async () => {
    for (const width of [1060, 1040, 1026, 1022, 1000]) {
      await page.setViewportSize({ width, height: HEIGHT });
      await page.waitForTimeout(100);
    }
  });
  expect(narrower.length).toBeGreaterThan(0);
  await expect(dock).toHaveCount(0);
  await expect(kept).toBeVisible();
  await page.setViewportSize({ width: 1080, height: HEIGHT });
  await page.waitForTimeout(900);
  await expect(dock).toHaveCount(0);
  await expect(kept).toBeVisible();
  const [wide] = await during(page, async () => {});

  const here = async () => {
    await page.getByRole("alertdialog").getByRole("button", { name: "删除", exact: true }).click();
  };
  const elsewhere = () => page.request.delete(`${BASE}/api/sessions/${third}`);
  // Deleted elsewhere, a conversation stays on screen and says so, with the words not yet sent.
  const saysSo = pane(page, third).getByText("这个对话已被删除");
  for (const [gone, remove, next, shown] of [
    [plain, here, panel, kept],
    [third, elsewhere, third, saysSo],
  ]) {
    await row(page, gone).click();
    await expect(pane(page, gone)).toBeVisible();
    await page.reload();
    await expect(row(page, gone)).toBeVisible();
    if (remove === here) {
      await row(page, gone).click({ button: "right" });
      await page.getByRole("menuitem", { name: /^删除/ }).click();
    }
    const frames = await during(page, async () => {
      await remove();
      await expect(shown).toBeVisible();
    });
    expect(frames.at(-1).on).toBe(next);
    expect([...new Set(frames.map(width))], "the sidebar").toEqual([width(wide)]);
  }
});

test("a window being dragged changes the sidebar once each way", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: HEIGHT });
  const { panel } = await setUp(page, "stepdrag");
  await page.goto(chat(panel));
  const toggle = pane(page, panel).getByTestId("dock-toggle-right");
  await toggle.click();
  const dock = pane(page, panel).locator('[data-testid="dock"][data-open="true"]');
  await expect(dock).toBeVisible();
  await page.waitForTimeout(900);
  const drag = (from, to) =>
    during(page, async () => {
      const step = Math.sign(to - from) * 20;
      for (let width = from; width !== to + step; width += step) {
        await page.setViewportSize({ width, height: HEIGHT });
        // As slow as a hand: the sidebar comes back for a width that lasts (WIDTH_LASTS_MS, 150).
        await page.waitForTimeout(50);
      }
    });
  const [open] = await during(page, async () => {});

  // Past the width where the sidebar has no room, and the one where both docks become one.
  const down = (await drag(1440, 1000)).at(-1);
  expect([down.motions, width(down) < width(open)], "narrower").toEqual([1, true]);
  const up = (await drag(1000, 1440)).at(-1);
  expect([up.motions, width(up)], "wider").toEqual([1, width(open)]);
  await expect(dock).toBeVisible();

  // A wider window has to last before the sidebar comes back.
  await drag(1440, 1080);
  const moment = await during(page, () =>
    page.evaluate(async () => {
      const own = Object.getOwnPropertyDescriptor(window, "innerWidth");
      Object.defineProperty(window, "innerWidth", { configurable: true, get: () => 1440 });
      dispatchEvent(new Event("resize"));
      await new Promise((done) => setTimeout(done, 50));
      Object.defineProperty(window, "innerWidth", own);
      dispatchEvent(new Event("resize"));
    }),
  );
  expect(moment.at(-1).motions, "a wider window for a moment").toBe(0);
  await drag(1080, 1440);

  // At once where both docks are one, the sidebar has room; on the way back the panel waits for it.
  await page.setViewportSize({ width: 1000, height: HEIGHT });
  await page.waitForTimeout(900);
  expect(width((await during(page, async () => {})).at(-1)), "a jump").toBe(width(open));
  const wider = (await drag(1000, 1440)).at(-1);
  expect([wider.motions, width(wider)], "from the one dock").toEqual([0, width(open)]);
  await expect(dock).toBeVisible();

  // Unfolded by hand where there is no room for both, the sidebar takes the panel's place, over a
  // reload too; a wider window brings the panel beside it.
  const shell = page.locator(".ui-shell");
  const kept = pane(page, panel).getByRole("button", { name: /此对话已打开/ });
  const unfold = async () => {
    await page.getByRole("button", { name: "展开侧栏" }).click();
    await expect(kept).toBeVisible();
    await expect(dock).toHaveCount(0);
    await page.waitForTimeout(900);
  };
  await drag(1440, 1080);
  await unfold();
  await page.reload();
  await expect(kept).toBeVisible();
  await page.waitForTimeout(900);
  expect(width((await during(page, async () => {})).at(-1)), "after a reload").toBe(width(open));
  await expect(dock).toHaveCount(0);
  const both = (await drag(1080, 1200)).at(-1);
  expect([both.motions, width(both)], "room for both").toEqual([0, width(open)]);
  await expect(dock).toBeVisible();
  expect((await dock.boundingBox()).width).toBeGreaterThanOrEqual(320);

  // The last press wins: the sidebar's, the panel's, and the sidebar's again, which gives it back.
  await drag(1200, 1080);
  await expect(shell).toHaveAttribute("data-sidebar", "collapsed");
  await unfold();
  await toggle.click();
  await expect(dock).toBeVisible();
  await expect(shell).toHaveAttribute("data-sidebar", "collapsed");
  await page.waitForTimeout(900);
  await unfold();
  await page.getByRole("button", { name: "收起侧栏" }).click();
  await expect(dock).toBeVisible();
  await expect(shell).toHaveAttribute("data-sidebar", "collapsed");
});

test("New chat says that its panel is kept back", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: HEIGHT });
  const { plain } = await setUp(page, "stepdraft");
  const newChat = page.locator("[data-slot=sidebar]").getByRole("button", { name: "新建对话" });
  await page.goto(chat(plain));
  await newChat.first().click();
  await expect(page).toHaveURL(/\/chat\/new/);
  const button = page.getByTestId("dock-toggle-right");
  const shown = button.filter({ visible: true });
  // The conversation stands in until New chat is drawn, with a button of its own.
  await expect(shown).toHaveCount(1);
  await expect(shown).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("ControlOrMeta+Alt+2");
  const dock = page.locator('[data-position="right"][data-open="true"]');
  await expect(dock).toBeVisible();
  await expect(shown, "the panel is there").toHaveAttribute("aria-pressed", "true");

  await row(page, plain).click();
  await expect(pane(page, plain)).toBeVisible();
  const place = async () => {
    const box = await button.filter({ visible: true }).boundingBox();
    return Math.round(box.x);
  };
  await page.setViewportSize({ width: 1080, height: HEIGHT });
  const there = await place();
  await newChat.first().click();
  await expect(page.getByRole("button", { name: /此对话已打开/ })).toBeVisible();
  await expect(button.filter({ visible: true })).toHaveCount(1);
  await expect(dock).toHaveCount(0);
  expect(await place(), "where a conversation has it").toBe(there);
  await button.filter({ visible: true }).click();
  await expect(dock).toBeVisible();

  // Where the window's own buttons stand at the row's end, it keeps clear of them, and is pressed.
  await page.addInitScript(standInBridge);
  await page.addInitScript(() => (window.penguinWindow.platform = "win32"));
  await page.goto(chat(plain));
  const beside = await place();
  await newChat.first().click();
  await expect(page.getByRole("button", { name: /此对话已打开/ })).toBeVisible();
  await expect(button.filter({ visible: true })).toHaveCount(1);
  expect(await place(), "beside the window's buttons").toBe(beside);
  const drags = button.filter({ visible: true }).locator("xpath=ancestor::*[@data-no-drag]");
  await expect(drags).toHaveCSS("-webkit-app-region", "no-drag");
  await button.filter({ visible: true }).click();
  await expect(dock).toBeVisible();
});
