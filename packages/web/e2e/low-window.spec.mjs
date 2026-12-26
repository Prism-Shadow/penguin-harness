/**
 * In a low window the message box, the conversation and the bottom panel share what height there
 * is. How they do follows from the window and the words in the box, never from the way there.
 *
 * Every size of the window is read after each frame painted in it: the panel's height, the box's,
 * and the conversation's between them.
 *
 * Scenarios, at 700, 900 (one panel holds every tab) and 1440 px, with nothing in the panel, App
 * Center, a terminal and a file, and with one line and ten lines in the box:
 * - The window gets lower and higher in steps of 40, 4 and 1 px, and in one go: each size has one
 *   set of heights, whichever way it was reached, and every frame painted in that size shows it.
 * - A box that grows while the window is low takes its room from the panel in the frame that paints
 *   its new line.
 * - The panel opens in a window that is already narrow: the box and the row of details under it
 *   stand whole above the panel. So they do at five sizes of the window, down to a low phone's, at
 *   the middle and the largest text size, read at rest with nothing moved after the opening.
 * - Twenty lines at the largest text size, down to the app's lowest window: the text scrolls, and
 *   Send, the "+" and the row under the box stay in view.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";
import { moveDock } from "./move-dock.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
const WIDTHS = [700, 900, 1440];
const WORDS = {
  "one line": "Some words",
  "ten lines": Array.from({ length: 10 }, (_, i) => `Line ${i + 1}`).join("\n"),
};
/** From, to and back, in steps of so many pixels. The last is the pull in one go. */
const WALKS = [
  { from: 860, to: 460, step: 40 },
  { from: 540, to: 440, step: 4 },
  { from: 480, to: 462, step: 1 },
  { from: 860, to: 500, step: 360 },
];

/** A conversation of a new account with a file in its folder, on screen in a tall, wide window. */
async function openSession(page, name) {
  await provisionAndLogin(page.request, `${name}${process.pid}`, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, { data: {} });
  expect(made.ok(), await made.text()).toBeTruthy();
  const { sessionId } = (await made.json()).session;
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto(`${BASE}/chat/${sessionId}`);
  const chat = page.locator(`[data-workspace-page="chat:${sessionId}"]`);
  await expect(chat.getByTestId("dock-toggle-bottom")).toBeVisible();
  return chat;
}

/** Opens the bottom panel with one tab, or on its start page. */
const PANELS = {
  nothing: (_page, chat) => chat.getByTestId("dock-toggle-bottom").click(),
  "App Center": async (page, chat) => {
    await chat.getByTestId("dock-launcher-ball").click();
    await page.getByTestId("dock-launcher-open-app-center").click();
    await moveDock(page);
  },
  "a terminal": async (_page, chat) => {
    await chat.getByTestId("dock-toggle-bottom").click();
    await chat.getByTestId("dock-pick-terminal").click();
  },
  "a file": async (_page, chat) => {
    await chat.getByTestId("dock-toggle-bottom").click();
    await chat.getByTestId("dock-pick-workspace").click();
  },
};

/** Reads the heights after every painted frame, until `window.__frames()`. */
const watch = (page) =>
  page.evaluate(() => {
    const frames = [];
    let on = true;
    const tall = (el) => Math.round((el?.getBoundingClientRect().height ?? 0) * 10) / 10;
    // The next size may be in already, laid out but not painted: that is a reading of no frame.
    const read = (width, height) => {
      const dock = document.querySelector('[data-testid="dock"][data-position="bottom"]');
      const room = dock?.closest("[data-dock-area]").querySelector("[data-prompt-input-room]");
      const foot = room?.querySelector('[data-slot="prompt-input-dock"]');
      if (foot && width === innerWidth && height === innerHeight)
        frames.push({
          size: `${width}x${height}`,
          is: `panel ${tall(dock)}, box ${tall(foot)}, conversation ${Math.round((tall(room) - tall(foot)) * 10) / 10}`,
          panel: tall(dock),
          box: tall(foot),
        });
      if (on) next();
    };
    const next = () => requestAnimationFrame(() => setTimeout(read, 0, innerWidth, innerHeight));
    next();
    window.__frames = () => {
      on = false;
      return frames;
    };
  });

