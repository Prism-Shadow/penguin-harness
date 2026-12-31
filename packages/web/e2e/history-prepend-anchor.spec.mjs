/**
 * Prepend scroll anchoring (unit-windowed history: TAIL_UNITS = OLDER_UNITS = 20).
 *
 * One Session is driven to 45 exchanges, so a fresh open loads the newest 20 turns and a
 * scroll to the top prepends the previous 20. Only the turns around the view are on the page, so
 * the transcript's height is what tells that they landed. For each starting scroll offset the spec
 * records where a visible prompt sits in the viewport before the prepend and after it
 * lands, plus a per-frame trace of that prompt's position in between. It reports numbers
 * (lines prefixed ANCHOR) and asserts that no frame in between moves the reader by more than 2px
 * or shows them nothing.
 *
 * The other test is about a turn too heavy for the first read: that begins in the middle of it, and
 * who scrolls up before its beginning is there, or in the very moment it joins, keeps their line;
 * so does who folds the sidebar meanwhile and unfolds it afterwards.
 *
 * START_TOPS (env, comma separated) overrides the starting offsets; default "0,150,0,150".
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "anchoruser";
const P = "password123";
const TURNS = 45;
const STARTS = (process.env.START_TOPS ?? "0,150,0,150").split(",").map(Number);

test.use({ viewport: { width: 1440, height: 860 } });

/** Reply completion marker: every mock turn-2 ends with this exact sentence. */
const REPLY = "Command finished";

async function setup(page) {
  await provisionAndLogin(page.request, U, P);
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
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
  const res = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8", approvalMode: "allow-all" },
    })
  ).json();
  return res.session.sessionId;
}

/** Sends a message and waits for its finished reply (a long page unmounts old turns). */
const sender = (page, ta) => async (text) => {
  await ta.click();
  await ta.fill(text);
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    ([sent, reply]) => {
      const page = document.querySelector("main").innerText;
      const at = page.lastIndexOf(sent);
      return at >= 0 && page.indexOf(reply, at) >= 0;
    },
    [text, REPLY],
    { timeout: 60_000 },
  );
};

const prompts = (page) => page.locator("[data-outline-anchor]");
const scroller = (page) => page.locator('[data-find-region="conversation"]');

