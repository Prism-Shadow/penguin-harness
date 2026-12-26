/**
 * The end of a conversation stands on the same pixels of the screen from its first frame, on screens
 * of every scale.
 *
 * Verifies, at 1x, 1.25x, 1.5x and 2x, on a first visit and on a return:
 * - While the older rows and the cards with a reply's files join above, the last row doesn't move,
 *   not by one pixel of the screen.
 *
 * The scale is the browser's own. Playwright's `deviceScaleFactor` only enlarges the picture: the
 * page is laid out and scrolled as at 1x, and what moves by half a pixel of the page isn't seen.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };

/** Signs in and makes a conversation without files and three whose replies name some. */
async function setUp(request, user) {
  await provisionAndLogin(request, user, "password123");
  const { projects } = await (await request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [
        { ...MODEL, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 1_000_000 },
      ],
    },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  const conversation = async (title, turns) => {
    const made = await request.post(`${project}/agents/default_agent/sessions`, {
      data: { ...MODEL, approvalMode: "allow-all" },
    });
    expect(made.ok(), await made.text()).toBeTruthy();
    const session = `${BASE}/api/sessions/${(await made.json()).session.sessionId}`;
    const status = async () => (await (await request.get(session)).json()).session.status;
    for (let n = 1; n <= turns; n += 1) {
      const text = `${title} ${n}. ${"Some words to read here. ".repeat(12 * n)}`;
      const sent = await request.post(`${session}/tasks`, {
        data: { input: [{ type: "text", text }] },
      });
      expect(sent.ok(), await sent.text()).toBeTruthy();
      await expect.poll(status, { timeout: 30_000, intervals: [60] }).toBe("idle");
    }
    return session.split("/").at(-1);
  };
  const aside = await conversation("Aside", 1);
  const long = [];
  for (const turns of [4, 5, 6]) long.push(await conversation("files card test", turns));
  return { aside, long };
}

/** From here on, where the last row's end is on every painted frame, in pixels of the screen. */
const watch = (page, id) =>
  page.evaluate((sessionId) => {
    const ends = (window.__ends = []);
    const read = () => {
      const pane = document.querySelector(`[data-workspace-page="chat:${sessionId}"][data-pane]`);
      const rows = [...(pane?.querySelectorAll("[data-stream-block]") ?? [])];
      const last = rows.at(-1);
      if (!last?.checkVisibility({ visibilityProperty: true })) return;
      const scroller = last.closest("[data-find-region=conversation]");
      ends.push({
        at: +(last.getBoundingClientRect().bottom * devicePixelRatio).toFixed(2),
        ms: Math.round(performance.now()),
        row: last.dataset.streamBlock,
        rows: rows.length,
        scrolled: scroller.scrollTop,
        height: scroller.scrollHeight,
      });
    };
    // An observer of an element deep in the page has its turn after the app's, and what those change is
    // observed again in the same frame: so after eight rounds, each on an element deeper than the last.
    const probes = [];
    let nest = document.body.appendChild(document.createElement("div"));
    nest.style.cssText = "position:fixed;top:0;left:0;visibility:hidden;contain:strict";
    for (let depth = 0; depth < 200; depth += 1) {
      nest = nest.appendChild(document.createElement("div"));
      nest.style.cssText = "width:9px;height:9px";
      if (depth >= 192) probes.push(nest);
    }
    const frame = () => {
      if (window.__ends !== ends) return;
      let round = 0;
      const observer = new ResizeObserver(() => {
        round += 1;
        if (round < probes.length) return void observer.observe(probes[round]);
        observer.disconnect();
        read();
      });
      observer.observe(probes[0]);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, id);

for (const scale of [1, 1.25, 1.5, 2]) {
  test(`the end of a conversation doesn't move by a pixel at ${scale}x`, async ({ playwright }) => {
    test.setTimeout(240_000);
    const browser = await playwright.chromium.launch({
      args: [`--force-device-scale-factor=${scale}`, "--window-size=1280,800"],
    });
    try {
      const context = await browser.newContext({ baseURL: BASE, viewport: null });
      const page = await context.newPage();
      const { aside, long } = await setUp(page.request, `pixel${scale * 100}`);
      const row = (id) => page.locator(`[data-slot=sidebar] [data-session-id="${id}"]`).first();
      const moved = {};
      await page.goto(`${BASE}/chat/${aside}`);
      await page.locator("[data-pane] [data-stream-block]").first().waitFor();
      expect(await page.evaluate(() => devicePixelRatio)).toBe(scale);
      for (const visit of ["first visit", "return"]) {
        for (const [n, id] of long.entries()) {
          await watch(page, id);
          await row(id).click();
          await expect.poll(() => page.evaluate(() => window.__ends.length)).toBeGreaterThan(0);
          // The rows above join in the frames after the first, and the files' cards with them.
          await page.waitForTimeout(1500);
          const ends = await page.evaluate(() => {
            const seen = window.__ends;
            window.__ends = null;
            return seen;
          });
          const at = ends.map((end) => end.at);
          moved[`${visit}, ${n + 1}`] = +(Math.max(...at) - Math.min(...at)).toFixed(2);
          if (moved[`${visit}, ${n + 1}`] >= 0.2) {
            const changes = ends.filter((end, i) => end.at !== ends[i - 1]?.at);
            console.log(`${scale}x, ${visit}, ${n + 1}:`, JSON.stringify(changes.slice(0, 6)));
          }
          await row(aside).click();
          await page.waitForTimeout(600);
        }
      }
      console.log(`${scale}x`, JSON.stringify(moved));
      for (const [where, by] of Object.entries(moved)) {
        expect(by, `pixels of the screen, ${where}: ${JSON.stringify(moved)}`).toBeLessThan(0.2);
      }
    } finally {
      await browser.close();
    }
  });
}