/** Lets the page paint `count` frames. */
const paint = (page, count) =>
  page.evaluate(async (n) => {
    for (let i = 0; i < n; i += 1) await new Promise((done) => requestAnimationFrame(done));
  }, count);

async function resize(page, width, height) {
  await page.setViewportSize({ width, height });
  await paint(page, 2);
}

for (const [content, show] of Object.entries(PANELS))
  test(`one window size has one set of heights, with ${content} in the panel`, async ({ page }) => {
    // Some 700 sizes, each painted at least twice.
    test.setTimeout(900_000);
    const chat = await openSession(page, `low${content.replace(/\W/g, "").toLowerCase()}`);
    await show(page, chat);
    await expect(chat.locator('[data-testid="dock"][data-position="bottom"]')).toBeVisible();
    await page.waitForTimeout(1200);
    const field = chat.locator('[data-slot="composer"] textarea').first();
    for (const [amount, words] of Object.entries(WORDS)) {
      await page.setViewportSize({ width: 1440, height: 860 });
      await field.fill(words);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 860 });
        await page.waitForTimeout(1000);
        await watch(page);
        for (const { from, to, step } of WALKS) {
          for (let height = from; height >= to; height -= step) await resize(page, width, height);
          for (let height = to; height <= from; height += step) await resize(page, width, height);
        }
        const frames = await page.evaluate(() => window.__frames());
        const seen = new Map();
        for (const { size, is } of frames) seen.set(size, (seen.get(size) ?? new Set()).add(is));
        expect(seen.size, "the walk was seen step by step").toBeGreaterThan(40);
        const several = [...seen].filter(([, ways]) => ways.size > 1);
        expect(
          several.map(([size, ways]) => `${size}: ${[...ways].join(" | ")}`).slice(0, 5),
          `${amount} at ${width} px: ${several.length} of ${seen.size} sizes have several`,
        ).toEqual([]);
      }
    }
  });

test("a box that grows in a low window takes its room from the panel at once", async ({ page }) => {
  test.setTimeout(300_000);
  const chat = await openSession(page, "lowgrow");
  await PANELS.nothing(page, chat);
  const field = chat.locator('[data-slot="composer"] textarea').first();
  for (const width of WIDTHS) {
    await field.fill("");
    await page.setViewportSize({ width, height: 640 });
    await page.waitForTimeout(1000);
    await field.focus();
    for (let line = 1; line <= 8; line += 1) {
      await watch(page);
      await page.keyboard.type("x");
      if (line < 8) await page.keyboard.press("Shift+Enter");
      await page.waitForTimeout(300);
      const frames = await page.evaluate(() => window.__frames());
      // Two keys, two layouts of the box: for each height of the box, one height of the panel.
      const by = new Map();
      for (const { box, panel } of frames) by.set(box, (by.get(box) ?? new Set()).add(panel));
      for (const [box, panels] of by)
        expect([...panels], `line ${line} at ${width} px, box ${box}`).toHaveLength(1);
    }
  }
});

