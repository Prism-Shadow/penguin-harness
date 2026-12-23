/**
 * A change of page, read on every painted frame (library/workspace's page-switch.ts, DESIGN.md
 * §Motion): never an empty sheet, never two pages through each other.
 *
 * - Given two conversations, the one on screen (and the app docked beside it) stays at full strength
 *   until the other takes its place in one frame, its text at full strength too and already where it
 *   stays.
 * - Given one whose messages take long to load, the one on screen does not wait for them: the other
 *   is there with its message box and the caret in it, which takes what is typed, and the messages
 *   come in above it once, at full strength, moving nothing.
 * - Given somebody who types on from the press without a pause, every letter is in the new
 *   conversation's message box, in order, also one typed in the frame in which the page changes.
 * - Given a conversation opened for the first time, on a phone as on a wide window, its message box
 *   is where it stays from its first frame: while its messages are read, once they are there, and
 *   when they cannot be read. What is sent under messages that could not be read asks for them again.
 * - Given a message sent there before its history is in, it goes to that conversation, once.
 * - Given a first message sent from New chat, its message box stays where it is, to the pixel, until
 *   the conversation's own takes over: it moves at most once.
 * - Given pages of different kinds, one page is on screen in every frame, visible from the first.
 *
 * The probe reads from a ResizeObserver made in the frame's own animation callback: its first
 * report comes after that frame's layout and right before its paint. An animation callback alone
 * reads the page before what the frame still changes.
 */
import { expect, test } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;

test.use({ viewport: { width: 1280, height: 800 } });
// Every case watches several whole changes of page, on a machine that may be busy.
test.describe.configure({ timeout: 240_000 });

/** Two conversations of one turn each; the model's window is wide, so no notice stands above the box. */
async function seed(page, user) {
  await provisionAndLogin(page.request, user, "password123");
  await page.request.put("/api/me/prefs", { data: { initialPasswordBannerDismissed: true } });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const model = {
    provider: "custom",
    modelId: "claude-4-8",
    apiKey: "sk-mock",
    baseUrl: MOCK,
    contextWindow: 1000000,
  };
  await expect(
    await page.request.put(`${project}/models`, { data: { defaultModel: model, models: [model] } }),
  ).toBeOK();
  const ids = [];
  for (const text of ["the first conversation", "the second conversation"]) {
    const created = await page.request.post(`${project}/agents/default_agent/sessions`, {
      data: { approvalMode: "allow-all" },
    });
    await expect(created).toBeOK();
    const id = (await created.json()).session.sessionId;
    await expect(
      await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
        data: { input: [{ type: "text", text }] },
      }),
    ).toBeOK();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`${BASE}/api/sessions/${id}`)).json()).session.status,
        { timeout: 60_000 },
      )
      .toBe("idle");
    ids.push(id);
  }
  return ids;
}

const row = (page, id) => page.locator(`[data-session-id="${id}"]`).first();
const nav = (page, href) => page.locator(`[data-slot=sidebar] a[href="${href}"]`).first();
const lastRow = (page, id) =>
  page.locator(`[data-workspace-page="chat:${id}"][data-pane] [data-stream-block]`).last();

/** Starts the recording: per painted frame, the pages a person sees, the end of their text and their
 * message box. */
async function record(page) {
  await page.evaluate(() => {
    const area = document.querySelector("[data-page-viewport]");
    const strength = (el) => {
      let all = 1;
      for (let at = el; at && at !== area.parentElement; at = at.parentElement)
        all *= Number(getComputedStyle(at).opacity);
      return all;
    };
    const read = () =>
      [...area.querySelectorAll("[data-workspace-page], [data-page-route]")]
        .filter((el) => el.checkVisibility({ visibilityProperty: true }) && strength(el) > 0.01)
        .map((el) => {
          const [text, box] = ["[data-stream-block]", "[data-slot=composer]"].map((part) =>
            [...el.querySelectorAll(part)].filter((found) => found.checkVisibility()).at(-1),
          );
          return {
            page: el.dataset.workspacePage ?? "a route",
            strength: strength(el),
            text: text ? strength(text) : null,
            top: text ? Math.round(text.getBoundingClientRect().top) : null,
            box: box ? Math.round(box.getBoundingClientRect().top) : null,
            caret: box?.querySelector("textarea") === document.activeElement,
          };
        });
    // The message boxes drawn at all, the picture that stands for one through a first send included.
    const boxes = () =>
      [...area.querySelectorAll("[data-slot=composer]")]
        .filter((el) => el.checkVisibility({ visibilityProperty: true }) && strength(el) > 0.01)
        .map((el) => {
          const { top, left, width, height } = el.getBoundingClientRect();
          const place = [top, left, width, height].map((at) => Math.round(at * 10) / 10).join(" ");
          return { place, strength: strength(el), picture: !el.closest("[data-workspace-page]") };
        });
    const run = { on: true, frames: [], pressed: 0 };
    window.pageFrames = run;
    for (const type of ["pointerdown", "keydown"])
      window.addEventListener(type, (event) => (run.pressed ||= event.timeStamp), true);
    requestAnimationFrame(function frame(at) {
      if (!run.on) return;
      const painted = new ResizeObserver(() => {
        painted.disconnect();
        run.frames.push({ at, pages: read(), boxes: boxes() });
      });
      painted.observe(area);
      requestAnimationFrame(frame);
    });
  });
  /** Ends it: the frames since the press, `after` ms from it. */
  return () =>
    page.evaluate(() => {
      const run = window.pageFrames;
      run.on = false;
      return run.frames
        .filter((frame) => frame.at >= run.pressed)
        .map((frame) => ({ ...frame, after: Math.round(frame.at - run.pressed) }));
    });
}

