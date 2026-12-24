/**
 * Opening another conversation from the sidebar draws it where it stays: what the reader sees in
 * its first frame is where it is in the last one.
 *
 * Every painted frame after the press is read between its layout and its paint (an observer made
 * in the frame's own callback runs behind the app's), so a place held for a single frame counts.
 * Two lengths of conversation, each opened for the first time and again: `short` is filled in
 * after its first screen (all of its rows end up mounted), `long` reads its older turns behind
 * its first screen and then mounts only the rows around it.
 *
 * - Newest messages that do not fill the window alone (a short round behind a very long one) are
 *   painted once older ones stand above them, not at the top first.
 * - The message box has its height and its place from the first frame, also while the messages are
 *   still being read, at the conversation's end
 *   and where the reader left it in the middle, empty and with a message half written.
 * - The rows on screen keep their place; none is mounted a second time, none fades or slides in,
 *   nor does the text in them or anything in the message box.
 * - Conversations clicked one after another, faster than each settles, keep the reader's place.
 * - The buttons and figures of the bar above stand where they stay: on a return all of them from the
 *   first frame, on a first visit the cost joins at the start of the row and moves nothing.
 * - With a panel open beside it (the files, the start page) the same holds, and the transcript is
 *   as wide as it stays.
 * - The round button at the transcript's edge, or the handle it is tucked into, is there from the
 *   first frame, also when a panel opened beside the page before had taken its room.
 * - Before, while and after a reply is written every figure of the bar and every button in it keeps
 *   its place, wide or narrow.
 * - Back in one whose reply is still being written, all that came meanwhile is there in the first
 *   frame, by every way back; only what comes after is written out.
 * - A message sent there still rises in.
 * - Given a compaction threshold above the model's window, the notice about it stands over the
 *   message box from the first frame of the next conversation opened, and does not unfold there.
 * - The card that lists the files a reply names is there from the first frame, on a first visit, on
 *   a return and on a return to the middle. The server says beside the messages which of them exist;
 *   on a return it is asked again, and however late it answers, nothing moves.
 * - A picture and a diagram in a reply have their full size, on a first visit and on a return. When
 *   they come soon, they are there from the first frame and no text moves. When they are slower than
 *   the conversation waits, the text under them stays, and they are there at once on the return.
 *   While a diagram is laid out the page stays as tall as the window, without a scrollbar of its own.
 * - What is typed without a pause after New chat, or after a conversation was chosen in the search or
 *   clicked in the list, is in that one's box, every letter in order, and an Enter after it sends it
 *   there, once. A word being composed on the way is committed whole. The conversation that was left
 *   gets nothing. After a click on another and at once one back, it is in the one gone back to.
 * - An Enter that opens a conversation from its row, held or pressed twice, does not send its draft.
 * - Opening the find bar in the middle of a long conversation and closing it again mounts every row
 *   and then the ones on screen: the reader stays at the rows they were reading on every frame.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";
import { moveDock } from "./move-dock.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };

test.use({ viewport: { width: 1080, height: 720 } });

/** Signs in and points the Project at the mock model, with that context window; answers its id. */
async function setUp(page, contextWindow = 1_000_000) {
  await provisionAndLogin(page.request, "steadyuser", "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const put = await page.request.put(`${BASE}/api/projects/${projects[0].projectId}/models`, {
    data: {
      defaultModel: MODEL,
      models: [
        {
          ...MODEL,
          apiKey: "sk-mock",
          baseUrl: MOCK,
          contextWindow,
          // So dear that one short reply costs a few dollars and two cost over ten: a digit more.
          pricing: { cacheRead: 5000, cacheWrite: 25_000, output: 50_000 },
        },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  return projects[0].projectId;
}

/** A finished conversation of `turns`, each opened by a message of `words` words. */
async function conversation(page, projectId, title, turns, words) {
  const made = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
    {
      data: { ...MODEL, approvalMode: "allow-all" },
    },
  );
  expect(made.ok(), await made.text()).toBeTruthy();
  const id = (await made.json()).session.sessionId;
  const idle = async () =>
    (await (await page.request.get(`${BASE}/api/sessions/${id}`)).json()).session.status === "idle";
  for (let n = 1; n <= turns; n += 1) {
    const text = `${title} ${n}. ${"Some words to read here. ".repeat(words / 5)}`;
    const sent = await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
      data: { input: [{ type: "text", text }] },
    });
    expect(sent.ok(), await sent.text()).toBeTruthy();
    await expect.poll(idle, { timeout: 30_000, intervals: [60] }).toBe(true);
  }
  await page.request.patch(`${BASE}/api/sessions/${id}`, { data: { title } });
  return id;
}

/**
 * Reads every frame from here on: the shown conversation's rows, its message box, its scroller, the
 * icons of the bar above it and the round button at its edge with its handle.
 */
