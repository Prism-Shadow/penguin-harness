/**
 * The session list's pinned heads over the desktop window's material, on the frames the browser
 * really draws. The heads have no fill there, so what scrolls under them has to be cut off.
 *
 * The list scrolls off the main thread. So the page is kept busy while it scrolls, and the frames
 * come from the compositor (a screencast), never from the page's own idea of where things are.
 * Rows are painted red and folder rows blue for the test:
 *
 * - Given a scrolling list, then no row stays above the pinned folder row's lower edge, and no folder
 *   row above the heading's: scrolling down and up, page idle or busy. When a page hands over a new
 *   picture, the browser can draw a frame, on a busy page two, with the cut and the rows at two scroll
 *   positions, which no page can prevent. More in a row, longer ones or many of them, which would be
 *   a flicker, are the list's fault.
 * - Given the list has come to rest, then no row is there at all.
 * - Given the cut is taken away, then both checks find rows there, so they can see them.
 * - Given folders out of sight, above or below, when the list scrolls to them while the page is stuck,
 *   then their names and conversations are there.
 * - Given a window that is low, and a folder longer than it, then the folder's name is there.
 * - Given a pinned head, then it has no fill, which would lie over the desktop as a band.
 * - Given the user's own picture instead of the material, then both hold too; also on a touch screen,
 *   where the heads are taller.
 * - Given a list scrolled to its end, or a pinned folder folded and opened, then the cut has not made
 *   the list longer.
 * - Given a conversation arrives above the ones being read, or a folder above them folds, then they
 *   stay where they are.
 * - Given the first conversation in view moves to the top of its folder, and says so by turning its
 *   scroll anchoring off, then the list does not follow it up.
 */
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountBackgroundImage, setAccountPrefs } from "./account-prefs.mjs";
import { standInBridge } from "./window-bridge.mjs";

const BASE = process.env.BASE_URL;
const SCROLLER = '[data-slot="sidebar-content"]';
const INK = `
  [data-session-list-head] * { color: #080 !important; }
  [data-session-group-head] * { color: #00f !important; }
  [data-head-cut="rows"] * { color: #f00 !important; }`;
const NO_CUT = "[data-head-cut] div { clip-path: none !important; }";

test.use({ viewport: { width: 1200, height: 560 } });

/**
 * Three folders of eight conversations each, in a window over the material, or in a plain one over
 * the user's own picture; returns how to add one.
 */
async function open(page, { picture = false, textSize = "m" } = {}) {
  const root = await mkdtemp(join(tmpdir(), "penguin-heads-"));
  // A user of its own for each try: the list holds these conversations and no others.
  await provisionAndLogin(page.request, `heads_${randomUUID().slice(0, 8)}`, "password123");
  await setAccountPrefs(page.request, {
    initialPasswordBannerDismissed: true,
    themeId: "modern",
    themeMode: "light",
    textSize,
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
  if (picture) await setAccountBackgroundImage(page.request, await greyPicture(page));
  else await page.addInitScript(standInBridge);
  await page.goto(`${BASE}/chat/new`);
  if (picture) await expect(page.locator(".ui-shell[data-wallpaper]")).toHaveCount(1);
  else await expect(page.locator("html")).toHaveAttribute("data-vibrancy", /.*/);
  await expect(page.locator('[data-testid="session-row"]')).toHaveCount(24);
  await page.addStyleTag({ content: INK });
  return add;
}

/** A picture without a colour of its own, so that only the painted rows are counted. */
const greyPicture = (page) =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    const context = canvas.getContext("2d");
    context.fillStyle = "#777";
    context.fillRect(0, 0, 16, 16);
    return canvas.toDataURL("image/png");
  });

/**
 * Scrolls the list by a gesture; says how many frames had a row or a folder row in a head, in all and
 * in a row, how long that lasted at most, whether the list at rest has one, and whether that passes.
 */