/** What was on screen, in order: each set of pages once, with the first frame that showed it. */
function scenes(frames) {
  const seen = [];
  for (const frame of frames) {
    const pages = frame.pages.map(({ page }) => page).join(" + ") || "nothing";
    if (seen.at(-1)?.pages !== pages) seen.push({ pages, after: frame.after });
  }
  return seen;
}

/** Presses `target`, waits for `arrived` and for everything to rest, and returns the frames. */
async function framesOf(page, target, arrived) {
  // Away from the row, so its hover card is not part of what is measured.
  await page.mouse.move(700, 10);
  await page.waitForTimeout(600);
  const stop = await record(page);
  await target.click();
  await expect(arrived).toBeVisible();
  await page.waitForTimeout(1200);
  return stop();
}

/** One conversation took the other's place in one frame, whole and where it stays. */
function expectSwap(frames, from, to) {
  expect(scenes(frames).map(({ pages }) => pages)).toEqual([from, to]);
  const of = (id) => frames.flatMap(({ pages }) => pages).filter(({ page }) => page === id);
  for (const { after, pages } of frames)
    for (const { page, strength } of pages) expect(strength, `${page} after ${after} ms`).toBe(1);
  // Its text may still load; once there it is whole, and it stays.
  const texts = of(to).map(({ text }) => text);
  expect(new Set(texts.slice(texts.findIndex((text) => text !== null)))).toEqual(new Set([1]));
  expect(new Set(of(from).map(({ text }) => text))).toEqual(new Set([1]));
  for (const id of [from, to]) {
    const places = [new Set(of(id).map(({ box }) => box)), new Set(of(id).map(({ top }) => top))];
    places[1].delete(null);
    expect(
      places.map(({ size }) => size),
      `places of ${id}`,
    ).toEqual([1, 1]);
    expect(places[0], `the message box of ${id}`).not.toContain(null);
  }
}

test("one conversation takes another's place in one frame, whole and where it stays", async ({
  page,
}) => {
  const [a, b] = await seed(page, "switchpair");
  await page.goto(`/chat/${a}`);
  await expect(lastRow(page, a)).toBeVisible();
  expectSwap(await framesOf(page, row(page, b), lastRow(page, b)), `chat:${a}`, `chat:${b}`);
  expectSwap(await framesOf(page, row(page, a), lastRow(page, a)), `chat:${b}`, `chat:${a}`);
  expectSwap(await framesOf(page, row(page, b), lastRow(page, b)), `chat:${a}`, `chat:${b}`);
});

test("an app docked beside the conversation left stays and goes with it", async ({ page }) => {
  const [a, b] = await seed(page, "switchdocked");
  await page.goto(`/chat/${b}`);
  await expect(lastRow(page, b)).toBeVisible();
  await row(page, a).click();
  await expect(lastRow(page, a)).toBeVisible();
  const chat = page.locator(`[data-workspace-page="chat:${a}"]`);
  await chat.getByRole("button", { name: "快捷方式", exact: true }).click();
  await page.getByTestId("dock-launcher-open-app-center").click();
  await expect(page.locator('[data-workspace-page="catalog"][data-pane="right"]')).toBeVisible();
  await page.waitForTimeout(800);
  const frames = await framesOf(page, row(page, b), lastRow(page, b));
  const [before, after, ...more] = scenes(frames).map(({ pages }) => pages.split(" + ").sort());
  expect([before, after, more]).toEqual([["catalog", `chat:${a}`].sort(), [`chat:${b}`], []]);
  for (const { pages } of frames) for (const { strength } of pages) expect(strength).toBe(1);
});