const watch = (page, id) =>
  page.evaluate((sessionId) => {
    const ids = new WeakMap();
    let made = 0;
    const idOf = (el) => ids.get(el) ?? (ids.set(el, (made += 1)), made);
    const frames = [];
    /** What veils a part of the page: every opacity and filter on it, in it and above it. */
    const veils = (part, pane) => {
      const above = [];
      for (let el = part.parentElement; el !== pane; el = el.parentElement) above.push(el);
      return [...above, part, ...part.querySelectorAll("*")]
        .map((el) => [el, getComputedStyle(el)])
        .filter(([, style]) => style.opacity !== "1" || style.filter !== "none")
        .map(([el, style]) => `${el.dataset.slot ?? el.localName} ${style.opacity} ${style.filter}`)
        .join(", ");
    };
    const read = () => {
      window.__look?.();
      const pane = document.querySelector(`[data-workspace-page="chat:${sessionId}"][data-pane]`);
      const scroller = pane?.querySelector("[data-find-region=conversation]");
      const composer = pane?.querySelector('[data-slot="composer"]');
      const box = composer?.getBoundingClientRect();
      const at = scroller?.getBoundingClientRect();
      const read = at?.height > 0 && scroller.checkVisibility({ visibilityProperty: true });
      if (pane && !(read && box?.height)) window.__empty += 1;
      if (!box?.height) return;
      const t = Math.round(performance.now());
      const boxAt = `${Math.round(box.top)} to ${Math.round(box.bottom)}`;
      // The messages are still being read: the box is there, and it is where it stays.
      if (!read) return void frames.push({ t, boxAt, reading: true });
      const rows = {};
      for (const el of scroller.querySelectorAll("[data-stream-block]")) {
        const r = el.getBoundingClientRect();
        if (r.bottom <= at.top || r.top >= at.bottom) continue;
        rows[el.dataset.streamBlock] = {
          element: idOf(el),
          bottom: Math.round(r.bottom),
          exact: r.bottom,
          // A row can stand still while the text in it moves. The labels of a diagram are its own.
          texts: [...el.querySelectorAll("p:not(svg p)")]
            .map((text) => text.getBoundingClientRect())
            .filter(({ top, bottom }) => bottom > at.top && top < at.bottom)
            .map(({ bottom }) => Math.round(bottom)),
          veils: veils(el, pane),
        };
      }
      const bar = {};
      for (const el of pane.querySelectorAll("[data-session-toolbar] svg")) {
        if (!el.checkVisibility({ visibilityProperty: true })) continue;
        const { width, right } = el.getBoundingClientRect();
        if (width > 0) bar[el.classList[1]] = { right: Math.round(right), veils: veils(el, pane) };
      }
      const launcher = [
        ["ball", '[data-testid="dock-launcher-ball"]'],
        ["handle", '[data-slot="floating-ball-handle"]'],
      ].map(([part, selector]) => {
        const el = pane.querySelector(selector);
        if (!el) return `no ${part}`;
        const { x, y, height } = el.getBoundingClientRect();
        const area = el.closest('[data-slot="floating-ball"]').getBoundingClientRect();
        const middle = Math.abs(y + height / 2 - (area.top + area.height / 2)) < 1;
        return `${part} at ${Math.round(x)}, ${Math.round(y)}${middle ? ", half way down" : ""}, veiled by "${veils(el, pane)}"`;
      });
      frames.push({
        t,
        boxAt,
        box: Math.round(box.height),
        boxVeils: composer ? veils(composer, pane) : "",
        head: Math.round(at.top),
        foot: Math.round(at.bottom),
        column: `${Math.round(at.left)} to ${Math.round(at.right)}`,
        bar,
        launcher: launcher.join("; "),
        rows,
      });
    };
    window.__stopWatching = false;
    window.__frames = frames;
    window.__empty = 0;
    // What is painted is what stands after the last of the page's own resize observers, which may
    // take several rounds in a frame. Each round goes only to elements deeper than those of the
    // one before, so the probes lie deeper than anything of the page and take no round from it.
    const probes = [];
    let nest = document.body.appendChild(document.createElement("div"));
    nest.style.cssText = "position: fixed; top: 0; left: 0; visibility: hidden; contain: strict";
    for (let depth = 0; depth < 200; depth += 1) {
      nest = nest.appendChild(document.createElement("div"));
      nest.style.cssText = "width: 9px; height: 9px";
      if (depth >= 192) probes.push(nest);
    }
    const tick = () => {
      if (window.__stopWatching) return probes[0].closest("body > div").remove();
      let round = 0;
      const observer = new ResizeObserver(() => {
        round += 1;
        if (round < probes.length) return observer.observe(probes[round]);
        observer.disconnect();
        read();
      });
      observer.observe(probes[0]);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, id);

/** The frames, once the conversation has stood still for a second. */
async function frames(page) {
  await page.waitForFunction(
    () => {
      const f = window.__frames;
      if (f.length < 2) return false;
      const { t, ...last } = f.at(-1);
      if (last.reading) return false;
      const same = JSON.stringify(last);
      const since = f.findLast(({ t: _, ...frame }) => JSON.stringify(frame) !== same)?.t ?? f[0].t;
      return t - since > 1000;
    },
    null,
    { timeout: 120_000 },
  );
  return page.evaluate(() => {
    window.__stopWatching = true;
    return window.__frames;
  });
}

const row = (page, id) => page.locator(`[data-slot=sidebar] [data-session-id="${id}"]`).first();

/**
 * Opens the conversation from its sidebar row and says what moved in the frames that followed. On a
 * first visit (`again` false) an icon may join the bar after its first frame, and fade in there.
 * `whole` waits for what comes later than a second.
 */
async function open(page, id, again = true, whole = async () => {}) {
  await row(page, id).hover();
  await watch(page, id);
  await row(page, id).click();
  await whole();
  const seen = await frames(page);
  const last = seen.at(-1);
  const moved = [];
  // A conversation that is still in memory comes with its page, not after it.
  const empty = await page.evaluate(() => window.__empty);
  if (again && empty > 0) moved.push(`${empty} frames of its page without its content`);
  for (const [i, frame] of seen.entries()) {
    if (frame.boxAt !== last.boxAt)
      moved.push(`frame ${i}: message box from ${frame.boxAt}, then ${last.boxAt}`);
    if (frame.reading) continue;
    if (frame.boxVeils !== last.boxVeils)
      moved.push(`frame ${i}: message box "${frame.boxVeils}", then "${last.boxVeils}"`);
    if (frame.foot !== last.foot)
      moved.push(`frame ${i}: transcript ends at ${frame.foot}, then ${last.foot}`);
    if (frame.column !== last.column)
      moved.push(`frame ${i}: transcript from ${frame.column}, then ${last.column}`);
    if (frame.launcher !== last.launcher)
      moved.push(`frame ${i}: ${frame.launcher}, then ${last.launcher}`);
    for (const [icon, is] of Object.entries(last.bar)) {
      const was = frame.bar[icon];
      if (was === undefined && !again) continue;
      if (was?.right !== is.right)
        moved.push(`frame ${i}: ${icon} in the bar ends at ${was?.right}, then ${is.right}`);
      else if (again && was.veils !== is.veils)
        moved.push(`frame ${i}: ${icon} in the bar is veiled by "${was.veils}"`);
    }
    for (const icon of Object.keys(frame.bar))
      if (!(icon in last.bar)) moved.push(`frame ${i}: ${icon} is in the bar, later gone`);
    for (const [key, is] of Object.entries(last.rows)) {
      const was = frame.rows[key];
      if (was === undefined) moved.push(`frame ${i}: ${key} is not there`);
      else if (was.element !== is.element) moved.push(`frame ${i}: ${key} is mounted again later`);
      else if (Math.abs(was.bottom - is.bottom) > 1) {
        moved.push(`frame ${i}: ${key} ends at ${was.bottom}, then ${is.bottom}`);
      } else if (
        was.texts.length !== is.texts.length ||
        was.texts.some((bottom, n) => Math.abs(bottom - is.texts[n]) > 1)
      ) {
        moved.push(`frame ${i}: the texts of ${key} end at ${was.texts}, then ${is.texts}`);
      } else if (was.veils !== is.veils) {
        moved.push(`frame ${i}: ${key} is veiled by "${was.veils}", then "${is.veils}"`);
      }
    }
  }
  return { moved, last, seen };
}

test("a short last round is painted where it stays", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const projectId = await setUp(page);
  const other = await conversation(page, projectId, "Other", 1, 5);
  // 80 KB: more than the first read holds, so that one brings the last round alone.
  const id = await conversation(page, projectId, "Report", 1, 16_000);
  await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
    data: { input: [{ type: "text", text: "Thank you." }] },
  });
  // Older messages join above, so they are not there from the first frame.
  const joined = (line) => !line.endsWith("is not there");
  for (let visit = 1; visit <= 2; visit += 1) {
    await page.goto(`${BASE}/chat/${other}`);
    await expect(row(page, id)).toBeVisible();
    await expect(page.locator("[data-pane] [data-stream-block]").first()).toBeVisible();
    const { moved, last } = await open(page, id, false);
    expect.soft(moved.filter(joined), `first visit ${visit}`).toEqual([]);
    expect(Object.keys(last.rows).length, "older messages stand above it").toBeGreaterThan(2);
  }

  // The same with older messages that take their time.
  await page.goto(`${BASE}/chat/${other}`);
  await expect(row(page, id)).toBeVisible();
  const socket = await watchSocket(page);
  await page.reload();
  await expect(page.locator("[data-pane] [data-stream-block]").first()).toBeVisible();
  socket.slowDown(({ path }) => (/history.*before/.test(path) ? 2500 : 0));
  const shown = page.locator(`[data-workspace-page="chat:${id}"] [data-stream-block]`);
  const { moved } = await open(page, id, false, async () => {
    await expect(shown).toHaveCount(2);
    await expect(shown).toHaveCount(4, { timeout: 20_000 });
  });
  expect(moved.filter(joined)).toEqual([]);
});