async function leaks(page, { from, speed, busy }) {
  const box = await page.locator(SCROLLER).boundingBox();
  const room = await page.evaluate(
    ([selector, end]) => {
      const list = document.querySelector(selector);
      list.scrollTop = end ? list.scrollHeight : 0;
      return list.scrollHeight - list.clientHeight;
    },
    [SCROLLER, from === "end"],
  );
  // Short of the far end: past it the list would spring back, and take its heads along.
  const distance = room - 20;
  await page.waitForTimeout(300);
  await page.evaluate((ms) => {
    if (ms === 0) return;
    window.__busy = setInterval(() => {
      const start = performance.now();
      while (performance.now() - start < ms);
    }, ms + 16);
  }, busy);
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
    yDistance: from === "end" ? distance : -distance,
    speed,
    gestureSourceType: "mouse",
  });
  await cdp.send("Page.stopScreencast");
  await page.evaluate(() => clearInterval(window.__busy));
  await page.waitForTimeout(300);
  const rest = (await page.screenshot()).toString("base64");
  await cdp.detach();
  const heads = await page.evaluate(() =>
    ["[data-session-list-head]", "[data-session-group-head]"].map(
      (selector) => document.querySelector(selector).getBoundingClientRect().height,
    ),
  );
  const { over, ...found } = await page.evaluate(
    async ({ frames, rest, box, heads }) => {
      let over = null;
      const inHeads = async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const scale = image.width / innerWidth;
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.drawImage(image, 0, 0);
        // A pixel short of each edge: the cut may fall inside one.
        const ink = (height, channel) => {
          const y = Math.round(box.y * scale);
          const { data: px } = context.getImageData(
            Math.round(box.x * scale),
            y,
            Math.round((box.width - 2) * scale),
            Math.round((height - 1) * scale),
          );
          let count = 0;
          for (let i = 0; i < px.length; i += 4)
            if (px[i + channel] - Math.max(px[i + 1], px[i + 2 - channel]) > 60) count++;
          return count;
        };
        return { rows: ink(heads[0] + heads[1], 0) > 2, folders: ink(heads[0], 2) > 2 };
      };
      // Of the rows and of the folder rows, whichever is worse.
      const worst = { inARow: 0, inAll: 0, ms: 0 };
      const tally = { rows: { run: 0, all: 0, since: 0 }, folders: { run: 0, all: 0, since: 0 } };
      let drawn = 0;
      let last = null;
      for (const [data, at] of frames) {
        const again = data === last?.data;
        const there = again ? last.there : await inHeads(data);
        if (!again) drawn++;
        last = { data, there };
        if (there.rows || there.folders) over ??= data;
        for (const [what, of] of Object.entries(tally)) {
          // A run lasts until the first frame after it.
          if (of.run > 0) worst.ms = Math.max(worst.ms, Math.round(at - of.since));
          if (!there[what]) of.run = 0;
          else if (!again) {
            if (of.run === 0) of.since = at;
            of.run++;
            of.all++;
          }
          worst.inARow = Math.max(worst.inARow, of.run);
          worst.inAll = Math.max(worst.inAll, of.all);
        }
      }
      return {
        frames: drawn,
        ...worst,
        rows: tally.rows.all,
        folders: tally.folders.all,
        rest: await inHeads(rest),
        over,
      };
    },
    { frames, rest, box, heads },
  );
  const passes =
    found.inARow <= (busy > 0 ? 2 : 1) &&
    found.inAll <= Math.max(2, found.frames / 10) &&
    found.ms < 50 &&
    !found.rest.rows &&
    !found.rest.folders;
  // The first such frame, to look at.
  if (!passes && over !== null)
    await writeFile(
      test.info().outputPath(`from-the-${from}-${speed}-busy-${busy}.png`),
      Buffer.from(over, "base64"),
    );
  return { ...found, passes };
}

test("no row stays over a pinned head, also while the page is busy", async ({ page }) => {
  test.setTimeout(240_000);
  await open(page);
  for (const from of ["start", "end"])
    for (const [speed, busy] of [
      [400, 0],
      [2500, 0],
      [400, 80],
      [2500, 80],
    ]) {
      const where = `from the ${from}, ${speed} px/s, busy for ${busy} ms`;
      const seen = await leaks(page, { from, speed, busy });
      expect.soft(seen.frames, where).toBeGreaterThan(3);
      expect.soft(seen.passes, `${where}: ${JSON.stringify(seen)}`).toBe(true);
    }
  await page.addStyleTag({ content: NO_CUT });
  const seen = await leaks(page, { from: "start", speed: 400, busy: 80 });
  expect(seen.passes, "without the cut").toBe(false);
  expect(seen.rows, "rows without the cut").toBeGreaterThan(3);
  expect(seen.folders, "folders without the cut").toBeGreaterThan(0);
  const back = await leaks(page, { from: "end", speed: 400, busy: 80 });
  expect(back.rest.rows, "without the cut, at rest").toBe(true);
});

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