test("a conversation slow to load is there at once with its message box, and its messages come in above", async ({
  page,
}) => {
  const [a, b] = await seed(page, "switchslow");
  const socket = await watchSocket(page);
  socket.slowDown((call) => (call.path.includes(b) ? 2500 : 0));
  await page.goto(`/chat/${a}`);
  await expect(lastRow(page, a)).toBeVisible();
  await page.mouse.move(700, 10);
  await page.waitForTimeout(600);
  const stop = await record(page);
  await row(page, b).click();
  const box = page.locator(`[data-workspace-page="chat:${b}"][data-pane] textarea`).first();
  await expect(box).toBeFocused();
  await page.keyboard.type("typed while it loads");
  await expect(lastRow(page, b)).toBeVisible();
  await page.waitForTimeout(1200);
  const frames = await stop();
  expectSwap(frames, `chat:${a}`, `chat:${b}`);
  const shown = scenes(frames)[1].after;
  expect(shown, "the other conversation is there").toBeLessThan(1000);
  const at = frames.findIndex(({ after }) => after === shown);
  expect(frames[at].pages[0], "its first frame").toMatchObject({ text: null });
  // The focus is set after the page is painted, so that its work is not in the page's own frame.
  const carets = frames.slice(at, at + 2).map(({ pages }) => pages[0].caret);
  expect(carets, "the caret, by the frame after").toContain(true);
  await expect(box).toHaveValue("typed while it loads");
});

test("what is typed without a pause while the page changes is in the new message box, every letter", async ({
  page,
}) => {
  const [a, b] = await seed(page, "switchtyped");
  await page.goto(`/chat/${a}`);
  await expect(lastRow(page, a)).toBeVisible();
  const words = "every letter arrives where it was meant to go, in its order; ".repeat(3);
  // The first visit, back, and there again.
  for (const [from, to] of [
    [a, b],
    [b, a],
    [a, b],
  ]) {
    await page.waitForTimeout(600);
    await page.evaluate((id) => {
      const run = { keys: [], shown: 0, caret: 0 };
      window.typed = run;
      window.addEventListener("keydown", (event) => run.keys.push(event.timeStamp), true);
      requestAnimationFrame(function frame(at) {
        const box = document.querySelector(`[data-workspace-page="${id}"][data-pane] textarea`);
        if (box) run.shown ||= at;
        if (box && box === document.activeElement) run.caret ||= at;
        else requestAnimationFrame(frame);
      });
    }, `chat:${to}`);
    await row(page, to).click();
    await page.keyboard.type(words, { delay: 2 });
    const box = page.locator(`[data-workspace-page="chat:${to}"][data-pane] textarea`).first();
    await expect(box, `typed on the way from ${from}`).toHaveValue(words);
    const { keys, shown, caret } = await page.evaluate(() => window.typed);
    expect(keys[0], "typing begins before the page is there").toBeLessThan(shown);
    expect(keys.at(-1), "and goes on after it has the keyboard").toBeGreaterThan(caret);
    await box.fill("");
  }
});

