/**
 * A conversation's side and bottom panels belong to it: they are there when it comes on screen and
 * go when it goes. Only a person's own press opens or closes one with a motion.
 *
 * Every frame is read as it is painted (painted-frames.mjs). For each conversation drawn in it, the
 * one leaving included, the reading holds the size of its panel and the width its header has beside
 * it.
 *
 * Scenarios, for the right and the bottom panel, on the first visit and again:
 * - A conversation whose panel is open comes on screen with it, at its full size.
 * - The conversation being left keeps its panel, and what it shows, for as long as it is drawn;
 *   without a panel of its own it never shows the other one's.
 * - Pressing the panel's button in a conversation come back to still opens and closes it with a
 *   motion, and that motion is not played again on the next visit.
 * - Coming back to a conversation from a page without one (Agents), where it was kept: its panel
 *   is there in the first frame, and what it holds is the element that was there before.
 * - A conversation left with its terminal open keeps its own shell's tab and text to the last frame,
 *   however fast the server answers, and from the switch on nothing is asked in its name and no
 *   shell is started for the conversation come to, which has none.
 * - A conversation left with a page in each of its panels has both back, none of them goes to the
 *   one come to, and both take a press and the keyboard.
 * - With a page in each panel, a press in one is taken at any moment after a press in the other.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { watchApi } from "./api-socket.mjs";
import { paintedFrames } from "./painted-frames.mjs";
import { moveDock } from "./move-dock.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };

test.use({ viewport: { width: 1440, height: 860 } });
test.beforeEach(({ page }) => page.addInitScript(paintedFrames));

/** Three empty conversations of a new account; answers their ids by name. */
async function setUp(page, name) {
  await provisionAndLogin(page.request, `${name}${process.pid}`, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 1_000_000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const ids = {};
  for (const title of ["files", "start", "plain"]) {
    const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
      data: { ...MODEL, approvalMode: "allow-all" },
    });
    expect(made.ok(), await made.text()).toBeTruthy();
    ids[title] = (await made.json()).session.sessionId;
    const sent = await page.request.post(`${BASE}/api/sessions/${ids[title]}/tasks`, {
      data: { input: [{ type: "text", text: `${title}, some words to read here` }] },
    });
    expect(sent.ok(), await sent.text()).toBeTruthy();
    await page.request.patch(`${BASE}/api/sessions/${ids[title]}`, { data: { title } });
  }
  return ids;
}

const pane = (page, id) => page.locator(`[data-workspace-page="chat:${id}"][data-pane]`);
const row = (page, id) => page.locator(`[data-slot=sidebar] [data-session-id="${id}"]`).first();

/** Reads each frame's drawn conversations until `stop()`. */
const watch = (page) =>
  page.evaluate(() => {
    const frames = [];
    const read = () => {
      const frame = {};
      for (const slot of document.querySelectorAll('[data-workspace-page^="chat:"]')) {
        const column = slot.querySelector("[data-session-column]");
        const box = column?.getBoundingClientRect();
        if (!box?.width || Number(getComputedStyle(slot).opacity) === 0) continue;
        const dock = (at) => slot.querySelector(`[data-testid="dock"][data-position="${at}"]`);
        const shown = slot.querySelector("[data-dock-panel]:not([hidden])");
        frame[slot.dataset.workspacePage.slice(5)] = {
          column: Math.round(box.width),
          right: Math.round(dock("right")?.getBoundingClientRect().width ?? 0),
          bottom: Math.round(dock("bottom")?.getBoundingClientRect().height ?? 0),
          panel: shown?.innerText.trim() ? shown.dataset.dockPanel : null,
          bodies: slot.querySelectorAll("[data-dock-panel]").length,
          shell: shown?.querySelector('[data-testid="terminal-panel"]')?.innerText.trim(),
        };
      }
      if (Object.keys(frame).length > 0) frames.push(frame);
    };
    const stop = window.__painted(read);
    window.__frames = () => {
      stop();
      return frames;
    };
  });