// The narrower window has the round button tucked into the edge, the wider one has it at rest.
for (const [width, height, panels] of [
  [1080, 720, false],
  [1440, 900, false],
  [1440, 900, true],
]) {
  const beside = panels ? ", beside its panel" : "";
  test(`a conversation opened from the sidebar stands still, ${width} px wide${beside}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    test.setTimeout(600_000);
    const projectId = await setUp(page);
    const sessions = {
      other: await conversation(page, projectId, "Other", 1, 5),
      short: await conversation(page, projectId, "Short", 8, 150),
      // 12 KB a turn: the first read (64 KiB) holds five of them, the rest come behind it.
      long: await conversation(page, projectId, "Long", 14, 2400),
    };
    if (panels) {
      // The files beside the short one, the start page beside the long one, nothing beside the
      // other. The page is loaded again after it, so the first visits are first ones.
      await page.goto(`${BASE}/chat/${sessions.short}`);
      const pane = page.locator("[data-pane]");
      await pane.getByTestId("dock-toggle-bottom").click();
      await pane.getByTestId("dock-pick-workspace").click();
      await moveDock(pane);
      await expect(pane.locator('[data-dock-panel="workspace"]')).toBeVisible();
      await page.goto(`${BASE}/chat/${sessions.long}`);
      await pane.getByTestId("dock-toggle-right").click();
      await expect(pane.getByTestId("dock-picker")).toBeVisible();
      await page.waitForTimeout(1000);
    }

    await page.goto(`${BASE}/chat/${sessions.other}`);
    await expect(row(page, sessions.long)).toBeVisible();
    for (const visit of ["first", "second"]) {
      for (const name of ["short", "long"]) {
        const { moved, last } = await open(page, sessions[name], visit === "second");
        expect.soft(moved, `${visit} visit to ${name}`).toEqual([]);
        if (!panels) expect.soft(last.launcher).toContain("half way down");
        await open(page, sessions.other);
      }
    }

    // Left in the middle: the place is there from the first frame, and the box is as high as at the end.
    const atEnd = (await open(page, sessions.short)).last.box;
    await page.locator("[data-pane] [data-find-region=conversation]").hover();
    await page.mouse.wheel(0, -700);
    await page.waitForTimeout(600);
    await watch(page, sessions.short);
    const left = (await frames(page)).at(-1).rows;
    await open(page, sessions.other);
    const middle = await open(page, sessions.short);
    for (const [key, { bottom }] of Object.entries(left)) {
      const back = middle.last.rows[key]?.bottom;
      const now = `${back} among ${Object.keys(middle.last.rows)}`;
      expect(Math.abs(back - bottom), `${key} was at ${bottom}, now ${now}`).toBeLessThanOrEqual(1);
    }
    expect(middle.moved, "back where the reader left it").toEqual([]);
    expect(middle.last.box, "the box does not depend on where the reader is").toBe(atEnd);

    // Left with a message half written: the box is as high as its lines from the first frame.
    await page.locator('[data-pane] [data-slot="composer"] textarea').fill("One\ntwo\nthree");
    await page.waitForTimeout(600);
    await open(page, sessions.other);
    const drafted = await open(page, sessions.short);
    expect(drafted.moved, "back to the message half written").toEqual([]);
    expect(drafted.last.box).toBeGreaterThan(atEnd);
  });
}

test("a conversation left in the middle with words in its box comes back as it was", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const projectId = await setUp(page);
  const turns = 8;
  const middle = await conversation(page, projectId, "Middle", turns, 150);
  const other = await conversation(page, projectId, "Aside", 1, 5);
  await page.goto(`${BASE}/chat/${middle}`);
  const words = page.locator('[data-pane] [data-slot="composer"] textarea');
  await page.locator("[data-pane] [data-find-region=conversation]").hover();
  await page.mouse.wheel(0, -1500);
  await words.fill("half a thought");
  await watch(page, middle);
  const left = (await frames(page)).at(-1);
  // On a slow machine the rows above come in long after they were asked for.
  const cdp = await page.context().newCDPSession(page);
  const slowed = (rate) => cdp.send("Emulation.setCPUThrottlingRate", { rate });
  for (const [visit, rate] of [
    ["first", 1],
    ["second", 1],
    ["slow", 4],
    ["slowest", 12],
  ]) {
    await open(page, other);
    await slowed(rate);
    const back = await open(page, middle);
    const at = (rows) => Object.entries(rows).map(([key, { bottom }]) => [key, bottom]);
    expect(at(back.last.rows), `the rows, ${visit} return`).toEqual(at(left.rows));
    // Rounded, a row that is a fraction off passes on most screens and is drawn a pixel off on some.
    for (const [key, { exact }] of Object.entries(left.rows)) {
      const off = Math.abs(back.last.rows[key].exact - exact);
      expect(off, `${key} to the fraction, ${visit} return`).toBeLessThan(1 / 16);
    }
    expect(back.last.box, `the message box, ${visit} return`).toBe(left.box);
    expect(back.moved, `${visit} return`).toEqual([]);
    await expect(words).toHaveValue("half a thought");
  }

  // Held for the rows that come in, not against the reader: who scrolls meanwhile gets there.
  const region = page.locator("[data-pane] [data-find-region=conversation]");
  const line = region.locator('[data-stream-block="turn-17"]');
  const drawn = region.locator("[data-stream-block]");
  const bottom = async () => (await line.boundingBox()).y + (await line.boundingBox()).height;
  for (const by of [-60, 60]) {
    await slowed(1);
    await open(page, other);
    await slowed(12);
    await row(page, middle).click();
    await expect(line).toBeVisible();
    const from = await bottom();
    await region.hover();
    await page.mouse.wheel(0, by);
    // Every turn is a question and its answer.
    await expect(drawn).toHaveCount(2 * turns);
    await expect.poll(async () => Math.abs(from - by - (await bottom()))).toBeLessThanOrEqual(1);
  }
});

test("a conversation pressed past is not shown, and the next comes at full strength", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const projectId = await setUp(page);
  const ids = [
    await conversation(page, projectId, "First", 8, 150),
    await conversation(page, projectId, "Second", 8, 150),
    await conversation(page, projectId, "Third", 1, 5),
  ];
  await page.goto(`${BASE}/chat/${ids[0]}`);
  for (const id of [...ids, ids[0]]) await open(page, id, false);
  for (const pause of [20, 40, 60, 80]) {
    await page.evaluate(() => {
      window.__pages = [];
      window.__watching = true;
      const look = () => {
        const seen = [...document.querySelectorAll("[data-workspace-page]")].flatMap((slot) => {
          const { opacity, visibility, display } = getComputedStyle(slot);
          const drawn = display !== "none" && visibility === "visible" && Number(opacity) > 0;
          return drawn ? [Number(opacity)] : [];
        });
        window.__pages.push(seen.join(" "));
        if (window.__watching) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    for (const id of [ids[1], ids[2], ids[0], ids[1], ids[2]]) {
      await row(page, id).click();
      await page.waitForTimeout(pause);
    }
    await expect(page.locator(`[data-pane][data-workspace-page="chat:${ids[2]}"]`)).toBeVisible();
    await page.waitForTimeout(500);
    const seen = await page.evaluate(() => {
      window.__watching = false;
      return window.__pages;
    });
    expect([...new Set(seen)], `${pause} ms between presses`).toEqual(["1"]);
    await open(page, ids[0]);
  }
});

test("words typed at once after a conversation was chosen never go to the one that was left", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const projectId = await setUp(page);
  const chosen = await conversation(page, projectId, "Middle", 8, 150);
  const left = await conversation(page, projectId, "Aside", 1, 5);
  const words = page.locator('[data-pane] [data-slot="composer"] textarea');
  const { calls } = await watchSocket(page);
  await page.goto(`${BASE}/chat/${chosen}`);
  await expect(words).toBeVisible();
  // Slow enough that the words come while the conversation is still being prepared.
  const slow = await page.context().newCDPSession(page);
  for (const pause of [60, 100, 140, 180]) {
    await row(page, left).click();
    await expect(page.locator(`[data-pane][data-workspace-page="chat:${left}"]`)).toBeVisible();
    await words.click();
    await page.evaluate(() => {
      window.__typed = [];
      const note = ({ target }) =>
        window.__typed.push(target.closest?.("[data-workspace-page]")?.dataset.workspacePage);
      addEventListener("input", note, { capture: true });
    });
    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog");
    await palette.getByRole("combobox").pressSequentially("Middle");
    await expect(palette.getByRole("option", { name: /Middle/ }).first()).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await slow.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await page.evaluate(() => (window.__typed.length = 0));
    await page.keyboard.press("Enter");
    await page.waitForTimeout(pause);
    await page.keyboard.type("hello", { delay: 25 });
    await page.waitForTimeout(1500);
    await slow.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    expect(await page.evaluate(() => window.__typed), `typed after ${pause} ms`).not.toContain(
      `chat:${left}`,
    );
    // The keyboard is the chosen conversation's now, and so is every letter.
    await expect(words).toBeFocused();
    await expect(words).toHaveValue("hello");
    await words.fill("");
    await row(page, left).click();
    await expect(words).toHaveValue("");
  }
  // A page also asks about its conversation's folder with a POST.
  const sent = calls.filter(
    ({ method, path }) => method === "POST" && path.includes(left) && !path.endsWith("/files/stat"),
  );
  expect(sent, "sent to the conversation that was left").toEqual([]);

  // Chosen, and given up for the one on screen before it was there: that one goes on as it was.
  const middleOf = async (id) => {
    const { x, y, width, height } = await row(page, id).boundingBox();
    return [x + width / 2, y + height / 2];
  };
  const [there, back] = [await middleOf(chosen), await middleOf(left)];
  await slow.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await page.mouse.click(...there);
  await page.mouse.click(...back);
  await page.waitForTimeout(1500);
  await slow.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await expect(page).toHaveURL(new RegExp(left));
  await expect(words).toBeFocused();
  await page.keyboard.type("still here");
  await expect(words).toHaveValue("still here");
});

test("a message typed without a pause after a click in the list is sent there, whole and once", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const projectId = await setUp(page);
  const chosen = await conversation(page, projectId, "Middle", 6, 100);
  const left = await conversation(page, projectId, "Aside", 1, 5);
  const words = page.locator('[data-pane] [data-slot="composer"] textarea');
  const slow = await page.context().newCDPSession(page);
  const speed = (rate) => slow.send("Emulation.setCPUThrottlingRate", { rate });
  const history = async (id) =>
    (await page.request.get(`${BASE}/api/sessions/${id}/history`)).text();
  for (const rate of [1, 6]) {
    const message = `clicked, at ${rate}, whole`;
    await page.goto(`${BASE}/chat/${left}`);
    await words.click();
    // The row is pressed and nothing is waited for: no test of whether it is ready to be clicked.
    const { x, y, width, height } = await row(page, chosen).boundingBox();
    await speed(rate);
    await page.mouse.click(x + width / 2, y + height / 2);
    await page.keyboard.type(message);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(chosen));
    await speed(1);
    await expect.poll(async () => (await history(chosen)).split(message).length - 1).toBe(1);
    await expect(words).toHaveValue("");
    expect(await history(left)).not.toContain(message);
  }
});

test("words typed after going back at once are in the conversation gone back to", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const projectId = await setUp(page);
  const back = await conversation(page, projectId, "Middle", 6, 100);
  const passed = await conversation(page, projectId, "Aside", 6, 100);
  const words = (id) =>
    page.locator(`[data-workspace-page="chat:${id}"] [data-slot="composer"] textarea`);
  const slow = await page.context().newCDPSession(page);
  const speed = (rate) => slow.send("Emulation.setCPUThrottlingRate", { rate });
  const history = async (id) =>
    (await page.request.get(`${BASE}/api/sessions/${id}/history`)).text();
  await page.goto(`${BASE}/chat/${back}`);
  await expect(words(back)).toBeFocused();
  for (const rate of [1, 6])
    // Before the router has the other's address, before the page has it, and while it is prepared.
    for (const pause of [0, 15, 60]) {
      const text = `back after ${pause} at ${rate}.`;
      const at = await Promise.all([passed, back].map((id) => row(page, id).boundingBox()));
      await speed(rate);
      for (const [n, { x, y, width, height }] of at.entries()) {
        await page.mouse.click(x + width / 2, y + height / 2);
        if (n === 0) await page.waitForTimeout(pause);
      }
      await page.keyboard.type(text);
      await speed(1);
      await expect(page).toHaveURL(new RegExp(back));
      await expect(words(back)).toHaveValue(text);
      await expect(words(back)).toBeFocused();
      const others = await words(passed).evaluateAll((boxes) => boxes.map(({ value }) => value));
      expect(others.join(""), "the box of the one passed, while it is there").toBe("");
      // With words in the box already, the next ones follow them, and an Enter sends them all.
      const [there, here] = at;
      await speed(rate);
      await page.mouse.click(there.x + there.width / 2, there.y + there.height / 2);
      await page.waitForTimeout(pause);
      await page.mouse.click(here.x + here.width / 2, here.y + here.height / 2);
      await page.keyboard.type(" And more.");
      await speed(1);
      await expect(words(back)).toHaveValue(`${text} And more.`);
      await page.keyboard.press("Enter");
      await expect(words(back)).toHaveValue("");
      await expect
        .poll(async () => (await history(back)).split(`${text} And more.`).length - 1)
        .toBe(1);
      expect(await history(passed)).not.toContain(text);
    }
});

test("an Enter that opens a conversation from its row does not send the draft there", async ({
  page,
}) => {
  const projectId = await setUp(page);
  const drafted = await conversation(page, projectId, "Middle", 6, 100);
  const other = await conversation(page, projectId, "Aside", 1, 5);
  const words = (id) =>
    page.locator(`[data-workspace-page="chat:${id}"] [data-slot="composer"] textarea`);
  const history = async () =>
    (await page.request.get(`${BASE}/api/sessions/${drafted}/history`)).text();
  await page.goto(`${BASE}/chat/${drafted}`);
  // Words that are nowhere in what a conversation starts with.
  const draft = "a draft for the harbour";
  await words(drafted).fill(draft);
  await row(page, other).click();
  await expect(words(other)).toBeFocused();
  // Held down on the row until the conversation is there, and for a while then.
  await row(page, drafted).focus();
  for (let n = 0; n < 40; n += 1) {
    await page.keyboard.down("Enter");
    await page.waitForTimeout(25);
  }
  await page.keyboard.up("Enter");
  await expect(words(drafted)).toBeFocused();
  // On the row of the one on screen, pressed twice.
  await page.keyboard.press("Shift+Tab");
  await row(page, drafted).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1000);
  await expect(words(drafted)).toHaveValue(draft);
  expect(await history()).not.toContain(draft);
});

test("a message typed without a pause after New chat is sent there, whole and once", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const projectId = await setUp(page);
  const left = await conversation(page, projectId, "Aside", 2, 50);
  const { calls } = await watchSocket(page);
  const words = page.locator('[data-pane] [data-slot="composer"] textarea');
  const slow = await page.context().newCDPSession(page);
  const speed = (rate) => slow.send("Emulation.setCPUThrottlingRate", { rate });
  const turns = async (id) => {
    const answer = await page.request.get(`${BASE}/api/sessions/${id}/history`);
    return (await answer.text()).split("another one, whole").length - 1;
  };
  for (const rate of [1, 6]) {
    await page.goto(`${BASE}/chat/${left}`);
    await words.click();
    await speed(rate);
    const from = calls.length;
    await page.keyboard.press("ControlOrMeta+Alt+n");
    await page.keyboard.type("another one, whole");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/chat\/session-/);
    await expect(page).not.toHaveURL(new RegExp(left));
    await speed(1);
    await expect(words).toHaveValue("");
    const made = page.url().split("/").at(-1);
    const posts = calls.slice(from).filter(({ method }) => method === "POST");
    const tasks = posts.filter(({ path }) => path.endsWith("/tasks"));
    expect(tasks.map(({ path }) => path.split("/").at(-2))).toEqual([made]);
    expect(await turns(left), `in the conversation that was left, slowed ${rate} times`).toBe(0);
  }

  // Composed on the way, and committed when the page is there.
  const compose = (text) =>
    slow.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  await page.goto(`${BASE}/chat/${left}`);
  await words.click();
  await speed(6);
  await page.keyboard.press("ControlOrMeta+Alt+n");
  await compose("ni");
  await compose("ni hao");
  await page.waitForURL(/\/chat\/new/);
  await speed(1);
  await expect(page.locator('[data-pane][data-workspace-page="chat:new"]')).toBeVisible();
  await compose("ni hao ma");
  await slow.send("Input.insertText", { text: "你好吗" });
  await expect(words).toHaveValue("你好吗");
  await expect(words).toBeFocused();
});

test("quick clicks between two conversations keep the place in each", async ({ page }) => {
  test.setTimeout(600_000);
  const projectId = await setUp(page);
  const middle = await conversation(page, projectId, "Middle", 8, 150);
  const other = await conversation(page, projectId, "Aside", 1, 5);
  await page.goto(`${BASE}/chat/${middle}`);
  await page.locator("[data-pane] [data-find-region=conversation]").hover();
  await page.mouse.wheel(0, -1500);
  await page.waitForTimeout(500);
  await watch(page, middle);
  const left = (await frames(page)).at(-1).rows;
  for (const pause of [0, 20, 60, 120, 250]) {
    // Shown and left again before its place is restored, then opened to stay.
    for (const id of [other, middle, other]) {
      await row(page, id).click();
      await page.waitForTimeout(pause);
    }
    await watch(page, middle);
    await row(page, middle).click();
    const back = (await frames(page)).at(-1).rows;
    for (const [key, { bottom }] of Object.entries(left)) {
      const now = `${back[key]?.bottom} among ${Object.keys(back)}`;
      expect(
        Math.abs(back[key]?.bottom - bottom),
        `${pause} ms between clicks: ${key} was at ${bottom}, now ${now}`,
      ).toBeLessThanOrEqual(1);
    }
  }
});

test("the round button stays where the reader put it, in every conversation", async ({ page }) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const projectId = await setUp(page);
  const one = await conversation(page, projectId, "One", 1, 5);
  const two = await conversation(page, projectId, "Two", 8, 150);
  await page.goto(`${BASE}/chat/${one}`);
  await expect(row(page, two)).toBeVisible();
  const ball = page.locator('[data-pane] [data-testid="dock-launcher-ball"]');
  const from = await ball.boundingBox();
  await page.mouse.move(from.x + 24, from.y + 24);
  await page.mouse.down();
  await page.mouse.move(from.x - 700, from.y - 120, { steps: 8 });
  await page.mouse.up();
  await watch(page, one);
  const { launcher } = (await frames(page)).at(-1);
  const there = await ball.boundingBox();
  expect(there.x, "it settled against the left side").toBeLessThan(from.x - 700);
  for (const id of [two, one]) {
    const { moved, last } = await open(page, id);
    expect(last.launcher).toBe(launcher);
    expect(moved.filter((line) => line.includes("ball"))).toEqual([]);
  }
  await ball.hover();
  await page.locator('[data-pane] [data-slot="floating-ball-tuck"]').click();
  await open(page, two);
  await expect(page.locator('[data-pane] [data-slot="floating-ball-handle"]')).toBeVisible();
  await expect(page.locator('[data-pane] [data-slot="floating-ball-wrapper"]')).toHaveAttribute(
    "data-tucked",
  );
});

test("the round button is at rest at once on a page opened from beside a panel", async ({
  page,
}) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const projectId = await setUp(page);
  const one = await conversation(page, projectId, "One", 1, 5);
  const two = await conversation(page, projectId, "Two", 1, 5);
  await page.goto(`${BASE}/chat/${two}`);
  await expect(row(page, one)).toBeVisible();
  await open(page, one);
  // Opened in this sitting, the panel takes the room of the button on its way in.
  await page.locator("[data-pane]").getByTestId("dock-toggle-right").click();
  await expect(page.locator("[data-pane]").getByTestId("dock-picker")).toBeVisible();
  await page.waitForTimeout(1000);
  const { moved, last } = await open(page, two);
  expect(last.launcher).toMatch(/^ball at .* half way down.*; no handle$/);
  expect(moved.filter((line) => /ball|handle/.test(line))).toEqual([]);
});

// The wide bar draws the figures, the narrow one only the icon that opens them.
for (const width of [1080, 480]) {
  test(`the bar's figures and buttons stand before, during and after a reply, ${width} px wide`, async ({
    page,
  }) => {
    test.setTimeout(600_000);
    await page.setViewportSize({ width, height: 720 });
    // From the fifth question on the outline has its button in the bar, and the tokens are 1.9k.
    const id = await conversation(page, await setUp(page), "Counted", 5, 5);
    await page.goto(`${BASE}/chat/${id}`);
    const text = page.locator('[data-pane] [data-slot="composer"] textarea');
    await text.click();
    await text.fill("slow text test");
    await page.waitForTimeout(1500);
    // Both edges of every button of the bar on each frame, and where each figure and its icon start.
    await page.evaluate(() => {
      window.__bar = [];
      const tick = () => {
        const at = {};
        let said = "";
        const buttons = "[data-pane] :is([data-session-toolbar], [data-panel-switches]) button";
        for (const el of document.querySelectorAll(buttons)) {
          const { left, right } = el.getBoundingClientRect();
          if (left === right) continue;
          const name = el.getAttribute("aria-label");
          at[name ?? "figures"] = name ? `${left} to ${right}` : `to ${right}`;
          if (name) continue;
          said = el.textContent;
          for (const icon of el.querySelectorAll("svg")) {
            if (!icon.checkVisibility({ opacityProperty: true })) continue;
            at[icon.classList[1]] = `from ${icon.getBoundingClientRect().left}`;
            const figure = icon.nextElementSibling;
            if (!figure) continue;
            // The text itself: its box may be wider.
            const range = document.createRange();
            const texts = document.createTreeWalker(figure, NodeFilter.SHOW_TEXT);
            const lefts = [];
            while (texts.nextNode()) {
              if (!texts.currentNode.parentElement.checkVisibility()) continue;
              range.selectNodeContents(texts.currentNode);
              const text = range.getBoundingClientRect();
              if (text.width > 1) lefts.push(text.left);
            }
            at[`${icon.classList[1]}'s figure`] = `from ${Math.min(...lefts)}`;
          }
        }
        window.__bar.push({ at, said });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-pane]")).toContainText("chunk-39", { timeout: 60_000 });
    await page.waitForTimeout(3000);
    const bars = await page.evaluate(() => window.__bar);
    const first = bars[0].at;
    expect(Object.keys(first).length).toBeGreaterThan(width === 1080 ? 5 : 3);
    const moved = new Set();
    for (const { at } of bars)
      for (const [name, was] of Object.entries(first))
        if (at[name] !== was) moved.add(`${name} ${was}, then ${at[name]}`);
    expect([...moved]).toEqual([]);
    expect(new Set(bars.map(({ said }) => said)).size, "the figures counted").toBeGreaterThan(3);
  });
}