for (const [width, height] of [
  [390, 844],
  [820, 700],
  [1440, 900],
]) {
  test(`the message box has its place before the messages, ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const [a, b] = await seed(page, `switchbox${width}`);
    const socket = await watchSocket(page);
    let asked = [];
    const isRead = ({ path }) => path.startsWith(`/api/sessions/${b}/history`);
    socket.onCall((call) => isRead(call) && asked.push(call));
    socket.slowDown((call) => (isRead(call) ? 1500 : 0));
    /** Opens the second conversation, new to this window, and says where its box is on every frame. */
    const visit = async (arrived) => {
      const listed = socket.nextAnswer(({ path }) => path.endsWith("/sessions/batch"));
      await page.goto(`/chat/${a}`);
      await expect(lastRow(page, a)).toBeVisible();
      // A conversation the window has not heard of yet has no box to show.
      await listed;
      await page.waitForTimeout(500);
      asked = [];
      const stop = await record(page);
      // By the address: a narrow window has no list beside the page.
      await page.evaluate((path) => {
        history.pushState(null, "", path);
        dispatchEvent(new PopStateEvent("popstate"));
      }, `/chat/${b}`);
      await expect(arrived).toBeVisible();
      await page.waitForTimeout(800);
      const seen = (await stop()).flatMap(({ pages }) => pages.filter((p) => p.page.endsWith(b)));
      expect(
        seen.some(({ text }) => text === null),
        "frames without messages",
      ).toBe(true);
      return [...new Set(seen.map(({ box }) => box))];
    };

    const [place, ...more] = await visit(lastRow(page, b));
    expect(more, `the message box began at ${place}`).toEqual([]);

    socket.answer("GET", asked[0].path, { status: 404, body: { error: { code: "not_found" } } });
    const pane = page.locator(`[data-workspace-page="chat:${b}"][data-pane]`);
    const failed = await visit(pane.getByRole("button", { name: "重试", exact: true }));
    expect(failed, "the message box over messages that cannot be read").toEqual([place]);
    asked = [];
    await pane.locator("textarea").first().fill("sent all the same");
    await page.keyboard.press("Enter");
    await expect.poll(() => asked.length, "read again after the send").toBe(1);
  });
}

test("a message sent before the history is in goes to the conversation on screen", async ({
  page,
}) => {
  const [a, b] = await seed(page, "switchsend");
  const socket = await watchSocket(page);
  const order = [];
  const sent = socket.nextCall(({ method, path }) => method === "POST" && path.endsWith("/tasks"));
  void sent.then(({ path }) => order.push(path));
  socket.onAnswer((_, { path }) => {
    if (path.startsWith(`/api/sessions/${b}/history`) && !order.includes("history"))
      order.push("history");
  });
  // The history is held until the message has gone out, however long the typing takes.
  socket.slowDown(({ path }) =>
    path.startsWith(`/api/sessions/${b}/history`) ? sent.then(() => 500) : 0,
  );
  await page.goto(`/chat/${a}`);
  await expect(lastRow(page, a)).toBeVisible();
  await row(page, b).click();
  const pane = page.locator(`[data-workspace-page="chat:${b}"][data-pane]`);
  await expect(pane.locator("textarea").first()).toBeFocused();
  await page.keyboard.type("sent into the gap");
  await page.keyboard.press("Enter");
  await expect(pane.locator("[data-stream-block]", { hasText: "sent into the gap" })).toHaveCount(
    1,
  );
  expect(order).toEqual([`/api/sessions/${b}/tasks`, "history"]);
  await expect(pane.locator("textarea").first()).toHaveValue("");
});

test("another kind of page is visible from its first frame, and alone", async ({ page }) => {
  const [a, b] = await seed(page, "switchkinds");
  await page.goto(`/chat/${a}`);
  await expect(lastRow(page, a)).toBeVisible();
  const away = (id) => page.locator(`[data-page-viewport] :is(${id})`).first();
  for (const [target, arrived] of [
    [nav(page, "/agents"), away("[data-page-route]")],
    [nav(page, "/apps"), away('[data-workspace-page="catalog"][data-pane]')],
    [row(page, a), lastRow(page, a)],
    [nav(page, "/agents"), away("[data-page-route]")],
    // Not the conversation the workspace still holds from before.
    [row(page, b), lastRow(page, b)],
  ]) {
    const frames = await framesOf(page, target, arrived);
    expect(scenes(frames)).toHaveLength(2);
    for (const { after, pages } of frames) {
      expect(pages, `after ${after} ms`).toHaveLength(1);
      expect(pages[0].strength, `after ${after} ms`).toBeGreaterThanOrEqual(0.59);
    }
    expect(frames.at(-1).pages[0].strength).toBe(1);
  }
});

for (const [width, height] of [
  [390, 844],
  [1280, 800],
])
  test(`New chat's message box stays in its place until the conversation's own takes over, ${width} px wide`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await seed(page, `switchfirst${width}`);
    await page.goto("/chat/new");
    const text = page.locator("[data-pane] [data-slot=composer] textarea").first();
    await text.fill("the first message");
    await expect(text).toBeFocused();
    await page.waitForTimeout(800);
    const stop = await record(page);
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/chat\/session-/);
    await expect(page.locator("[data-pane] [data-stream-block]").last()).toBeVisible();
    await page.waitForTimeout(1500);
    const frames = await stop();
    for (const { after, boxes } of frames)
      expect(
        boxes.map(({ strength }) => strength),
        `after ${after} ms`,
      ).toEqual([1]);
    const drawn = frames.map(({ boxes }) => boxes[0]);
    expect(drawn.some(({ picture }) => picture)).toBe(true);
    expect(new Set(drawn.filter(({ picture }) => picture).map(({ place }) => place))).toEqual(
      new Set([drawn[0].place]),
    );
    const places = drawn.map(({ place }) => place).filter((place, i, all) => place !== all[i - 1]);
    expect(places.length, places.join(" | ")).toBeLessThanOrEqual(2);
  });
