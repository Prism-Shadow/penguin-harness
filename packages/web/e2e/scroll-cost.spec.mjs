/**
 * Scrolling a long conversation is what a reader does all day, so what the page does in each frame of
 * it stays small.
 *
 * - Given a long conversation, when a reader scrolls up through it, then the page asks where things
 *   stand only so often per frame: the word the reader is at is looked for once, at the end
 *   (it is needed when the window gets another width, reading-resize.spec.mjs).
 * - And when the width changes in the middle of such a movement, the line the reader is at stays, and
 *   from then on the word.
 *
 * Counted, not timed: the time of a step depends on the machine and on what else runs there.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const HEIGHT = 800;
const STEPS = 60;
/** What one look for a word asks at most (reading-line.ts: 12 places, and the row of each). */
const MOST_LOOKS = 24;
/** Places read in one frame: 64 before the page looked for words at all, and a little room. */
const PLACES = 75;

test.use({ viewport: { width: 1180, height: HEIGHT } });

const transcript = (page) => page.locator('[data-find-region="conversation"]');

/** Opens a conversation with a long reply that has ended. */
async function openLong(page, name) {
  await provisionAndLogin(page.request, `${name}${process.pid}`, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const model = { provider: "custom", modelId: "claude-4-8" };
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const created = await page.request.post(`${project}/agents/default_agent/sessions`, { data: {} });
  expect(created.ok(), "create session").toBeTruthy();
  const { sessionId } = (await created.json()).session;
  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).fill("scroll bounce test");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Paragraph 80.")).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "停止" })).toHaveCount(0, { timeout: 30_000 });
  await page.waitForTimeout(1000);
}

test("a frame of a scroll asks the page for little", async ({ page }) => {
  await openLong(page, "scrollcost");
  await transcript(page).hover();
  // The reader takes the view with the wheel. From there on the page scrolls itself, a step in every
  // frame: on a busy machine the wheel's own steps come so late that each is a movement of its own.
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(600);
  const { during, after, went, breaks } = await transcript(page).evaluate(async (el, steps) => {
    const asked = { word: 0, place: 0 };
    const count = (owner, name, as) => {
      const own = owner[name];
      owner[name] = function (...args) {
        asked[as] += 1;
        return own.apply(this, args);
      };
    };
    count(Document.prototype, "caretPositionFromPoint", "word");
    count(Range.prototype, "getClientRects", "word");
    count(Element.prototype, "getBoundingClientRect", "place");
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    const from = el.scrollTop;
    let last = await frame();
    let breaks = 0;
    for (let i = 0; i < steps; i += 1) {
      el.scrollTop -= 60;
      const now = await frame();
      if (now - last > 100) breaks += 1;
      last = now;
    }
    const during = { ...asked };
    const went = from - el.scrollTop;
    await new Promise((done) => setTimeout(done, 600));
    return { during, after: { ...asked }, went, breaks };
  }, STEPS);
  console.log("SCROLL COST", JSON.stringify({ during, after, went, breaks }));
  expect(went, "the conversation scrolled").toBeGreaterThan(STEPS * 50);
  // Where the machine itself stood still for as long as a rest, the page may look too.
  expect(during.word, "looks for a word while it runs").toBeLessThanOrEqual(breaks * MOST_LOOKS);
  expect(after.word, "the word is known once the view rests").toBeGreaterThan(0);
  expect(during.place / STEPS, "places read, per frame").toBeLessThan(PLACES);
});

test("the line being read stays where the width changes in the middle of a scroll", async ({
  page,
}) => {
  await openLong(page, "scrollwidth");
  await transcript(page).hover();
  for (let i = 0; i < 4; i += 1) await page.mouse.wheel(0, -500);
  await page.waitForTimeout(800);
  // Scrolls on in every frame, and marks the first word on a whole line after each step, until the
  // window has another width: then the page is left alone.
  await transcript(page).evaluate((el) => {
    const wide = innerWidth;
    const word = document.createRange();
    const placeOf = () => word.getClientRects()[0].top;
    const mark = () => {
      const { top, left } = el.getBoundingClientRect();
      const column = el.querySelector('[data-slot="markdown"]').getBoundingClientRect();
      for (let y = top + 2; ; y += 3) {
        const caret = document.caretPositionFromPoint(Math.max(left, column.left) + 2, y);
        const { offsetNode: text, offset } = caret;
        if (!(text instanceof Text) || !el.contains(text) || offset >= text.length) continue;
        word.setStart(text, offset);
        word.setEnd(text, offset + 1);
        if (placeOf() >= top) return placeOf();
      }
    };
    window.__scroll = { steps: 0, was: 0, placeOf, row: () => word.getClientRects()[0].height };
    const step = () => {
      if (innerWidth !== wide) return;
      el.scrollTop -= 5;
      window.__scroll.steps += 1;
      window.__scroll.was = mark();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  await page.waitForFunction(() => window.__scroll.steps > 10);
  const off = [];
  for (const width of [760, 390]) {
    await page.setViewportSize({ width, height: HEIGHT });
    await page.waitForTimeout(1500);
    off.push(await page.evaluate(() => window.__scroll.placeOf()));
  }
  const { was, row, steps } = await page.evaluate(() => {
    const { was, row, steps } = window.__scroll;
    return { was, row: row(), steps };
  });
  console.log("SCROLL WIDTH", JSON.stringify({ was, off, row, steps }));
  // By the line: its own words, wrapped anew above the one looked at, may move that one.
  expect(Math.abs(off[0] - was), "at the first width").toBeLessThan(5 * row);
  expect(Math.abs(off[1] - off[0]), "at the next one, by the word").toBeLessThan(5 * row);
});
