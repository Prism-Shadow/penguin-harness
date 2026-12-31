/**
 * A change of page, read on every painted frame (library/workspace's page-switch.ts, DESIGN.md
 * §Motion): never an empty sheet, never two pages through each other.
 *
 * - The conversation on screen stays at full strength until the other takes its place in one frame,
 *   its text already where it stays.
 * - Somebody who types on from the press without a pause has every letter in the new conversation's
 *   message box, in order, also one typed in the frame in which the page changes.
 * - A message sent there before its history is in goes to that conversation, once.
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
    await row(page, to).click();
    await page.keyboard.type(words, { delay: 2 });
    const box = page.locator(`[data-workspace-page="chat:${to}"][data-pane] textarea`).first();
    await expect(box, `typed on the way from ${from}`).toHaveValue(words);
    await box.fill("");
  }
});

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