test("a long folder has its name in a low window too", async ({ page }) => {
  const add = await open(page);
  for (let i = 0; i < 12; i++) await add("one");
  await page.reload();
  await page.addStyleTag({ content: INK });
  const folder = page.locator("[data-session-group]", { hasText: "one" });
  await folder.getByRole("button", { name: /展开其余|Show \d+ more/ }).click();
  await expect(folder.locator('[data-testid="session-row"]')).toHaveCount(20);
  await page.setViewportSize({ width: 1200, height: 340 });
  const head = folder.locator("[data-session-group-head]");
  await head.evaluate((el) => {
    const list = el.closest('[data-slot="sidebar-content"]');
    list.scrollTop += el.getBoundingClientRect().top - list.getBoundingClientRect().top - 32;
  });
  await page.waitForTimeout(500);
  const blue = async () => {
    const picture = (await head.screenshot()).toString("base64");
    return page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
      context.drawImage(image, 0, 0);
      const { data: px } = context.getImageData(0, 0, image.width, image.height);
      let n = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i + 2] - Math.max(px[i], px[i + 1]) > 60) n++;
      return n;
    }, picture);
  };
  const seen = await blue();
  await page.addStyleTag({ content: NO_CUT });
  const whole = await blue();
  expect(whole, "without the cut").toBeGreaterThan(0);
  expect(seen / whole).toBeGreaterThan(0.95);
});

test("over the user's own picture the heads are as clear, and hide the rows as well", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, { picture: true });
  for (const head of ["[data-session-list-head]", "[data-session-group-head]"])
    await expect(page.locator(head).first()).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  for (const [speed, busy] of [
    [400, 0],
    [2500, 80],
  ]) {
    const seen = await leaks(page, { from: "start", speed, busy });
    expect.soft(seen.frames).toBeGreaterThan(3);
    expect.soft(seen.passes, `${speed} px/s: ${JSON.stringify(seen)}`).toBe(true);
  }
});

test("the cut leaves the list's length alone, and the heads have no fill", async ({ page }) => {
  await open(page);
  const list = page.locator(SCROLLER);
  await list.evaluate((el) => (el.scrollTop = 1e6));
  await page.waitForTimeout(300);
  /** How much longer the list is with the cut than with its boxes at rest. */
  const added = () =>
    list.evaluate((el) => {
      const cut = el.scrollHeight;
      const plain = document.createElement("style");
      plain.textContent = "[data-head-cut] div { animation: none !important; }";
      document.head.append(plain);
      const without = el.scrollHeight;
      plain.remove();
      return cut - without;
    });
  expect(await added()).toBe(0);
  for (const head of ["[data-session-list-head]", "[data-session-group-head]"])
    await expect(page.locator(head).first()).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

  // The second folder, pinned with some of its conversations gone under its row.
  await standIn(list, 1);
  const folder = page.locator("[data-session-group-head]").nth(1).getByRole("button").first();
  await folder.click();
  await expect(page.locator('[data-head-cut="rows"]')).toHaveCount(2);
  await folder.click();
  await expect(page.locator('[data-head-cut="rows"]')).toHaveCount(3);
  await page.waitForTimeout(600);
  expect(await added()).toBe(0);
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

test("a conversation that rises does not take the list up with it", async ({ page }) => {
  await open(page);
  const list = page.locator(SCROLLER);
  await standIn(list, 1);
  // In one step, as the list does it.
  const moved = await list.evaluate(async (el) => {
    const frames = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const top = el.getBoundingClientRect().top;
    const rows = [...el.querySelectorAll('[data-head-cut="rows"] [data-sidebar="menu-item"]')];
    // Under the heads, and not its folder's first: that one has nowhere to rise to.
    const first = rows.findIndex(
      (row) =>
        row !== row.parentElement.firstElementChild && row.getBoundingClientRect().top >= top + 58,
    );
    const [riser, next] = [rows[first], rows[first + 1]];
    if (riser.parentElement !== next.parentElement)
      throw new Error("the folder ends at the first row");
    const before = { scrollTop: el.scrollTop, next: next.getBoundingClientRect().top };
    riser.parentElement.prepend(riser);
    await frames();
    return {
      list: el.scrollTop - before.scrollTop,
      next: next.getBoundingClientRect().top - before.next,
    };
  });
  expect(Math.abs(moved.list)).toBeLessThan(2);
  expect(Math.abs(moved.next)).toBeLessThan(2);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const textSize of ["m", "xl"])
    test(`the taller heads over the user's own picture hide the rows as well, text ${textSize}`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await open(page, { picture: true, textSize });
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
      for (const from of ["start", "end"]) {
        const seen = await leaks(page, { from, speed: 400, busy: 0 });
        expect.soft(seen.frames).toBeGreaterThan(3);
        expect.soft(seen.passes, `from the ${from}: ${JSON.stringify(seen)}`).toBe(true);
      }
    });
});