/** The frames painted while `act` runs and until the page has been still for a while. */
async function during(page, act) {
  await watch(page);
  await act();
  await page.waitForTimeout(800);
  return page.evaluate(() => window.__frames());
}

/** Where a conversation drawn on the way is not as it stays at rest (`stands`, by id). */
function wrong(frames, stands) {
  const found = [];
  for (const [i, frame] of frames.entries())
    for (const [id, is] of Object.entries(frame)) {
      const was = JSON.stringify(is);
      const due = JSON.stringify(stands[id]);
      if (was !== due) found.push(`frame ${i} of ${frames.length}: ${was}, not ${due}`);
    }
  return found;
}

/** Opens a conversation from its row; answers what `wrong` finds on the way. */
async function open(page, id, stands) {
  await row(page, id).hover();
  const frames = await during(page, () => row(page, id).click());
  expect(frames.at(-1)[id], "the conversation is on screen").toBeDefined();
  return wrong(frames, stands);
}

for (const side of ["right", "bottom"])
  test(`a conversation comes and goes with its ${side} panel`, async ({ page }) => {
    test.setTimeout(480_000);
    const ids = await setUp(page, `panel${side}`);
    const toggle = (id) => pane(page, id).getByTestId(`dock-toggle-${side}`);
    const dock = (id) =>
      pane(page, id).locator(`[data-testid="dock"][data-position="${side}"][data-open="true"]`);
    /** How each conversation stands at rest: read once, held against in every frame after. */
    const stands = {};
    const rest = async (id) => {
      await page.waitForTimeout(900);
      Object.assign(stands, (await during(page, async () => {})).at(-1));
      expect(stands[id]).toBeDefined();
    };

    await page.goto(`${BASE}/chat/${ids.plain}`);
    await expect(toggle(ids.plain)).toBeVisible();
    await rest(ids.plain);
    expect(stands[ids.plain][side], "no panel here").toBe(0);

    await page.goto(`${BASE}/chat/${ids.start}`);
    await toggle(ids.start).click();
    await expect(dock(ids.start)).toBeVisible();
    await rest(ids.start);
    expect(stands[ids.start][side], "a panel on its start page").toBeGreaterThan(200);

    // The bottom one's own tab, moved where it belongs: the right one may dock a page instead.
    await page.goto(`${BASE}/chat/${ids.files}`);
    await pane(page, ids.files).getByTestId("dock-toggle-bottom").click();
    await pane(page, ids.files).getByTestId("dock-pick-workspace").click();
    await expect(pane(page, ids.files).locator('[data-dock-panel="workspace"]')).toBeVisible();
    if (side === "right") await moveDock(pane(page, ids.files));
    await expect(dock(ids.files)).toBeVisible();
    await rest(ids.files);
    expect(stands[ids.files][side], "a panel holding the files").toBeGreaterThan(200);
    expect(stands[ids.files].panel).toBe("workspace");

    // Loaded afresh, so the first visits are first ones.
    await page.goto(`${BASE}/chat/${ids.plain}`);
    await expect(row(page, ids.files)).toBeVisible();
    await page.waitForTimeout(1500);
    for (const [visit, names] of [
      ["first", ["start", "files", "start", "plain", "files", "plain"]],
      ["second", ["start", "files", "plain"]],
    ])
      for (const name of names)
        expect.soft(await open(page, ids[name], stands), `${visit} round, to ${name}`).toEqual([]);

    // Kept behind another page, not made again: marked now, it is the one there on the way back.
    await open(page, ids.files, stands);
    await pane(page, ids.files)
      .locator("[data-dock-panel] > * > *")
      .evaluate((el) => (el.dataset.kept = ""));
    const away = await during(page, () =>
      page.locator('[data-slot=sidebar] a[href="/agents"]').click(),
    );
    expect(wrong(away, stands), "left for a page without docks").toEqual([]);
    const back = await during(page, () => page.goBack());
    expect(back.at(-1)[ids.files], "the conversation is on screen").toBeDefined();
    expect(wrong(back, stands), "back from a page without docks").toEqual([]);
    await expect(page.locator("[data-dock-panel] > * > [data-kept]")).toHaveCount(1);

    // A press is still a motion, here and only here.
    const press = async () =>
      (await during(page, () => toggle(ids.files).click())).map((frame) => frame[ids.files][side]);
    const full = stands[ids.files][side];
    /** How many sizes between none and all were painted. */
    const between = (sizes) => new Set(sizes.filter((size) => size > 0 && size < full)).size;
    const closing = await press();
    expect(closing.at(-1), "closed").toBe(0);
    expect(between(closing), "closes in a motion").toBeGreaterThan(1);
    const opening = await press();
    expect(opening.at(-1), "open").toBe(full);
    expect(between(opening), "opens in a motion").toBeGreaterThan(1);
    expect(await open(page, ids.plain, stands), "left after a press").toEqual([]);
    expect(await open(page, ids.files, stands), "back after a press").toEqual([]);

    // What is picked on the start page here comes and goes the same way, a docked page or a tab.
    await open(page, ids.start, stands);
    await dock(ids.start).getByTestId("dock-pick-workspace").click();
    await expect(dock(ids.start).locator("[data-dock-panel]")).toBeVisible();
    await rest(ids.start);
    expect(stands[ids.start].bodies).toBe(1);
    expect(await open(page, ids.plain, stands), "left with a picked panel").toEqual([]);
    expect(await open(page, ids.start, stands), "back to a picked panel").toEqual([]);
  });

