/**
 * The conversation's composer rests as one low bar while the reader reads history, and opens
 * again when they come back (resting-stack.tsx, transcript-away.ts, the kit's PromptInputStack).
 *
 * - Given a conversation just sent from (the composer holds the keyboard), when the reader wheels
 *   up into history, the composer folds to the bar and keeps the keyboard; Escape, Shift and ⌘F
 *   leave it folded, the first character typed opens it, and deleting that text again leaves it
 *   open.
 * - Given the folded bar, when the reader presses "jump to latest", the composer opens with
 *   motion (its card and its line animate).
 * - Given a fold in flight, when the reader turns back to the end, the card turns around from
 *   the frame it is drawn at: no frame jumps.
 * - Folding and opening lay out nothing on the page: the transcript keeps its size, its length
 *   and its place; its last line ends above the open composer.
 * - Given a folded composer, when the reader opens another conversation that ends on screen, that
 *   conversation's composer is drawn open, with no motion.
 * - At 1280 and 1920, on home and in a conversation, open and folded, the composer's label shows
 *   the model's name whole (the effort beside it never squeezes it away).
 * - Given the folded bar, when the reader picks a model from the menu its label opens, the bar
 *   stays folded: a press inside that menu is not a press on the composer.
 * - The box's controls stand evenly in it: in the bar the row has the same room above, below and
 *   at its ends, with the text on the row's centre line; in the open card the toolbar keeps that
 *   inset, so nothing in it moves between the two.
 * - Under reduced motion the fold and the opening change at once.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";

/** Parts of the page in front (a hidden page keeps its own, without `data-pane`). */
const PANE = "[data-pane]";
const TEXT = `${PANE} [data-slot="composer"] textarea`;
const FORM = `${PANE} [data-slot="prompt-input"]`;
const GROUP = `${PANE} [data-slot="prompt-input-group"]`;
const TRANSCRIPT = `${PANE} [data-find-region]`;