for (const way of ["the sidebar", "Back", "Agents"]) {
  test(`a reply still being written is whole when the reader comes back by ${way}`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const projectId = await setUp(page);
    const other = await conversation(page, projectId, "Aside", 1, 5);
    const id = await conversation(page, projectId, "Written", 1, 5);
    await page.goto(`${BASE}/chat/${id}`);
    await expect(row(page, other)).toBeVisible();
    const text = page.locator('[data-pane] [data-slot="composer"] textarea');
    await text.click();
    // One chunk each 200 ms.
    await text.fill("slow text test");
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-pane]")).toContainText("chunk-12 ", { timeout: 30_000 });
    // The last chunk on every painted frame this conversation is on screen.
    await page.evaluate((sessionId) => {
      window.__written = [];
      const read = () => {
        const pane = document.querySelector(`[data-workspace-page="chat:${sessionId}"][data-pane]`);
        const last = pane?.innerText.match(/chunk-(\d+)(?![^]*chunk-)/)?.[1];
        if (last !== undefined) window.__written.push([performance.now(), Number(last)]);
      };
      const tick = () => {
        const painted = new ResizeObserver(() => {
          painted.disconnect();
          read();
        });
        painted.observe(document.documentElement);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, id);
    if (way === "Agents") {
      await page.locator('[data-slot=sidebar] a[href="/agents"]').first().click();
      await expect(page).toHaveURL(/agents/);
    } else {
      await row(page, other).click();
      await expect(page.locator(`[data-workspace-page="chat:${other}"][data-pane]`)).toBeVisible();
    }
    // The address changes first: until the conversation has gone, its frames are still the ones left.
    await expect(page.locator(`[data-workspace-page="chat:${id}"][data-pane]`)).toHaveCount(0);
    const read = await page.evaluate(() => window.__written.splice(0).at(-1)[1]);
    await page.waitForTimeout(2500);
    if (way === "Back") await page.goBack();
    else await row(page, id).click();
    await expect(page.locator("[data-pane]")).toContainText("chunk-39", { timeout: 30_000 });
    const back = await page.evaluate(() => window.__written);
    const [start, first] = back[0];
    const soon = back.findLast(([at]) => at - start <= 400)[1];
    const told = `chunk ${read} was read; back on ${JSON.stringify(back.slice(0, 40))}`;
    expect(first, told).toBeGreaterThan(read + 6);
    // Two chunks come in 400 ms, and one or two more that were on their way.
    expect(soon - first, told).toBeLessThanOrEqual(4);
    expect(
      back.filter(([, chunk], i) => chunk < (back[i - 1]?.[1] ?? 0)),
      told,
    ).toEqual([]);
  });
}