test("the panel opens below the box and its details, whole at every width", async ({ page }) => {
  test.setTimeout(300_000);
  const chat = await openSession(page, "lowopen");
  const toggle = chat.getByTestId("dock-toggle-bottom");
  const dock = chat.locator('[data-testid="dock"][data-position="bottom"]');
  for (const width of [700, 900, 1016, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await toggle.click();
    await expect(dock).toBeVisible();
    // The opening has a motion: what counts is where it comes to rest.
    await page.waitForTimeout(1200);
    const covered = await chat.evaluate((root) => {
      const panel = root.querySelector('[data-testid="dock"][data-position="bottom"]');
      const foot = root.querySelector('[data-slot="prompt-input-dock"]');
      const box = foot.querySelector('[data-slot="composer"]');
      const below = (el) =>
        Math.max(0, el.getBoundingClientRect().bottom - panel.getBoundingClientRect().top);
      return {
        box: Math.round(below(box)),
        details: Math.round(Math.max(...[...foot.querySelectorAll("button")].map(below))),
      };
    });
    expect(covered, `px under the panel at ${width} px`).toEqual({ box: 0, details: 0 });
    await toggle.click();
    await expect(dock).toBeHidden();
  }
});

/** The panel opened at a size of the window, with nothing moved afterwards: what stands there then. */
const OPENED = ["900x900", "1000x480", "1100x700", "390x480", "1440x900"];
for (const textSize of ["m", "xl"])
  test(`the panel opened, the box and its row are whole at rest, text ${textSize}`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const chat = await openSession(page, `lowrest${textSize}`);
    await setAccountPrefs(page.request, { textSize });
    await page.reload();
    const toggle = chat.getByTestId("dock-toggle-bottom");
    const dock = chat.locator('[data-testid="dock"][data-position="bottom"]');
    await expect(toggle).toBeVisible();
    for (const size of OPENED) {
      const [width, height] = size.split("x").map(Number);
      await page.setViewportSize({ width, height });
      await toggle.click();
      await expect(dock).toBeVisible();
      await page.waitForTimeout(1200);
      const cut = await chat.evaluate((root) => {
        const panel = root.querySelector('[data-testid="dock"][data-position="bottom"]');
        const foot = root.querySelector('[data-slot="prompt-input-dock"]');
        const text = foot.querySelector('[data-slot="composer"] textarea');
        const top = foot.getBoundingClientRect().top;
        const end = Math.min(panel.getBoundingClientRect().top, innerHeight);
        const beside = (el) => {
          const box = el.getBoundingClientRect();
          return box.height > 0 && (box.top < top - 1 || box.bottom > end + 1);
        };
        return {
          line: text.clientHeight + 1 < parseFloat(getComputedStyle(text).lineHeight),
          box: beside(foot.querySelector('[data-slot="composer"]')),
          row: [...foot.querySelectorAll("button")]
            .filter(beside)
            .map((el) => el.getAttribute("aria-label") ?? el.textContent),
        };
      });
      expect(cut, `cut at ${size}`).toEqual({ line: false, box: false, row: [] });
      await toggle.click();
      await expect(dock).toBeHidden();
    }
  });

test("a long text gives way before Send and the row under the box", async ({ page }) => {
  test.setTimeout(300_000);
  const chat = await openSession(page, "lowsend");
  await setAccountPrefs(page.request, { textSize: "xl" });
  await page.reload();
  await PANELS.nothing(page, chat);
  const field = chat.locator('[data-slot="composer"] textarea').first();
  await field.fill(Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`).join("\n"));
  for (const width of [700, 1000, 1440])
    for (const height of [640, 576, 520, 480]) {
      await resize(page, width, height);
      await page.waitForTimeout(300);
      const seen = await chat.evaluate((root) => {
        const panel = root.querySelector('[data-testid="dock"][data-position="bottom"]');
        const foot = root.querySelector('[data-slot="prompt-input-dock"]');
        const text = foot.querySelector('[data-slot="composer"] textarea');
        const from = foot.getBoundingClientRect().top;
        const to = panel.getBoundingClientRect().top;
        const buttons = [...foot.querySelectorAll("button")].map((el) => ({
          name: el.getAttribute("aria-label") ?? el.textContent.trim(),
          at: el.getBoundingClientRect(),
        }));
        const shown = buttons.filter(({ at }) => at.height > 0);
        return {
          buttons: shown.length,
          cut: shown
            .filter(({ at }) => at.top < from - 0.5 || at.bottom > to + 0.5)
            .map(({ name }) => name),
          lines: text.clientHeight / parseFloat(getComputedStyle(text).lineHeight),
          scrolls: text.scrollHeight > text.clientHeight,
          panel: panel.getBoundingClientRect().height,
        };
      });
      const at = `${width}x${height}`;
      expect(seen.buttons, `buttons at ${at}`).toBeGreaterThan(4);
      expect(seen.cut, `out of sight at ${at}`).toEqual([]);
      expect(seen.scrolls, `the text scrolls at ${at}`).toBe(true);
      expect(seen.lines, `lines in view at ${at}`).toBeGreaterThanOrEqual(1);
      expect(seen.panel, `the panel at ${at}`).toBeGreaterThanOrEqual(46);
    }
});