test("a conversation being left keeps its own terminal and asks for nothing", async ({ page }) => {
  test.setTimeout(480_000);
  const { files: shell, plain } = await setUp(page, "panelshell");
  const rows = pane(page, shell).locator(".xterm-rows");
  const { api } = await watchApi(page);
  await page.goto(`${BASE}/chat/${shell}`);
  await pane(page, shell).getByTestId("dock-toggle-bottom").click();
  await pane(page, shell).getByTestId("dock-pick-terminal").click();
  await expect(rows).toContainText(/\S/, { timeout: 60_000 });
  await page.keyboard.type("echo left-behind");
  await expect(rows).toContainText("left-behind", { timeout: 60_000 });
  // The shell draws its prompt when it is ready, also behind what was typed before.
  let text = "";
  await expect
    .poll(
      async () => {
        const before = text;
        text = await rows.innerText();
        return text === before;
      },
      { intervals: [2000], timeout: 60_000 },
    )
    .toBe(true);

  // The list as this computer's own server gives it: within a few milliseconds.
  const list = await (await page.request.get(`${BASE}/api/terminals`)).text();
  await page.route("**/api/terminals", async (route) => {
    if (route.request().method() !== "GET") return route.abort();
    await new Promise((done) => setTimeout(done, 3));
    return route.fulfill({ contentType: "application/json", body: list });
  });
  const started = [];
  await page.route("**/api/terminals/projects/**", (route) => {
    started.push(`${route.request().method()} ${route.request().url()}`);
    return route.abort();
  });
  for (const round of [1, 2, 3]) {
    await expect(rows).toContainText("left-behind", { timeout: 60_000 });
    await row(page, plain).hover();
    const from = api.length;
    const frames = await during(page, () => row(page, plain).click());
    const asked = api
      .slice(from)
      .filter((call) => call.path.includes(shell))
      .map((call) => `${call.method} ${call.path}`);
    const drawn = frames.filter((frame) => shell in frame);
    expect(drawn.length, "the conversation being left fades").toBeGreaterThan(1);
    const texts = [...new Set(drawn.map((frame) => frame[shell].shell))];
    expect.soft(texts, `round ${round}: one picture of the terminal`).toHaveLength(1);
    // A long folder name in the prompt can wrap the line anywhere.
    expect
      .soft(texts[0].replaceAll(/\s/g, ""), `round ${round}: its own text`)
      .toContain("left-behind");
    expect.soft(asked, `round ${round}: asked for the conversation being left`).toEqual([]);
    expect.soft(started, `round ${round}: shells started`).toEqual([]);
    await row(page, shell).click();
    await expect(pane(page, shell)).toBeVisible();
  }
});