test("a message sent into an open conversation still rises in", async ({ page }) => {
  const id = await conversation(page, await setUp(page), "Sent", 2, 150);
  await page.goto(`${BASE}/chat/${id}`);
  await expect(page.locator("[data-pane] [data-stream-block]").last()).toBeVisible();
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    window.__rose = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      if (this.dataset?.streamBlock) window.__rose.push(this.dataset.streamBlock);
      return animate.apply(this, args);
    };
  });
  const text = page.locator('[data-pane] [data-slot="composer"] textarea');
  await text.click();
  await text.fill("One more");
  await page.keyboard.press("Enter");
  await expect
    .poll(() =>
      page.evaluate(() => window.__rose.filter((key) => key.startsWith("anchor-")).length),
    )
    .toBe(1);
});

test("a notice about the model's window stands there when a conversation is opened", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const projectId = await setUp(page, 200_000);
  const agent = `${BASE}/api/projects/${projectId}/agents/default_agent/config`;
  const before = (await (await page.request.get(agent)).json()).config.compaction;
  const put = await page.request.put(agent, {
    data: { config: { compaction: { maxContextLength: 300_000 } } },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  try {
    const first = await conversation(page, projectId, "First", 1, 5);
    const next = await conversation(page, projectId, "Next", 4, 150);
    await page.goto(`${BASE}/chat/${first}`);
    await expect(row(page, next)).toBeVisible();
    // The first conversation of a visit reads the threshold; the ones after it know it.
    await page.waitForTimeout(1500);
    for (const visit of ["first", "second"]) {
      const { moved } = await open(page, next, visit === "second");
      expect.soft(moved, `${visit} visit`).toEqual([]);
      await expect(page.locator('[data-pane] [data-slot="alert"]')).toBeVisible();
      await open(page, first);
    }
  } finally {
    await page.request.put(agent, { data: { config: { compaction: before } } });
  }
});

test("the find bar says that nothing was found only when it has read everything", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const NONE = "没有结果";
  const projectId = await setUp(page);
  const short = await conversation(page, projectId, "Short", 1, 5);
  const id = await conversation(page, projectId, "Count", 36, 300);
  await page.goto(`${BASE}/chat/${short}`);
  await expect(row(page, id)).toBeVisible();
  await expect(page.locator("[data-pane] [data-stream-block]").last()).toBeVisible();
  await page.keyboard.press("ControlOrMeta+f");
  const field = page.getByRole("search").locator("input");
  /**
   * What the counter says over the conversation, from the step on until it has said nothing new for
   * two seconds: each frame that differs from the one before.
   */
  const said = async (over, step) => {
    await page.evaluate((over) => {
      window.__said = [];
      window.__saidAt = performance.now();
      const look = () => {
        const text = document.querySelector(
          "[data-slot=find-bar-count] [aria-hidden]",
        )?.textContent;
        const there = document.querySelector(`[data-workspace-page="chat:${over}"][data-pane]`);
        if (there && text !== undefined && text !== window.__said.at(-1)) {
          window.__said.push(text);
          window.__saidAt = performance.now();
        }
        window.__sayLook = requestAnimationFrame(look);
      };
      look();
    }, over);
    await step();
    await page.waitForFunction(
      () => window.__said.length > 0 && performance.now() - window.__saidAt > 2000,
    );
    return page.evaluate(() => {
      cancelAnimationFrame(window.__sayLook);
      return window.__said;
    });
  };
  // Far up in the long conversation: loaded with it, and not on the page until find reads it.
  const word = "Count 20. Some";
  const none = await said(short, () => field.fill(word));
  expect(none).toEqual(["", NONE]);
  for (const visit of ["first", "second"]) {
    const there = await said(id, () => row(page, id).click());
    expect.soft(there.at(-1), `${visit} visit: ${there.join(" | ")}`).toMatch(/^1\/[1-9]/);
    expect.soft(there, `${visit} visit`).not.toContain(NONE);
    const back = await said(short, () => row(page, short).click());
    expect.soft(back.at(-1), back.join(" | ")).toBe(NONE);
  }
  await row(page, id).click();
  await field.fill("");
  await expect(page.locator("[data-pane] [data-stream-spacer]").first()).toBeAttached();
  const far = await said(id, () => field.fill(word));
  expect(far.at(-1), far.join(" | ")).toMatch(/^1\/[1-9]/);
  expect(far).not.toContain(NONE);
});

