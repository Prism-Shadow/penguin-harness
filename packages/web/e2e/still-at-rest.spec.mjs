/**
 * A long conversation stands still while nobody touches it.
 *
 * Only the rows around the screen are mounted. If taking one out, or bringing one in, moves the page
 * by even a little, that move can bring the row back: the page then mounts and drops rows without
 * end, the text trembles, and a processor core is busy for as long as the conversation is open. It
 * happens only where a row stands at the very edge of what is kept, so every place is tried.
 *
 * - The reader stops every 6 px over 1,000 px, upwards at the normal text size and downwards at the
 *   largest, and does nothing for a second. The mounted rows change once at most, the row being read
 *   stays where it is, and the page rests.
 * - The rows hold what gets its height late: a card of files the server is asked about, a table, a
 *   picture that says no size, a code block coloured afterwards, a diagram.
 * - Rows that leave and come back take the room they had: as the reader leaves the end the text goes
 *   as far as the wheel took it and no fraction more, and up and down again the page is as tall and the
 *   text stands where it stood.
 * - A row that folds under the screen's edge brings the next ones in, though nobody scrolled.
 *
 * The places are shared out over several tabs, so the seconds of rest run side by side. The tests
 * need nothing of each other: `--workers=2` runs the two text sizes at the same time.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
const TURNS = 27;
const STEP = 6;
const SPAN = 1000;
const TABS = 6;
const REST_MS = 1000;
/** The share of a processor core over which a page is not at rest: a trembling one took over half. */
const BUSY = 0.3;

// No trace: it takes pictures of the page, which is work the page is to be free of here.
test.use({ viewport: { width: 1180, height: 760 }, trace: "off" });

test.describe.configure({ mode: "parallel" });

/** The long conversation of each text size, which belongs to the account: made once. */
const conversations = new Map();

/** Signs in as this text size's reader and answers with their long conversation. */
async function conversation(page, size) {
  await provisionAndLogin(page.request, `rest_${size}`, "password123");
  await setAccountPrefs(page.request, { textSize: size });
  if (conversations.has(size)) return conversations.get(size);
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const model = { ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 1_000_000 };
  const put = await page.request.put(`${project}/models`, {
    data: { defaultModel: MODEL, models: [model] },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { ...MODEL, approvalMode: "allow-all" },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const id = (await made.json()).session.sessionId;
  const file = await page.request.put(`${BASE}/api/sessions/${id}/files/content?path=notes.md`, {
    data: { dataBase64: Buffer.from("# Notes\n").toString("base64") },
  });
  expect(file.ok(), "upload notes.md").toBeTruthy();
  for (let n = 1; n <= TURNS; n += 1) {
    const text = `still at rest test ${n}. ${"A question with some words. ".repeat(1 + (n % 6))}`;
    // Refused while the turn before still runs.
    const sent = async () =>
      (
        await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
          data: { input: [{ type: "text", text }] },
        })
      ).ok();
    await expect.poll(sent, { timeout: 60_000, intervals: [40] }).toBe(true);
  }
  conversations.set(size, id);
  return id;
}

/** Opens the conversation and waits until all of it is loaded and its last rows stand. */
async function open(page, id) {
  await page.goto(`${BASE}/chat/${id}`);
  await expect(page.getByText(`still at rest test ${TURNS}.`).last()).toBeVisible({
    timeout: 60_000,
  });
  await page.evaluate(() => {
    const scroller = document.querySelector('[data-find-region="conversation"]');
    const content = scroller.firstElementChild;
    const rows = () => [...content.querySelectorAll(":scope > [data-stream-block]")];
    const mounted = () =>
      `${rows()[0].dataset.streamBlock} to ${rows().at(-1).dataset.streamBlock}`;
    window.rest = {
      scroller,
      rows,
      /** The first row that reaches well into the screen, and where it stands. */
      read: () => {
        const top = scroller.getBoundingClientRect().top;
        const row = rows().find((el) => el.getBoundingClientRect().bottom > top + 40);
        return { row, at: row.getBoundingClientRect().top - top };
      },
      /**
       * `look`'s answer as the next frame is painted: after the page's own observers, which may have
       * put right what a script saw before them.
       */
      painted: (look) =>
        new Promise((done) =>
          requestAnimationFrame(() => {
            const frame = new ResizeObserver(() => {
              frame.disconnect();
              done(look());
            });
            frame.observe(scroller);
          }),
        ),
      /** Does nothing for `ms`: how often the mounted rows changed, and how far the text went. */
      watch: async (ms) => {
        let last = mounted();
        let changes = 0;
        const watcher = new MutationObserver(() => {
          const now = mounted();
          if (now !== last) changes += 1;
          last = now;
        });
        watcher.observe(content, { childList: true });
        const { painted, read } = window.rest;
        const { row, at } = await painted(read);
        const top = scroller.getBoundingClientRect().top;
        let moved = 0;
        for (const until = performance.now() + ms; performance.now() < until;) {
          await new Promise((done) => setTimeout(done, 25));
          const now = await painted(() => row.getBoundingClientRect().top - top);
          moved = Math.max(moved, Math.abs(now - at));
        }
        watcher.disconnect();
        return { changes, moved, mounted: last };
      },
    };
  });
  // The pictures, cards and colours of the rows at the end, and the diagrams, which are drawn later
  // on a busy machine and change the page's height when they are.
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-slot="mermaid"][data-state="loading"]')).toHaveCount(0, {
    timeout: 120_000,
  });
  await page.waitForTimeout(1000);
  await page.mouse.move(700, 300);
}

