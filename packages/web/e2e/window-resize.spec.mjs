/**
 * Pulling the window's edge moves everything with it once, and nothing back and forth.
 *
 * The docks give way as the window gets smaller: the conversation keeps its reading width beside
 * the right one, the composer and a strip of messages keep their room above the bottom one. That
 * size changes with every step of the pull, while the same box also opens and closes with a spring.
 * When the size that follows the window goes through the spring, each step starts it again: the
 * conversation swings around its place and wraps its text to and fro.
 *
 * Scenarios, each read after every painted frame:
 * - A window pulled narrower and wider with the right dock open: the dock's edge never turns
 *   against the pull, and in every frame the dock takes what the conversation leaves it.
 * - The same for the window's height with the bottom dock open, alone and beside the right one.
 * - A window pulled while the dock opens: one motion, which arrives.
 * - Opening the dock is still a motion.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

// A pull is a hundred sizes, each laid out and painted: a busy machine takes its time.
test.setTimeout(300_000);

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";
const STEP = 4;
/** What the conversation keeps beside the right dock, with the handle's margin. */
const CHAT_KEEPS = 486;

/** A Session with a model, open on screen; `name` is this test's own account. */
async function openSession(page, name) {
  await provisionAndLogin(page.request, `${name}${process.pid}`, P);
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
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
  const created = await page.request.post(`${project}/agents/default_agent/sessions`, { data: {} });
  expect(created.ok(), "create session").toBeTruthy();
  await page.goto(`${BASE}/chat/${(await created.json()).session.sessionId}`);
}

const dockAt = (page, position) =>
  page.locator(`[data-testid="dock"][data-position="${position}"][data-open="true"]`);

/** Reads the dock and the row it stands in after every painted frame, until `window.__frames()`. */
const watch = (page, position) =>
  page.evaluate((at) => {
    const frames = [];
    let on = true;
    const starts = [];
    const dock = () => document.querySelector(`[data-testid="dock"][data-position="${at}"]`);
    const count = (event) => {
      if (event.target === dock()) starts.push(`${event.propertyName} at ${innerHeight}`);
    };
    document.addEventListener("transitionrun", count);
    // The next size may be in already, laid out but neither painted nor heard of by anyone: a
    // reading at another size than the frame began with is of no frame.
    const read = (width, height) => {
      const box = dock()?.getBoundingClientRect();
      const row = dock()?.parentElement.getBoundingClientRect();
      if (box && row && width === innerWidth && height === innerHeight)
        frames.push({
          row: at === "right" ? row.width : row.height,
          dock: at === "right" ? box.width : box.height,
          beside: at === "right" ? box.left - row.left : box.top - row.top,
        });
      if (on) next();
    };
    const next = () => requestAnimationFrame(() => setTimeout(read, 0, innerWidth, innerHeight));
    next();
    window.__frames = () => {
      on = false;
      document.removeEventListener("transitionrun", count);
      return { frames, starts };
    };
  }, position);

/** Pulls the window from its size to `to` in steps of a few pixels, each drawn before the next. */
async function pull(page, to) {
  const from = page.viewportSize();
  const steps = Math.max(Math.abs(to.width - from.width), Math.abs(to.height - from.height)) / STEP;
  for (let i = 1; i <= steps; i += 1) {
    await page.setViewportSize({
      width: Math.round(from.width + ((to.width - from.width) * i) / steps),
      height: Math.round(from.height + ((to.height - from.height) * i) / steps),
    });
    // A busy machine would otherwise draw one frame for several steps.
    await page.evaluate(
      () => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))),
    );
  }
  await page.waitForTimeout(800);
}

/** How often a value turns back on its way, by more than a rounding. */
function turns(values) {
  let count = 0;
  let last = 0;
  for (let i = 1; i < values.length; i += 1) {
    const step = values[i] - values[i - 1];
    if (Math.abs(step) <= 1) continue;
    if (last !== 0 && Math.sign(step) !== last) count += 1;
    last = Math.sign(step);
  }
  return count;
}

test("a window pulled narrower and wider moves the right dock's edge one way", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  await openSession(page, "wresize");
  await page.getByTestId("dock-toggle-right").click();
  await expect(dockAt(page, "right")).toBeVisible();
  await page.waitForTimeout(1200);
  // Down to where the sidebar would step to its rail, which is a motion of its own.
  for (const width of [1160, 1440]) {
    await watch(page, "right");
    await pull(page, { width, height: 860 });
    const { frames, starts } = await page.evaluate(() => window.__frames());
    const sizes = new Set(frames.map((frame) => frame.row));
    expect(sizes.size, "the pull was seen step by step").toBeGreaterThan(20);
    expect(turns(frames.map((frame) => frame.beside)), `to ${width}: turns`).toBe(0);
    expect(starts, `to ${width}: motions started`).toEqual([]);
    const widest = Math.max(...frames.map((frame) => frame.dock));
    const off = frames.map((frame) =>
      Math.abs(frame.dock - Math.min(widest, frame.row - CHAT_KEEPS)),
    );
    expect(Math.max(...off), `to ${width}: the dock's width in its frame`).toBeLessThanOrEqual(1);
  }
});

for (const [beside, docks] of [
  ["alone", ["bottom"]],
  ["with the right one open", ["right", "bottom"]],
])
  test(`a window pulled lower and higher moves the bottom dock's edge one way, ${beside}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 860 });
    await openSession(page, `wlower${docks.length}`);
    for (const dock of docks) {
      await page.getByTestId(`dock-toggle-${dock}`).click();
      await expect(dockAt(page, dock)).toBeVisible();
      await page.waitForTimeout(1200);
    }
    for (const height of [480, 860]) {
      await watch(page, "bottom");
      await pull(page, { width: 1440, height });
      const { frames, starts } = await page.evaluate(() => window.__frames());
      expect(new Set(frames.map((frame) => frame.row)).size).toBeGreaterThan(20);
      expect(turns(frames.map((frame) => frame.beside)), `to ${height}: turns`).toBe(0);
      expect(turns(frames.map((frame) => frame.dock)), `to ${height}: turns of the height`).toBe(0);
      expect(starts, `to ${height}: motions started`).toEqual([]);
    }
  });

test("a window pulled while the dock opens leaves the motion to arrive", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  await openSession(page, "wopen");
  await expect(page.getByTestId("dock-toggle-right")).toBeVisible();
  await page.waitForTimeout(600);
  await page.addStyleTag({
    content: '[data-testid="dock"] { transition-duration: 1s !important; }',
  });
  await watch(page, "right");
  await page.getByTestId("dock-toggle-right").click();
  await pull(page, { width: 1240, height: 860 });
  await page.waitForTimeout(1000);
  const { frames, starts } = await page.evaluate(() => window.__frames());
  expect(starts.length, "one opening").toBeLessThanOrEqual(1);
  const partly = frames.filter((frame) => frame.dock > 20 && frame.dock < frames.at(-1).dock - 20);
  expect(partly.length, "the dock opens in a motion").toBeGreaterThan(5);
  const last = frames.at(-1);
  expect(last.dock).toBeLessThanOrEqual(last.row - CHAT_KEEPS + 1);
  expect(last.dock).toBeGreaterThan(300);
});