test("the find bar comes and goes without moving what the reader is reading", async ({ page }) => {
  test.setTimeout(600_000);
  // Past the 20 rows from which only the ones around the screen are mounted.
  const id = await conversation(page, await setUp(page), "Find", 36, 300);
  await page.goto(`${BASE}/chat/${id}`);
  await expect(page.locator("[data-pane] [data-stream-block]").last()).toBeVisible();
  const left = page.locator("[data-pane] [data-stream-spacer]");
  await page.locator("[data-pane] [data-find-region=conversation]").hover();
  const scroll = async (by) => {
    await page.mouse.wheel(0, by);
    await page.waitForTimeout(1500);
  };
  await scroll(-1500);
  await expect(left.first(), "rows are left out").toBeAttached();
  /**
   * Presses the key and says which of the rows on screen before it moved in any frame after. One
   * that the bar's line in the header covers stands where it was, behind it.
   */
  const press = async (key) => {
    await watch(page, id);
    await page.waitForFunction(() => window.__frames.length > 0);
    await page.keyboard.press(key);
    const [before, ...after] = await frames(page);
    return after.flatMap(({ rows, head }, i) =>
      Object.entries(before.rows)
        .filter(([row, was]) => rows[row] !== undefined || was.bottom > head + 2)
        .filter(([row, was]) => !(Math.abs(rows[row]?.bottom - was.bottom) <= 2))
        .map(([row, was]) => `frame ${i + 1}: ${row} ${was.bottom}, then ${rows[row]?.bottom}`),
    );
  };
  expect.soft(await press("ControlOrMeta+f"), "the find bar opens").toEqual([]);
  await page.getByRole("search").locator("input").fill("words");
  await expect(left, "find reads every row").toHaveCount(0);
  await page.locator("[data-pane] [data-find-region=conversation]").hover();
  await scroll(-4000);
  expect.soft(await press("Escape"), "the find bar closes").toEqual([]);
  await expect(page.getByRole("search")).toBeHidden();
  await expect(left.first(), "rows are left out again").toBeAttached();

  // A slow scroll, by a pixel at a time, while the groups fold: it is the reader's.
  await page.keyboard.press("ControlOrMeta+f");
  await page.getByRole("search").locator("input").fill("words");
  await expect(left, "find reads every row").toHaveCount(0);
  await page.waitForTimeout(1500);
  await watch(page, id);
  await page.waitForFunction(() => window.__frames.length > 0);
  await page.keyboard.press("Escape");
  await page.locator("[data-pane] [data-find-region=conversation]").hover();
  for (let step = 0; step < 12; step += 1) {
    await page.mouse.wheel(0, 1);
    await page.waitForTimeout(20);
  }
  const seen = await frames(page);
  const [from, to] = [seen[0].rows, seen.at(-1).rows];
  const went = Object.keys(from)
    .filter((key) => key in to)
    .map((key) => from[key].bottom - to[key].bottom);
  expect(went.length, "rows on screen before and after").toBeGreaterThan(0);
  for (const by of went) expect(Math.abs(by - 12), `scrolled by 12, went ${by}`).toBeLessThan(3);

  // The same with nothing typed, as a slowly dragged scrollbar does it: a change of the window's
  // height long after it leaves the text where the reader took it.
  await page.keyboard.press("ControlOrMeta+f");
  await page.waitForTimeout(500);
  await page.evaluate(async () => {
    const scroller = document.querySelector("[data-pane] [data-find-region=conversation]");
    for (let step = 0; step < 80; step += 1) {
      scroller.scrollTop += 1;
      await new Promise((next) => requestAnimationFrame(next));
    }
  });
  await page.waitForTimeout(1500);
  await watch(page, id);
  await page.waitForFunction(() => window.__frames.length > 0);
  const { width, height } = page.viewportSize();
  await page.setViewportSize({ width, height: height - 30 });
  const [was, ...then] = await frames(page);
  const first = Object.keys(was.rows)[0];
  for (const { rows } of then)
    expect(Math.abs(rows[first].bottom - was.rows[first].bottom), first).toBeLessThanOrEqual(2);
});

