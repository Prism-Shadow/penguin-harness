/**
 * In a window without room for the sidebar, a conversation and its open side panel, the sidebar is
 * its rail beside such a conversation and the whole column beside every other page. Changing pages
 * must not slide anything on the way: the sidebar is the one the page has from the frame that page
 * comes on screen in, and the page being left stands where it stood until it has faded.
 *
 * Every painted frame is read between its layout and its paint (an observer made in the frame's
 * own callback runs behind the app's): the sidebar's width and which of its two sides are drawn,
 * the window's own buttons, and for each page drawn, the one being left included, its text column
 * and where its title starts. Each is held against the same page at rest.
 *
 * - From a conversation without a panel to one with it, back, forward, and five of those faster
 *   than a page fades; the same against Agents, a page without docks.
 * - At 1080 px, and on both sides of the width from which there is room (1126 px, with the
 *   sidebar's own 320), in the desktop window and in a browser.
 * - An app docked in the side panel, left for Agents, fades out over the panel.
 * - The fold button, and opening and closing the panel by hand, still move the sidebar with a motion.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { standInBridge } from "./window-bridge.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
const HEIGHT = 720;

/** Two short conversations of a new account; answers their ids by name. */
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
  for (const title of ["panel", "plain"]) {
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

/** Reads each painted frame until `window.__frames()`. */
const watch = (page) =>
  page.evaluate(() => {
    const frames = [];
    let on = true;
    let motions = 0;
    const count = ({ target, propertyName }) => {
      if (propertyName === "width" && target.dataset.slot === "sidebar-gap") motions++;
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
        if (!slot.inert) frame.on = name;
        const column = slot.querySelector("[data-session-column]") ?? slot;
        const width = Math.round(column.getBoundingClientRect().width);
        if (strength > 0) frame.pages[name] = `from ${left(column)}, ${width} wide, ${title(slot)}`;
      }
      if (frame.on === null) return;
      frame.sidebar = JSON.stringify({
        width: Math.round(
          document.querySelector('[data-slot="sidebar-container"]').getBoundingClientRect().width,
        ),
        sides: [...document.querySelectorAll("[data-sidebar-layout]")].map(
          (side) => `${side.dataset.sidebarLayout} ${getComputedStyle(side).opacity}`,
        ),
        buttons: [...document.querySelectorAll('[data-slot="window-nav"] button')].map(left),
      });
      frames.push(frame);
    };
    const tick = () => {
      if (!on) return;
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        read();
      });
      observer.observe(document.documentElement);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.__frames = () => {
      on = false;
      document.removeEventListener("transitionrun", count);
      return frames;
    };
  });

/** The frames painted while `act` runs and until the page has been still for a while. */
async function during(page, act) {
  await watch(page);
  await act();
  await page.waitForTimeout(900);
  return page.evaluate(() => window.__frames());
}

/** What on the way is not as the same page stands at rest (`stands`, by page). */
function wrong(frames, stands) {
  const found = [];
  for (const [i, { on, sidebar, pages }] of frames.entries()) {
    const at = `frame ${i} of ${frames.length}`;
    if (sidebar !== stands[on].sidebar)
      found.push(`${at}, sidebar: ${sidebar}, not ${stands[on].sidebar}`);
    for (const [name, is] of Object.entries(pages))
      if (is !== stands[name].page)
        found.push(`${at}, ${name} (column, title): ${is}, not ${stands[name].page}`);
  }
  return found;
}

const width = ({ sidebar }) => JSON.parse(sidebar).width;
const pane = (page, id) => page.locator(`[data-workspace-page="chat:${id}"][data-pane]`);
const row = (page, id) => page.locator(`[data-slot=sidebar] [data-session-id="${id}"]`).first();
const move = (page, by) => page.evaluate((by) => history.go(by), by);

