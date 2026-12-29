/**
 * The session list's pinned heads have no fill over the desktop window's material: what scrolls
 * under them is cut off, by a cut the page moves with the scroll. Rows are painted red and folder
 * rows blue for the test.
 *
 * - Given folders out of sight, when the list scrolls to them while the page is stuck, then their
 *   names and conversations are there.
 * - Given a conversation arrives above the ones being read, or a folder above them folds, then they
 *   stay where they are.
 */
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { standInBridge } from "./window-bridge.mjs";

const BASE = process.env.BASE_URL;
const SCROLLER = '[data-slot="sidebar-content"]';
const INK = `
  [data-session-list-head] * { color: #080 !important; }
  [data-session-group-head] * { color: #00f !important; }
  [data-head-cut="rows"] * { color: #f00 !important; }`;

test.use({ viewport: { width: 1200, height: 560 } });

/**
 * Three folders of eight conversations each, in a window over the material; returns how to add one.
 */
async function open(page) {
  const root = await mkdtemp(join(tmpdir(), "penguin-heads-"));
  // A user of its own for each try: the list holds these conversations and no others.
  await provisionAndLogin(page.request, `heads_${randomUUID().slice(0, 8)}`, "password123");
  await setAccountPrefs(page.request, {
    initialPasswordBannerDismissed: true,
    themeId: "modern",
    themeMode: "light",
  });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const id = projects[0].projectId;
  const model = { provider: "custom", modelId: "claude-4-8" };
  const put = await page.request.put(`${BASE}/api/projects/${id}/models`, {
    data: {
      defaultModel: model,
      models: [
        { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
      ],
    },
  });
  expect(put.ok()).toBe(true);
  const add = async (folder) => {
    const made = await page.request.post(
      `${BASE}/api/projects/${id}/agents/default_agent/sessions`,
      { data: { ...model, workspace: join(root, folder) } },
    );
    expect(made.ok()).toBe(true);
  };
  for (const folder of ["one", "two", "three"]) {
    await mkdir(join(root, folder));
    for (let i = 0; i < 8; i++) await add(folder);
  }
  await page.addInitScript(standInBridge);
  await page.goto(`${BASE}/chat/new`);
  await expect(page.locator("html")).toHaveAttribute("data-vibrancy", /.*/);
  await expect(page.locator('[data-testid="session-row"]')).toHaveCount(24);
  await page.addStyleTag({ content: INK });
  return add;
}

/** The pictures of a scroll that the page sleeps through, then the one after it has woken up. */
async function filmStuck(page, list, box, from, to) {
  await list.evaluate((el, top) => {
    el.scrollTop = top;
  }, from);
  await page.waitForTimeout(500);
  // From the first step of the scroll on, for longer than the scroll takes.
  await list.evaluate((el) => {
    window.__stuck = null;
    const stick = () => {
      const start = Date.now();
      while (Date.now() - start < 2500);
      window.__stuck = [start, Date.now()];
    };
    el.addEventListener("scroll", stick, { once: true });
  });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", ({ data, sessionId, metadata }) => {
    frames.push([data, metadata.timestamp * 1000]);
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  await cdp.send("Input.synthesizeScrollGesture", {
    x: Math.round(box.x + box.width / 2),
    y: Math.round(box.y + box.height / 2),
    yDistance: from - to,
    speed: 800,
    gestureSourceType: "mouse",
  });
  // A slow machine can lose the gesture: then the page never hears of a scroll, and nothing was seen.
  const heard = await page
    .waitForFunction(() => window.__stuck !== null, null, { timeout: 8_000 })
    .then(
      () => true,
      () => false,
    );
  const [start, end] = heard ? await page.evaluate(() => window.__stuck) : [0, 0];
  // What the free page changes about the last picture comes as one more: both have one scale.
  await page.waitForTimeout(600);
  await cdp.send("Page.stopScreencast");
  await cdp.detach();
  const during = frames.filter(([, at]) => at > start && at < end);
  return during.length === 0 ? [] : [...during, frames.at(-1)].map(([data]) => data);
}

test.describe("while the page is stuck", () => {
  // At one pixel to a point, Linux leaves a list without a fill to the page to scroll, for its text.
  test.use({ deviceScaleFactor: 2 });
  test("folders that come into view are all there", async ({ page }) => {
    test.setTimeout(150_000);
    await open(page);
    const list = page.locator(SCROLLER);
    const box = await list.boundingBox();
    const room = await list.evaluate((el) => el.scrollHeight - el.clientHeight);
    // Back into the folders that were cut away by then, and down to the ones not seen yet.
    for (const [from, to] of [
      [room, 110],
      [0, 380],
    ]) {
      const where = `from ${from} to ${to}`;
      // On a slow machine a scroll can be over before the page hears of it: then there was nothing to see.
      let film = [];
      for (let attempt = 0; attempt < 4 && film.length < 5; attempt++)
        film = await filmStuck(page, list, box, from, to);
      expect(film.length, `${where}, frames while the page was stuck`).toBeGreaterThan(4);
      const [stuck, settled] = await page.evaluate(
        async ({ pictures, box }) => {
          const inks = [];
          for (const data of pictures) {
            const image = new Image();
            image.src = `data:image/png;base64,${data}`;
            await image.decode();
            const scale = image.width / innerWidth;
            const canvas = new OffscreenCanvas(image.width, image.height);
            const context = canvas.getContext("2d", { willReadFrequently: true });
            context.drawImage(image, 0, 0);
            const { data: px } = context.getImageData(
              Math.round(box.x * scale),
              Math.round(box.y * scale),
              Math.round((box.width - 2) * scale),
              Math.round(box.height * scale),
            );
            const ink = { rows: 0, folders: 0 };
            for (let i = 0; i < px.length; i += 4) {
              if (px[i] - Math.max(px[i + 1], px[i + 2]) > 60) ink.rows++;
              if (px[i + 2] - Math.max(px[i], px[i + 1]) > 60) ink.folders++;
            }
            inks.push(ink);
          }
          return inks;
        },
        { pictures: film.slice(-2), box },
      );
      expect(settled.folders * settled.rows, `${where}, at rest`).toBeGreaterThan(0);
      // A glyph is smoothed otherwise at half a pixel; a row or a name that is missing is far more.
      expect(stuck.folders / settled.folders, `${where}, the folders' names`).toBeGreaterThan(0.85);
      expect(stuck.rows / settled.rows, `${where}, the conversations`).toBeGreaterThan(0.85);
    }
  });
});

/** Scrolls the list 90px into one of its folders. */
async function standIn(list, index) {
  await list.evaluate((el, index) => {
    const folder = el.querySelectorAll("[data-session-group]")[index];
    el.scrollTop += folder.getBoundingClientRect().top - el.getBoundingClientRect().top + 90;
  }, index);
  await list.page().waitForTimeout(300);
}

test("what is read stays in place as the list changes above it", async ({ page }) => {
  const add = await open(page);
  const list = page.locator(SCROLLER);
  await standIn(list, 1);
  const place = () =>
    list.evaluate((el) => {
      const top = el.getBoundingClientRect().top;
      window.__read ??= [...el.querySelectorAll('[data-testid="session-row"]')].find(
        (row) => row.getBoundingClientRect().top > top + 70,
      );
      return window.__read.getBoundingClientRect().top - top;
    });
  const before = await place();
  const near = async () => Math.abs((await place()) - before);

  // Into the folder being read, which moves to the top of the list with it.
  await add("two");
  await expect(page.locator('[data-testid="session-row"]')).toHaveCount(25);
  await page.waitForTimeout(600);
  expect(await near()).toBeLessThan(3);

  // By script: a click would scroll the folder's row into view first.
  await standIn(list, 1);
  await page.evaluate(() => delete window.__read);
  const later = await place();
  await list.evaluate((el) =>
    el.querySelector("[data-session-group-head] [data-sidebar=menu-button]").click(),
  );
  await expect(page.locator('[data-head-cut="rows"]')).toHaveCount(2);
  await page.waitForTimeout(300);
  expect(Math.abs((await place()) - later)).toBeLessThan(3);
});