test("a prepended window leaves the reader where they were (measured)", async ({ page }) => {
  test.setTimeout(600_000);
  const sessionId = await setup(page);
  await page.goto(`${BASE}/chat/${sessionId}`);
  const ta = page.getByPlaceholder(/输入消息/);
  await ta.waitFor();
  const send = sender(page, ta);
  for (let n = 1; n <= TURNS; n += 1) await send(`第 ${n} 问`);

  const results = [];
  for (const startTop of STARTS) {
    const requests = [];
    const onReq = (r) => {
      if (r.url().includes("/messages")) requests.push(r.url().replace(BASE, ""));
    };
    page.on("request", onReq);
    await page.reload();
    await expect(prompts(page).first()).toBeVisible();
    await expect(page.getByText(`第 ${TURNS} 问`, { exact: true }).first()).toBeVisible();
    await page.waitForTimeout(1500);
    const opened = await prompts(page).count();

    // Scroll, and from the first frame that shows a prompt there, before the older turns land,
    // measure it and start a per-frame trace.
    const before = await page.evaluate(async (top) => {
      const first = document.querySelector("[data-outline-anchor]");
      const c = first.closest(".overflow-y-auto");
      const { top: ct, bottom: cb } = c.getBoundingClientRect();
      const height = c.scrollHeight;
      c.scrollTop = top;
      let node;
      while (node === undefined) {
        await new Promise(requestAnimationFrame);
        node = [...document.querySelectorAll("[data-outline-anchor]")].find((n) => {
          const at = n.getBoundingClientRect().top;
          return at >= ct && at < cb;
        });
      }
      if (c.scrollHeight > height * 1.5) throw new Error("the older turns were there first");
      const key = node.getAttribute("data-outline-anchor");
      const trace = [];
      window.__anchorTrace = trace;
      window.__anchorStop = false;
      const t0 = performance.now();
      const tick = () => {
        const n = document.querySelector(`[data-outline-anchor="${key}"]`);
        trace.push({
          t: Math.round(performance.now() - t0),
          top: n ? Math.round(n.getBoundingClientRect().top * 10) / 10 : null,
          scrollTop: Math.round(c.scrollTop * 10) / 10,
          scrollHeight: c.scrollHeight,
          count: document.querySelectorAll("[data-outline-anchor]").length,
        });
        if (!window.__anchorStop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return {
        key,
        top: node.getBoundingClientRect().top,
        scrollTop: c.scrollTop,
        scrollHeight: c.scrollHeight,
        clientHeight: c.clientHeight,
        text: node.textContent.slice(0, 20),
      };
    }, startTop);

    await expect
      .poll(() => scroller(page).evaluate((el) => el.scrollHeight), { timeout: 20_000 })
      .toBeGreaterThan(before.scrollHeight * 1.5);
    const measure = async () => {
      await prompts(page)
        .and(page.locator(`[data-outline-anchor="${before.key}"]`))
        .waitFor();
      return page.evaluate((key) => {
        const n = document.querySelector(`[data-outline-anchor="${key}"]`);
        const c = n.closest(".overflow-y-auto");
        return {
          top: n.getBoundingClientRect().top,
          scrollTop: c.scrollTop,
          scrollHeight: c.scrollHeight,
          count: document.querySelectorAll("[data-outline-anchor]").length,
        };
      }, before.key);
    };
    const landed = await measure();
    await page.waitForTimeout(1000);
    const settled = await measure();
    const trace = await page.evaluate(() => {
      window.__anchorStop = true;
      return window.__anchorTrace;
    });
    page.off("request", onReq);
    // Compress the trace to the frames where anything changed.
    const changes = trace.filter(
      (f, i) =>
        i === 0 ||
        f.top !== trace[i - 1].top ||
        f.scrollTop !== trace[i - 1].scrollTop ||
        f.scrollHeight !== trace[i - 1].scrollHeight ||
        f.count !== trace[i - 1].count,
    );
    const r = {
      startTop,
      opened,
      prompt: before.text,
      before,
      landed,
      settled,
      displacementLanded: Math.round((landed.top - before.top) * 10) / 10,
      displacementSettled: Math.round((settled.top - before.top) * 10) / 10,
      grew: settled.scrollHeight - before.scrollHeight,
      // The farthest the prompt was from its place in any frame, and the frames it was missing in.
      strayed: Math.max(...trace.map((f) => (f.top === null ? 0 : Math.abs(f.top - before.top)))),
      missing: trace.filter((f) => f.top === null).length,
      requests,
      changes,
    };
    results.push(r);
    console.log(`ANCHOR ${JSON.stringify(r)}`);
  }
  for (const r of results) {
    console.log(
      `ANCHOR-SUMMARY start=${r.startTop} opened=${r.opened} loaded=${r.settled.count} ` +
        `grew=${r.grew}px displacement(landed)=${r.displacementLanded}px ` +
        `displacement(settled)=${r.displacementSettled}px strayed=${r.strayed}px ` +
        `missing=${r.missing} frames scrollTop ${r.before.scrollTop} -> ${r.settled.scrollTop}`,
    );
  }
  for (const r of results) {
    expect
      .soft(Math.abs(r.displacementSettled), `start ${r.startTop}: reader displaced`)
      .toBeLessThanOrEqual(2);
    expect.soft(r.strayed, `start ${r.startTop}: reader moved in between`).toBeLessThanOrEqual(2);
    expect.soft(r.missing, `start ${r.startTop}: frames without the reader's turn`).toBe(0);
  }
});

/** A Session whose one turn is too heavy for the first read. */
async function heavyTurn(page) {
  const sessionId = await setup(page);
  const sent = await page.request.post(`${BASE}/api/sessions/${sessionId}/tasks`, {
    data: { input: [{ type: "text", text: "heavy turn test" }] },
  });
  expect(sent.ok(), await sent.text()).toBeTruthy();
  const status = async () =>
    (await (await page.request.get(`${BASE}/api/sessions/${sessionId}`)).json()).session.status;
  await expect.poll(status, { timeout: 30_000 }).toBe("idle");
  return sessionId;
}

test("a turn whose beginning comes later leaves the reader at their line", async ({ page }) => {
  const sessionId = await heavyTurn(page);

  // By a wheel in the first frame that shows the end of the turn; the beginning is there soon after.
  await page.addInitScript(() => {
    const trace = (window.__trace = []);
    let line = null;
    const look = () => {
      requestAnimationFrame(look);
      const c = document.querySelector('[data-find-region="conversation"]');
      if (line === null) {
        if (!c || c.scrollTop < 400) return;
        c.dispatchEvent(new WheelEvent("wheel", { deltaY: -300, bubbles: true }));
        c.scrollTop -= 300;
        const foot = c.getBoundingClientRect().bottom;
        const seen = [...c.querySelectorAll("[data-slot=markdown] p")];
        line = seen.findLast((p) => p.getBoundingClientRect().bottom < foot);
      }
      trace.push({
        there: line.isConnected,
        top: line.getBoundingClientRect().top,
        height: c.scrollHeight,
      });
    };
    requestAnimationFrame(look);
  });
  await page.goto(`${BASE}/chat/${sessionId}`);
  await expect(page.getByText("heavy turn test", { exact: true }).last()).toBeAttached();
  await page.waitForTimeout(1000);
  const trace = await page.evaluate(() => window.__trace);
  expect(trace.at(-1).height, "the beginning came later").toBeGreaterThan(trace[0].height * 1.5);
  expect(trace.filter(({ there }) => !there).length, "frames after the text was drawn anew").toBe(
    0,
  );
  const strayed = Math.max(...trace.map(({ top }) => Math.abs(top - trace[0].top)));
  expect(strayed, "the line moved in between").toBeLessThanOrEqual(2);
});

test("a wheel in the moment the beginning joins moves the reader by the wheel", async ({
  page,
}) => {
  const sessionId = await heavyTurn(page);
  // After the commit, and before the frame in which the browser tells of the new height.
  await page.addInitScript(() => {
    let height = 0;
    new MutationObserver(() => {
      const c = document.querySelector('[data-find-region="conversation"]');
      if (!c || window.__at) return;
      if (height > 400 && c.scrollHeight > height * 1.5) {
        window.__at = { height, grown: c.scrollHeight };
        c.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
        c.scrollTop -= 40;
      }
      height = c.scrollHeight;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(`${BASE}/chat/${sessionId}`);
  await expect(page.getByText("heavy turn test", { exact: true }).last()).toBeAttached();
  await page.waitForFunction(() => window.__at !== undefined);
  await page.waitForTimeout(1000);
  const fromEnd = await page
    .locator('[data-find-region="conversation"]')
    .evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
  expect(Math.abs(fromEnd - 40), "beside the wheel's 40 px").toBeLessThanOrEqual(2);
});

test("a fold while the beginning is under way leaves the reader at their line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 860 });
  const sessionId = await heavyTurn(page);
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  const wire = await watchSocket(page);
  wire.answerLate(
    ({ path }) => /\/history\?.*before=/.test(path),
    () => held,
  );
  await page.goto(`${BASE}/chat/${sessionId}`);
  const view = page.locator('[data-find-region="conversation"]');
  await expect(view.locator("[data-slot=markdown] p").last()).toBeVisible();
  await page.waitForTimeout(1000);
  await view.hover();
  await page.mouse.wheel(0, -40);
  await page.waitForTimeout(700);
  const at = () =>
    view.evaluate((el) => {
      const foot = el.getBoundingClientRect().bottom;
      const seen = [...el.querySelectorAll("[data-slot=markdown] p")];
      window.__line ??= seen.findLast((p) => p.getBoundingClientRect().bottom < foot - 200);
      return { top: window.__line.getBoundingClientRect().top, height: el.scrollHeight };
    });
  const before = await at();
  await page.keyboard.press("ControlOrMeta+b");
  await page.waitForTimeout(1000);
  release();
  await expect.poll(async () => (await at()).height).toBeGreaterThan(before.height * 1.5);
  await page.waitForTimeout(500);
  await page.keyboard.press("ControlOrMeta+b");
  await page.waitForTimeout(1500);
  expect(Math.abs((await at()).top - before.top), "the line moved").toBeLessThanOrEqual(2);
});