for (const [where, size] of [
  ["the desktop window", 1080],
  ["the desktop window", 1125],
  ["the desktop window", 1126],
  ["a browser", 1080],
])
  test(`${where}, ${size} px: the sidebar changes with the page, at once`, async ({ page }) => {
    test.setTimeout(480_000);
    if (where !== "a browser") await page.addInitScript(standInBridge);
    // The panel is opened where there is room for it and the sidebar.
    await page.setViewportSize({ width: 1440, height: HEIGHT });
    const { panel, plain } = await setUp(page, `step${size}${where.at(-1)}`);
    await page.goto(`${BASE}/chat/${panel}`);
    const toggle = pane(page, panel).getByTestId("dock-toggle-right");
    await toggle.click();
    const dock = pane(page, panel).locator('[data-position="right"][data-open="true"]');
    await expect(dock).toBeVisible();
    await page.setViewportSize({ width: size, height: HEIGHT });

    /** How each page stands at rest: read once, held against in every frame after. */
    const stands = {};
    for (const [name, path] of [
      [panel, `/chat/${panel}`],
      ["route", "/agents"],
      [plain, `/chat/${plain}`],
    ]) {
      await page.goto(BASE + path);
      if (name === panel) await expect(dock).toBeVisible();
      await expect(page.locator(".pk-chat-header, .pk-page-header").first()).toBeVisible();
      await page.waitForTimeout(1500);
      const rest = (await during(page, async () => {})).at(-1);
      expect(rest.on).toBe(name);
      stands[name] = { sidebar: rest.sidebar, page: rest.pages[name] };
    }
    const stepped = width(stands[panel]) < width(stands[plain]);
    expect(stepped, "the sidebar is its rail beside the panel").toBe(size < 1126);

    // Loaded on `plain` a moment ago, so the first visit is one.
    const check = async (what, act, to) => {
      const frames = await during(page, act);
      expect(frames.at(-1).on, `${what}: the page is on screen`).toBe(to);
      expect.soft(wrong(frames, stands), what).toEqual([]);
    };
    await row(page, panel).hover();
    await check("to the panel", () => row(page, panel).click(), panel);
    await check("back", () => move(page, -1), plain);
    await check("forward", () => move(page, 1), panel);
    const quick = async () => {
      for (const by of [-1, 1, -1, 1, -1]) {
        await move(page, by);
        await page.waitForTimeout(60);
      }
    };
    await check("five quick ones", quick, plain);
    const agents = page.locator('[data-slot=sidebar] a[href="/agents"]').first();
    await check("to a page without docks", () => agents.click(), "route");
    await check("back from it", () => move(page, -1), plain);
    await row(page, panel).click();
    await expect(dock).toBeVisible();
    await page.waitForTimeout(900);
    await check("from the panel to it", () => agents.click(), "route");
    await check("back to the panel", () => move(page, -1), panel);
    if (!stepped) return;

    // A person's own press is a motion still, right after a switch that had none.
    const byHand = async (what, act, at) => {
      const last = (await during(page, act)).at(-1);
      expect(last.motions, `${what}: the sidebar moves there`).toBeGreaterThan(0);
      expect(last.sidebar, what).toBe(stands[at].sidebar);
    };
    const unfold = page.getByRole("button", { name: "展开侧栏" });
    await byHand("unfolded by hand", () => unfold.click(), plain);
    await toggle.click();
    await page.waitForTimeout(900);
    await byHand("the panel opened by hand", () => toggle.click(), panel);
    await byHand("the panel closed by hand", () => toggle.click(), plain);
  });

test("an app docked in the side panel is left where it stood", async ({ page }) => {
  test.setTimeout(480_000);
  await page.setViewportSize({ width: 1080, height: HEIGHT });
  const { panel } = await setUp(page, "stepdocked");
  await page.goto(`${BASE}/models?beside=${panel}`);
  const app = page.locator('[data-workspace-page="app:system_agent/models"]');
  await expect(app).toHaveAttribute("data-pane", "right", { timeout: 60_000 });
  await expect(app.getByRole("heading").first()).toBeVisible();
  await page.waitForTimeout(1500);
  const stood = (await during(page, async () => {})).at(-1).pages;
  expect(Object.keys(stood), "the conversation and the app beside it").toHaveLength(2);
  const frames = await during(page, () =>
    page.locator('[data-slot=sidebar] a[href="/agents"]').first().click(),
  );
  expect(frames.at(-1).on).toBe("route");
  for (const [name, place] of Object.entries(stood)) {
    const places = frames.map(({ pages }) => pages[name]).filter(Boolean);
    expect.soft([...new Set(places)], `${name}, to its last frame`).toEqual([place]);
  }
});