/** Processor time the page's process has used, in seconds. */
async function clock(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  return async () => {
    const { metrics } = await cdp.send("Performance.getMetrics");
    return metrics.find((m) => m.name === "ProcessTime").value;
  };
}

/** Turns the wheel by `dy`, at most 200 px at a time, and waits until each turn has arrived. */
async function wheel(page, dy) {
  for (let left = Math.abs(dy); left > 0; left -= 200) {
    await page.evaluate(() => {
      const { scroller } = window.rest;
      window.rest.arrived = new Promise((done) =>
        scroller.addEventListener("scroll", () => requestAnimationFrame(() => done()), {
          once: true,
        }),
      );
    });
    await page.mouse.wheel(0, Math.sign(dy) * Math.min(200, left));
    await page.evaluate(() => window.rest.arrived);
  }
}

for (const [size, direction] of [
  ["m", -1],
  ["xl", 1],
]) {
  test(`at text size ${size} it rests at every place, ${direction < 0 ? "up" : "down"}`, async ({
    page,
    context,
  }) => {
    test.setTimeout(600_000);
    const id = await conversation(page, size);
    const each = Math.ceil(SPAN / STEP / TABS);
    const restless = [];
    let places = 0;
    await Promise.all(
      Array.from({ length: TABS }, async (_, tab) => {
        const own = tab === 0 ? page : await context.newPage();
        await open(own, id);
        const used = await clock(own);
        // Upwards from 200 px above the end; downwards back to there, one tab's share after another.
        const from = 200 + STEP * each * (direction < 0 ? tab : tab + 1);
        await wheel(own, -from);
        for (let n = 0; n < each; n += 1) {
          await wheel(own, direction * STEP);
          const at = await own.evaluate(() => window.rest.scroller.scrollTop);
          const { changes, moved, mounted } = await own.evaluate(
            (ms) => window.rest.watch(ms),
            REST_MS,
          );
          places += 1;
          // A page has something to do now and then (a list read again). One that trembles is busy
          // for as long as it stands there: over the limit, it is given another second.
          let share = Infinity;
          for (let tries = 0; tries < 3 && share > BUSY; tries += 1) {
            const before = await used();
            await own.waitForTimeout(tries === 0 ? 200 : REST_MS);
            share = ((await used()) - before) / (tries === 0 ? 0.2 : REST_MS / 1000);
          }
          if (changes > 1 || moved > 0.02 || share > BUSY)
            restless.push(
              `at ${at}: ${changes} changes, moved ${moved.toFixed(3)} px, ` +
                `${Math.round(share * 100)} % of a core, ${mounted}`,
            );
        }
        if (tab > 0) await own.close();
      }),
    );
    console.log(`REST ${size}: ${places} places, ${restless.length} restless`);
    expect(restless).toEqual([]);
  });
}

test("rows that leave and come back take the room they had", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await conversation(page, "m");
  await open(page, id);
  const place = () =>
    page.evaluate(() => {
      const { scroller, rows, read } = window.rest;
      const { row, at } = read();
      const { scrollTop, scrollHeight } = scroller;
      return { text: row.dataset.streamBlock, at, scrollTop, scrollHeight, rows: rows().length };
    });
  // The rows far above the end are let go of as the reader leaves it.
  const foot = () =>
    page.evaluate(() => {
      const { rows, scroller } = window.rest;
      return rows().at(-1).getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
    });
  const atEnd = await foot();
  const { scrollHeight: whole } = await place();
  const heights = [];
  const gone = [];
  for (let n = 0; n < 3; n += 1) {
    await wheel(page, -200);
    gone.push((await foot()) - atEnd);
    heights.push((await place()).scrollHeight - whole);
  }
  gone.forEach((px, n) => expect(Math.abs(px - 200 * (n + 1)), `${gone}`).toBeLessThan(0.02));
  // And come back as it returns: the view follows again, and stands at the end.
  for (let n = 0; n < 3; n += 1) {
    await wheel(page, 200);
    heights.push((await place()).scrollHeight - whole);
  }
  expect(Math.abs((await foot()) - atEnd)).toBeLessThan(0.02);
  heights.forEach((px) => expect(Math.abs(px), `the page: ${heights}`).toBeLessThanOrEqual(1));
  // Once up and down, so that every row on the way has been measured.
  await wheel(page, -4000);
  await wheel(page, 4000);
  await page.waitForTimeout(300);
  const before = await place();
  await wheel(page, -4000);
  await page.waitForTimeout(300);
  const away = await place();
  await wheel(page, 4000);
  await page.waitForTimeout(300);
  const after = await place();
  expect(away.text, "the reader went elsewhere").not.toBe(before.text);
  expect(after.text).toBe(before.text);
  expect(after.scrollTop).toBe(before.scrollTop);
  expect(Math.abs(after.at - before.at)).toBeLessThan(0.02);
  expect(Math.abs(away.scrollHeight - before.scrollHeight)).toBeLessThanOrEqual(1);
});

test("rows that fold under the screen's edge bring the next ones in", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await conversation(page, "m");
  await open(page, id);
  await wheel(page, -5000);
  await page.waitForTimeout(300);
  /** Px of mounted rows below the screen's foot. */
  const ahead = () =>
    page.evaluate(() => {
      const { scroller, rows } = window.rest;
      return rows().at(-1).getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
    });
  expect(await ahead()).toBeGreaterThan(400);
  await page.evaluate(() => {
    const { rows, read } = window.rest;
    const from = rows().indexOf(read().row);
    for (const row of rows().slice(from + 1)) {
      row.style.height = "20px";
      row.style.overflow = "hidden";
    }
  });
  await expect.poll(ahead, { timeout: 5_000 }).toBeGreaterThan(400);
});