test("find opens and folds groups around the line the reader is at", async ({ page }) => {
  test.setTimeout(600_000);
  const projectId = await setUp(page);
  const other = await conversation(page, projectId, "Aside", 1, 5);
  // Every turn holds a folded group of ten steps.
  const id = await conversation(page, projectId, "ten-step work history", 5, 150);
  await page.goto(`${BASE}/chat/${id}`);
  const pane = page.locator("[data-pane] [data-find-region=conversation]");
  await expect(pane.locator("[data-slot=activity-card]").last()).toBeVisible();
  await page.evaluate((shown) => {
    /** The lines that are there with the groups folded and open, by their place among them. */
    window.__lines = () => {
      const el = document.querySelector(`${shown} [data-find-region=conversation]`);
      const { top, bottom } = el?.getBoundingClientRect() ?? {};
      return [...(el?.querySelectorAll("[data-group-header], [data-stream-block] p") ?? [])]
        .filter((line) => line.closest('[data-slot="trace-collapsible-content"]') === null)
        .map((line) => line.getBoundingClientRect())
        .map((at) => ({ top: Math.round(at.top), on: at.top >= top && at.bottom <= bottom }));
    };
  }, `[data-workspace-page="chat:${id}"][data-pane]`);
  /** The first line on screen. */
  const reading = () =>
    page.evaluate(() => {
      const lines = window.__lines();
      const line = lines.findIndex(({ on }) => on);
      return { line, top: lines[line]?.top };
    });
  /** How far that line gets from its place in any frame while \`act\` changes the groups. */
  const drift = async ({ line, top }, act) => {
    await page.evaluate((at) => {
      window.__tops = [];
      window.__look = () => window.__tops.push(window.__lines()[at]?.top ?? null);
    }, line);
    await watch(page, id);
    await act();
    await page.waitForTimeout(1500);
    const tops = await page.evaluate(() => {
      window.__stopWatching = true;
      window.__look = undefined;
      return window.__tops;
    });
    return tops.filter((now) => now === null || Math.abs(now - top) > 1);
  };
  const scroll = async (by) => {
    await pane.hover();
    await page.mouse.wheel(0, by);
    await page.waitForTimeout(1500);
  };
  const opened = pane.locator('[data-step-view="find"]');
  const field = page.getByRole("search").locator("input");

  await scroll(-700);
  await page.keyboard.press("ControlOrMeta+f");
  let at = await reading();
  const opens = await drift(at, async () => {
    await field.fill("words");
    await expect(opened.first()).toBeAttached();
  });
  expect.soft(opens, `line ${at.line}, at ${at.top} as the groups open`).toEqual([]);

  await scroll(-300);
  at = await reading();
  for (const visit of ["first", "second"]) {
    await open(page, other);
    const back = await drift(at, async () => {
      await open(page, id);
    });
    // Until the conversation is there, none of its lines is.
    const from = back.lastIndexOf(null) + 1;
    expect
      .soft(back.slice(from), `line ${at.line}, at ${at.top} on the ${visit} return`)
      .toEqual([]);
  }

  const folds = await drift(at, async () => {
    await field.press("Escape");
    await expect(opened).toHaveCount(0);
  });
  expect.soft(folds, `line ${at.line}, at ${at.top} as the groups fold`).toEqual([]);

  // Left with the groups open, and found folded: the bar was closed in the other conversation.
  await page.keyboard.press("ControlOrMeta+f");
  await field.fill("words");
  await expect(opened.first()).toBeAttached();
  await page.waitForTimeout(1500);
  at = await reading();
  await open(page, other);
  await field.press("Escape");
  await open(page, id);
  await page.waitForTimeout(500);
  const { top } = (await page.evaluate(() => window.__lines()))[at.line];
  expect(Math.abs(top - at.top), `line ${at.line}, left at ${at.top}`).toBeLessThanOrEqual(1);
});

test("closing find near the end leaves the reader at the group they were in", async ({ page }) => {
  test.setTimeout(600_000);
  const projectId = await setUp(page);
  const id = await conversation(page, projectId, "ten-step work history", 2, 40);
  await page.goto(`${BASE}/chat/${id}`);
  const pane = page.locator("[data-pane] [data-find-region=conversation]");
  await expect(pane.locator("[data-slot=activity-card]").last()).toBeVisible();
  await pane.hover();
  await page.mouse.wheel(0, -300);
  await page.keyboard.press("ControlOrMeta+f");
  const field = page.getByRole("search").locator("input");
  await field.fill("words");
  const opened = pane.locator('[data-step-view="find"]');
  await expect(opened.first()).toBeAttached();
  await page.waitForTimeout(1500);
  /** The last group's head and end from the top of the view, and what is left to scroll down. */
  const places = () =>
    pane.evaluate((el) => {
      const head = [...el.querySelectorAll("[data-group-header]")].at(-1);
      const group = head.closest('[data-slot="trace-collapsible"]');
      const { top } = el.getBoundingClientRect();
      return {
        head: head.getBoundingClientRect().top - top,
        end: group.getBoundingClientRect().bottom - top,
        height: el.clientHeight,
        below: el.scrollHeight - el.clientHeight - el.scrollTop,
      };
    });
  // A long group, and after it a little more than one screen: its head can stand at the top, and
  // less is left below than the group gets shorter by from one frame to the next.
  await pane.evaluate((el) => {
    const room = (height) => {
      const more = document.createElement("div");
      more.style.cssText = `height: ${height}px; flex: none`;
      return more;
    };
    const group = [...el.querySelectorAll("[data-group-header]")]
      .at(-1)
      .closest('[data-slot="trace-collapsible"]');
    group.querySelector('[data-slot="trace-collapsible-content-inner"]').prepend(room(6000));
    group.after(room(el.clientHeight + 200));
  });
  await page.waitForTimeout(500);
  const { end } = await places();
  await pane.evaluate((el, by) => (el.scrollTop += by), end - 320);
  await pane.hover();
  await page.mouse.wheel(0, -20);
  await page.waitForTimeout(1500);
  const before = await places();
  expect(before.head, "the group's head sticks to the top").toBeLessThan(1);
  expect(before.end, "its end is on screen").toBeGreaterThan(300);
  expect(before.end).toBeLessThan(before.height);
  expect(before.below).toBeGreaterThan(before.end);

  await field.press("Escape");
  await expect(opened).toHaveCount(0);
  await page.waitForTimeout(1500);
  const { head } = await places();
  expect(head, "the group's head stands for the line").toBeGreaterThan(-5);
  // Where it was on screen: the view starts higher without the find bar.
  expect(head).toBeLessThan(60);

  const findAgain = async () => {
    await page.keyboard.press("ControlOrMeta+f");
    await field.fill("words");
    await expect(opened.first()).toBeAttached();
    await page.waitForTimeout(1500);
    await pane.evaluate((el, by) => (el.scrollTop += by), (await places()).end - 320);
    await page.waitForTimeout(500);
    expect((await places()).head).toBeLessThan(1);
  };
  // The reader goes up while the group still folds: from its head, not from what comes after it.
  for (const by of ["the wheel", "the scrollbar"]) {
    await findAgain();
    await pane.evaluate(async (el, by) => {
      const group = [...el.querySelectorAll('[data-slot="trace-collapsible"]')].at(-1);
      const full = group.offsetHeight;
      const drawn = () => new Promise((done) => requestAnimationFrame(done));
      document
        .querySelector('[role="search"] input')
        .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      while (group.offsetHeight === full) await drawn();
      el.dispatchEvent(
        by === "the wheel"
          ? new WheelEvent("wheel", { deltaY: -40, bubbles: true })
          : new PointerEvent("pointerdown", { bubbles: true }),
      );
      el.scrollTop -= 40;
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    }, by);
    await page.waitForTimeout(1500);
    const { head, end } = await places();
    expect(head, `up with ${by}`).toBeGreaterThan(0);
    expect(end - head, "the group is folded").toBeLessThan(100);
  }
  // On a slow machine the group folds in a few big steps, and the browser pulls the view up between
  // them: no reader has done that.
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < 2; i += 1) {
    await findAgain();
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 7 });
    await field.press("Escape");
    await expect(opened).toHaveCount(0);
    await page.waitForTimeout(3000);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await page.waitForTimeout(500);
    const { head } = await places();
    expect(head, "on a slow machine").toBeGreaterThan(-5);
    expect(head).toBeLessThan(60);
  }
  // The window gets narrower while the group folds, past the width where the transcript's sides
  // change: one line is held for both, and the reader's hand lets go of it for both.
  const size = page.viewportSize();
  for (const isScrolled of [false, true]) {
    await page.setViewportSize({ width: 780, height: size.height });
    await findAgain();
    await field.press("Escape");
    await page.setViewportSize({ width: 760, height: size.height });
    if (isScrolled) {
      await pane.hover();
      await page.mouse.wheel(0, -40);
    }
    await expect(opened).toHaveCount(0);
    await page.waitForTimeout(400);
    const soon = await places();
    await page.waitForTimeout(1500);
    const { head, end } = await places();
    const when = `narrower as it folds${isScrolled ? ", scrolled" : ""}`;
    expect(end - head, `${when}: the group is folded`).toBeLessThan(100);
    expect(head, when).toBeGreaterThan(isScrolled ? 20 : -5);
    expect(head, when).toBeLessThan(isScrolled ? 140 : 60);
    if (isScrolled) expect(Math.abs(head - soon.head), "nothing pulls it back").toBeLessThan(2);
  }
  await page.setViewportSize(size);
});