async function setUp(page, userId) {
  await provisionAndLogin(page.request, userId, P);
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        { provider: "custom", modelId: "claude-4-8", apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  return projectId;
}

/** A finished one-message Session under a title of its own, so its sidebar row is unambiguous. */
async function shortSession(page, projectId, title) {
  const created = await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
    data: { provider: "custom", modelId: "claude-4-8" },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const sessionId = (await created.json()).session.sessionId;
  const task = await page.request.post(`${BASE}/api/sessions/${sessionId}/tasks`, {
    data: { input: [{ type: "text", text: "hello" }] },
  });
  expect(task.ok(), await task.text()).toBeTruthy();
  await page.request.patch(`${BASE}/api/sessions/${sessionId}`, { data: { title } });
  return sessionId;
}

/**
 * Sends what the home composer holds with Enter and waits for the new Session's route. Send can
 * be enabled before the draft knows its Agent, and an Enter then sends nothing (draft-view.tsx's
 * onSend returns without a word), so Enter is pressed again until the route changes. A second
 * Enter while the first send is in flight is ignored by the draft, so nothing is sent twice.
 */
async function sendFromHome(page) {
  await expect(page.locator(`${PANE} .pk-prompt-input-submit`)).toBeEnabled();
  await expect(async () => {
    if (!/\/chat\/session-/.test(page.url())) await page.keyboard.press("Enter");
    await page.waitForURL(/\/chat\/session-/, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
}

/** Sends from the home composer a message whose reply is long, and waits for the run to end. */
async function longConversation(page) {
  await page.goto("/chat/new");
  await expect(page.locator(TEXT)).toBeFocused();
  await page.keyboard.type("scroll bounce test");
  await sendFromHome(page);
  // The reply streams for some seconds; wait for its last paragraphs and the end of the run.
  await expect(page.locator(PANE).getByText(/^Paragraph 40\./)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(`${PANE} .pk-prompt-input-submit[data-status="streaming"]`)).toHaveCount(0, {
    timeout: 30_000,
  });
  return page.url().split("/chat/")[1];
}

const folded = (page) => page.locator(FORM).evaluate((el) => el.hasAttribute("data-collapsed"));

async function wheelUp(page, times = 10) {
  const box = await page.locator(TRANSCRIPT).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < times; i++) {
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(40);
  }
}

/**
 * Counts the Web Animations the fold itself starts from now on: the card's surface, the text and
 * the line over the card gliding (a content swap inside, such as the model picker fading in as
 * the models load, is not the fold).
 */
async function countMotion(page) {
  await page.evaluate(() => {
    window.__composerMotion = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      if (this.matches('.pk-prompt-input-surface, [data-slot="prompt-input-textarea"], [data-slot="prompt-input-pills-frame"]')) {
        window.__composerMotion++;
        (window.__composerMotionWhat ??= []).push(`${this.closest("[data-pane]") ? "front" : "hidden"} ${this.dataset.slot ?? this.className}:${JSON.stringify(args[0]).slice(0, 60)}`);
      }
      return animate.apply(this, args);
    };
  });
}
const motionSeen = (page) => page.evaluate(() => window.__composerMotion);

test.use({ viewport: { width: 1440, height: 900 } });

test("scrolling up folds the focused, empty composer; a key opens it and keeps it open", async ({ page }) => {
  await setUp(page, "composerrest");
  await longConversation(page);
  await expect(page.locator(TEXT)).toBeFocused();
  expect(await folded(page)).toBe(false);

  await wheelUp(page);
  await expect.poll(() => folded(page)).toBe(true);
  // The bar keeps the keyboard: nothing has to be clicked to type.
  await expect(page.locator(TEXT)).toBeFocused();
  await expect(page.locator(`${PANE} [data-slot="prompt-input-pills"]`)).toBeHidden();

  // Keys that type nothing leave it folded: Escape, a modifier, ⌘F (and the find bar closing,
  // which hands the focus back).
  for (const key of ["Escape", "Shift", "Meta+f"]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(300);
    expect(await folded(page), key).toBe(true);
  }
  await page.keyboard.press("Escape");
  await page.locator(TEXT).focus();
  await page.waitForTimeout(300);
  expect(await folded(page)).toBe(true);

  await page.keyboard.type("x");
  await expect.poll(() => folded(page)).toBe(false);
  await page.keyboard.press("Backspace");
  await page.waitForTimeout(500);
  expect(await folded(page)).toBe(false);

  // Text keeps it open while the reader scrolls on.
  await page.keyboard.type("draft");
  await wheelUp(page, 4);
  await page.waitForTimeout(500);
  expect(await folded(page)).toBe(false);
});

test("jump to latest opens the folded composer with motion", async ({ page }) => {
  await setUp(page, "composerjump");
  await longConversation(page);
  await wheelUp(page);
  await expect.poll(() => folded(page)).toBe(true);

  await countMotion(page);
  await page.locator(PANE).getByRole("button", { name: "回到最新消息" }).click();
  await expect.poll(() => folded(page)).toBe(false);
  expect(await motionSeen(page)).toBeGreaterThan(0);
});

test("turning back mid-fold moves the card from where it is drawn", async ({ page }) => {
  await setUp(page, "composerturn");
  await longConversation(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.1 });
  await page.evaluate(([group, text]) => {
    window.__tops = [];
    window.__textX = [];
    window.__at = [];
    const box = document.querySelector(group);
    const surface = box.querySelector(".pk-prompt-input-surface");
    // The card's top edge as drawn: its box, and the glide its surface is on.
    const glide = () => parseFloat(getComputedStyle(surface, "::before").translate.split(" ")[1] ?? "") || 0;
    const ta = document.querySelector(text);
    const t0 = performance.now();
    const tick = () => {
      window.__at.push(performance.now());
      window.__tops.push(box.getBoundingClientRect().top + glide());
      window.__textX.push(ta.getBoundingClientRect().left + parseFloat(getComputedStyle(ta).paddingLeft));
      if (performance.now() - t0 < 6000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [GROUP, TEXT]);

  await wheelUp(page);
  await expect.poll(() => folded(page)).toBe(true);
  await page.waitForTimeout(600);
  // Back to the end while the fold is still running at a tenth of its speed.
  const box = await page.locator(TRANSCRIPT).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 2000);
  await expect.poll(() => folded(page)).toBe(false);
  await page.waitForTimeout(5000);

  const tops = await page.evaluate(() => window.__tops);
  // Movement per 60 Hz frame's worth of time, so a frame the busy machine drops (two frames' motion
  // in one sample) is not read as a jump.
  const at = await page.evaluate(() => window.__at);
  const perFrame = (values) =>
    values.slice(1).map((v, i) => Math.abs(v - values[i]) / Math.max(1, (at[i + 1] - at[i]) / (1000 / 60)));
  const steps = perFrame(tops);
  // At a tenth of the speed the card moves under a few pixels a frame; the old turn-around
  // jumped some 40px in one.
  expect(Math.max(...steps)).toBeLessThan(8);
  expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(20);
  // The text glides between the card's first line and the bar's, never jumping sideways (the
  // toolbar's extras once held their column through the fold, and the text snapped at its end).
  const textX = await page.evaluate(() => window.__textX);
  const glide = perFrame(textX);
  expect(Math.max(...glide)).toBeLessThan(8);
});

test("folding and opening lay out nothing on the page", async ({ page }) => {
  await setUp(page, "composerstill");
  await longConversation(page);
  await page.waitForTimeout(600);
  // At the end of the transcript its last line stands clear of the open composer.
  const room = await page.locator(TRANSCRIPT).evaluate((el, group) => {
    const last = [...el.querySelectorAll("p")].at(-1).getBoundingClientRect();
    return document.querySelector(group).getBoundingClientRect().top - last.bottom;
  }, GROUP);
  expect(room).toBeGreaterThan(0);

  await wheelUp(page);
  await expect.poll(() => folded(page)).toBe(true);
  await page.waitForTimeout(800);
  const read = () =>
    page.locator(TRANSCRIPT).evaluate((el) => {
      const { top, height } = el.getBoundingClientRect();
      return { top, height, length: el.scrollHeight, at: el.scrollTop };
    });
  const resting = await read();
  // Opened by a press in it, at the same place in the transcript.
  await page.locator(TEXT).click();
  await expect.poll(() => folded(page)).toBe(false);
  await page.waitForTimeout(800);
  expect(await read()).toEqual(resting);
});

test("opening another conversation from the folded composer draws its composer as it stands", async ({ page }) => {
  const projectId = await setUp(page, "composerswitch");
  await shortSession(page, projectId, "Rest target");
  await longConversation(page);
  await wheelUp(page);
  await expect.poll(() => folded(page)).toBe(true);

  await countMotion(page);
  await page.getByRole("complementary").getByText("Rest target", { exact: true }).first().click();
  await page.waitForURL(/\/chat\/session-/);
  await expect(page.getByText("hello", { exact: true })).toBeVisible();
  await page.waitForTimeout(800);
  expect(await folded(page)).toBe(false);
  expect(await motionSeen(page), JSON.stringify(await page.evaluate(() => window.__composerMotionWhat))).toBe(0);
});

/** The model's name on the composer's label is on screen and whole, not truncated away. */
async function expectModelNamed(page, why) {
  const name = page.locator(`${PANE} [data-slot="prompt-input"] [data-slot="model-selector-name"]`);
  await expect(name, why).toBeVisible();
  await expect(name, why).toHaveText("claude-4-8");
  const { width, whole } = await name.evaluate((el) => ({
    width: el.getBoundingClientRect().width,
    whole: el.scrollWidth <= el.clientWidth + 1,
  }));
  expect(width, why).toBeGreaterThan(40);
  expect(whole, why).toBe(true);
}

test("the label names the model, on home and in a conversation, open and folded", async ({ page }) => {
  await setUp(page, "composerlabel");
  await page.goto("/chat/new");
  for (const width of [1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expectModelNamed(page, `home at ${width}`);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await longConversation(page);
  for (const width of [1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expectModelNamed(page, `conversation at ${width}`);
  }
  await wheelUp(page);
  await expect.poll(() => folded(page)).toBe(true);
  await expectModelNamed(page, "folded bar at 1920");
});

test("picking a model from the folded bar's menu keeps the bar folded", async ({ page }) => {
  const projectId = await setUp(page, "composerpick");
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: ["claude-4-8", "claude-4-8-lite"].map((modelId) => ({
        provider: "custom",
        modelId,
        apiKey: "sk-mock",
        baseUrl: MOCK,
        contextWindow: 200000,
      })),
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  await longConversation(page);
  await wheelUp(page);
  await expect.poll(() => folded(page)).toBe(true);

  await countMotion(page);
  // The label works from the bar: its menu opens and the bar stays as it is.
  await page.locator(`${PANE} [data-slot="prompt-input"] [data-slot="model-selector-trigger"]`).click();
  const row = page.getByRole("option", { name: /claude-4-8-lite/ });
  await expect(row).toBeVisible();
  expect(await folded(page)).toBe(true);
  // A press on a row of that menu (portaled outside the composer) is the menu's, not the
  // composer's: the bar stays folded.
  await row.click();
  await expect(row).toBeHidden();
  await page.waitForTimeout(500);
  expect(await folded(page)).toBe(true);
  expect(await motionSeen(page), JSON.stringify(await page.evaluate(() => window.__composerMotionWhat))).toBe(0);
});

/** Where the box's first and last controls and its first line stand, from the box's own edges. */
const boxGeometry = (page) =>
  page.locator(`${PANE} [data-slot="prompt-input-group"]`).evaluate((group) => {
    const box = group.getBoundingClientRect();
    const from = (el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top - box.top, bottom: box.bottom - r.bottom, start: r.left - box.left, end: box.right - r.right };
    };
    const text = group.querySelector("textarea");
    const css = getComputedStyle(text);
    const lineTop = text.getBoundingClientRect().top + parseFloat(css.borderTopWidth) + parseFloat(css.paddingTop);
    return {
      plus: from(group.querySelector('[data-slot="prompt-input-tools"] button')),
      send: from(group.querySelector(".pk-prompt-input-submit")),
      height: box.height,
      line: lineTop + parseFloat(css.lineHeight) / 2 - box.top,
    };
  });

for (const width of [1440, 390]) {
  test(`the controls stand evenly in the box, folded and open, at ${width}`, async ({ page }) => {
    await setUp(page, `composereven${width}`);
    await longConversation(page);
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(600);

    const open = await boxGeometry(page);
    // The toolbar's corners: as far in from the side as from the bottom.
    expect(Math.abs(open.plus.start - open.plus.bottom), JSON.stringify(open)).toBeLessThanOrEqual(1);
    expect(Math.abs(open.send.end - open.send.bottom), JSON.stringify(open)).toBeLessThanOrEqual(1);

    await wheelUp(page);
    await expect.poll(() => folded(page)).toBe(true);
    await page.waitForTimeout(800);
    const bar = await boxGeometry(page);
    for (const [end, side] of [["plus", "start"], ["send", "end"]]) {
      const at = bar[end];
      expect(Math.abs(at.top - at.bottom), `${end} ${JSON.stringify(bar)}`).toBeLessThanOrEqual(1);
      expect(Math.abs(at[side] - at.bottom), `${end} ${JSON.stringify(bar)}`).toBeLessThanOrEqual(1);
      // The row keeps its place while the card folds onto it.
      expect(Math.abs(at.bottom - open[end].bottom), `${end} ${JSON.stringify({ open, bar })}`).toBeLessThanOrEqual(1);
    }
    expect(Math.abs(bar.line - bar.height / 2), JSON.stringify(bar)).toBeLessThanOrEqual(1);
  });
}

test.describe("under reduced motion", () => {
  test("folds and opens at once", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setUp(page, "composerreduced");
    await longConversation(page);
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    await countMotion(page);
    await wheelUp(page);
    await expect.poll(() => folded(page)).toBe(true);
    await page.locator(TEXT).click();
    await expect.poll(() => folded(page)).toBe(false);
    expect(await motionSeen(page), JSON.stringify(await page.evaluate(() => window.__composerMotionWhat))).toBe(0);
  });
});