/** Opens a conversation with 应用中心 in its bottom panel and 插件市场 in the right one. */
async function appInEachPanel(page, start) {
  await page.goto(`${BASE}/chat/${start}`);
  await pane(page, start).getByTestId("dock-toggle-right").click();
  await page.locator("[data-testid=dock]").getByRole("button", { name: "应用中心" }).click();
  const catalog = page.locator('[data-workspace-page="catalog"]');
  const market = page.locator('[data-workspace-page="app:system_agent/plugins"]');
  await catalog.locator("li[data-app] > button", { hasText: "插件市场" }).click();
  await expect(market).toHaveAttribute("data-pane");
  // A notice over the market's search field stands there until its sources have answered.
  await expect
    .poll(async () => {
      const read = await (await page.request.get(`${BASE}/api/plugins/registry`)).json();
      return read.pending;
    })
    .toEqual([]);
  await expect(market.getByText("个插件来源仍在加载")).toHaveCount(0);
  await page
    .locator('[data-testid=dock] [data-tab-id=":catalog"]')
    .first()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "移到下方" }).click();
  await expect(catalog).toHaveAttribute("data-pane");
  return [catalog, market];
}

test("a conversation has the pages of both its panels back, and they work", async ({ page }) => {
  const { start, plain } = await setUp(page, "panelboth");
  const [catalog, market] = await appInEachPanel(page, start);

  for (const round of [1, 2]) {
    await row(page, plain).click();
    await expect(pane(page, plain)).toBeVisible();
    await expect(catalog).not.toHaveAttribute("data-pane");
    await expect(market).not.toHaveAttribute("data-pane");
    await row(page, start).click();
    await expect(pane(page, start)).toBeVisible();
    for (const app of [catalog, market]) {
      await expect(app, `round ${round}`).toHaveAttribute("data-pane");
      const search = app.locator("input:visible").first();
      const box = await search.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.keyboard.type("ab");
      await expect(search).toHaveValue("ab".repeat(round));
    }
  }
});

test("the page in one panel takes a press right after one in the other", async ({ page }) => {
  const { start } = await setUp(page, "panelpress");
  const apps = await appInEachPanel(page, start);
  const boxes = apps.map((app) => app.locator("input:visible").first());
  // A slow computer: 应用中心 takes its time to become the page at work.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 5 });
  await boxes[1].click();
  await expect(page).toHaveURL(/\/plugins\?/);

  // A press in each frame, as it could come at any moment; none of them moves the focus.
  await boxes[1].evaluate((box) => {
    const tries = (window.__presses = { made: 0, refused: 0 });
    const press = () => {
      const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      tries.made += 1;
      if (!box.dispatchEvent(event)) tries.refused += 1;
      window.__pressing = requestAnimationFrame(press);
    };
    press();
  });
  await boxes[0].click();
  await expect(page).toHaveURL(/\/apps\?/);
  await page.waitForTimeout(3000);
  const tries = await page.evaluate(() => {
    cancelAnimationFrame(window.__pressing);
    return window.__presses;
  });
  expect(tries.made).toBeGreaterThan(10);
  expect(tries.refused, `of ${tries.made} presses`).toBe(0);

  // What is typed after such a press is written there, and the box keeps the keyboard.
  await boxes[1].click();
  await expect(page).toHaveURL(/\/plugins\?/);
  await boxes[0].click();
  await boxes[1].click();
  await page.keyboard.type("ab");
  await page.waitForTimeout(3000);
  await expect(boxes[1]).toHaveValue("ab");
  await expect(boxes[1]).toBeFocused();
  await expect(boxes[0]).toHaveValue("");
});