test("the files a reply names are listed from the first frame", async ({ page }) => {
  test.setTimeout(600_000);
  const projectId = await setUp(page);
  const other = await conversation(page, projectId, "Aside", 1, 5);
  // The mock answers these words with a reply that names two files; only the one put here exists.
  const report = await conversation(page, projectId, "files card test", 6, 150);
  const put = await page.request.put(
    `${BASE}/api/sessions/${report}/files/content?path=demo.html`,
    { data: { dataBase64: Buffer.from("<p>Report</p>").toString("base64") } },
  );
  expect(put.ok(), await put.text()).toBeTruthy();
  // Later than the messages would wait: a card that hangs on this question is seen to arrive.
  const socket = await watchSocket(page);
  // Asked about no file, it says whether the conversation's folder is there: another question.
  const asks = ({ path, body }) => path.endsWith("/files/stat") && body.paths.length > 0;
  socket.slowDown((call) => (asks(call) ? 1500 : 0));

  await page.goto(`${BASE}/chat/${other}`);
  await expect(row(page, report)).toBeVisible();
  // The reply names its files in the font of code. That comes before anything on the page wants
  // it: fetched with the reply, it moves the lines by the difference to the system's font.
  const fonts = () =>
    page.evaluate(() =>
      [...document.fonts]
        .filter((font) => font.status === "loaded")
        .map((font) => font.family)
        .join(),
    );
  await expect.poll(fonts).toContain("Mono");
  const card = page.locator("[data-pane] [data-slot=changes]").last();
  for (const visit of ["first", "second"]) {
    const { moved } = await open(page, report, visit === "second");
    await expect(card).toContainText("demo.html");
    expect.soft(moved, `${visit} visit`).toEqual([]);
    if (visit === "first")
      expect(socket.calls.filter(asks), "asked on the first visit").toEqual([]);
    await open(page, other);
  }

  await open(page, report);
  await page.locator("[data-pane] [data-find-region=conversation]").hover();
  await page.mouse.wheel(0, -700);
  await page.waitForTimeout(500);
  await watch(page, report);
  const left = (await frames(page)).at(-1).rows;
  for (const visit of ["first", "second"]) {
    await open(page, other);
    const back = await open(page, report);
    expect.soft(back.moved, `${visit} return to the middle`).toEqual([]);
    for (const [key, { bottom }] of Object.entries(left)) {
      const now = `${back.last.rows[key]?.bottom} among ${Object.keys(back.last.rows)}`;
      expect(
        Math.abs(back.last.rows[key]?.bottom - bottom),
        `${visit} return: ${key} was at ${bottom}, now ${now}`,
      ).toBeLessThanOrEqual(1);
    }
  }
});

for (const [when, ms] of [
  ["soon", 100],
  ["late", 1000],
]) {
  test(`a picture and a diagram that come ${when} are read at full size`, async ({ page }) => {
    test.setTimeout(600_000);
    // The page's own height each time something is put at the end of the body.
    await page.addInitScript(() => {
      window.taller = [];
      const look = () => {
        const { scrollHeight, clientHeight } = document.documentElement;
        const last = document.body.lastElementChild;
        if (scrollHeight > clientHeight) window.taller.push(`${scrollHeight} with ${last?.id}`);
      };
      document.addEventListener("DOMContentLoaded", () =>
        new MutationObserver(look).observe(document.body, { childList: true }),
      );
    });
    // What draws the diagrams is loaded with the first one of the page.
    await page.route(/mermaid[^/]*\.js/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      await route.continue();
    });
    await page.route("**/sketches/*.svg", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      await route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="teal"/></svg>',
      });
    });
    const projectId = await setUp(page);
    const other = await conversation(page, projectId, "Aside", 1, 5);
    // The mock answers these words with a reply that shows the picture and the diagram.
    const sketched = await conversation(page, projectId, `${when} picture test`, 3, 40);
    // Soon is a diagram nobody has seen, once an earlier one has brought what draws it.
    const earlier =
      when === "soon" ? await conversation(page, projectId, "late picture test", 1, 5) : null;
    await page.goto(`${BASE}/chat/${other}`);
    await expect(row(page, sketched)).toBeVisible();
    if (earlier !== null) {
      await open(page, earlier);
      await expect(page.locator("[data-pane] svg[id^=pk-mermaid]")).toBeVisible();
      await open(page, other);
    }
    const reply = page.locator("[data-pane] [data-stream-block]").last();
    for (const visit of ["first", "second"]) {
      const { moved, seen } = await open(page, sketched, visit === "second");
      if (when === "soon" || visit === "second") expect(moved, `${visit} visit`).toEqual([]);
      // A first visit may still be reading its messages in the first frames, with no row to measure.
      const under = seen
        .filter(({ reading }) => !reading)
        .map(({ rows }) => Object.values(rows).at(-1).texts.at(-1));
      expect(under.length, "frames with the text there").toBeGreaterThan(0);
      expect(Math.max(...under) - Math.min(...under), "the text under them").toBeLessThanOrEqual(1);

      const sketch = await reply.locator('img[alt="A sketch"]').boundingBox();
      expect([sketch.width, sketch.height], `${visit} visit`).toEqual([480, 360]);
      const cut = await reply
        .locator("[data-slot=mermaid-scroller]")
        .evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(cut, `${visit} visit: the diagram is whole`).toBeLessThanOrEqual(0);
      await open(page, other);
    }
    expect(await page.evaluate(() => window.taller), "the page grew").toEqual([]);
  });
}
