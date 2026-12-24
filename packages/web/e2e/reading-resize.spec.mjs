/**
 * A conversation read further up keeps the words on the screen while its width changes.
 *
 * Every width wraps the text above anew, so its height changes by thousands of pixels. The browser
 * holds a text in its place by itself, but not in a layout that also changes the padding of what
 * scrolls, as the transcript's does at 768 px: there the view stayed at its offset, and the words
 * went by several screens. The reply goes on being written below for the whole of the test.
 *
 * Beside it, the menu of a selected text in such a reply: only the reader's own scroll closes it.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";
const HEIGHT = 800;

test.use({ viewport: { width: 1180, height: HEIGHT } });

const transcript = (page) => page.locator('[data-find-region="conversation"]');
const written = (page) => transcript(page).evaluate((el) => el.textContent.length);

/** Opens a conversation whose reply goes on until the page is closed. */
async function openRunning(page, name) {
  await provisionAndLogin(page.request, `${name}${process.pid}`, P);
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
  await page.goto(`${BASE}/chat/${(await created.json()).session.sessionId}`);
  await page.getByPlaceholder(/输入消息/).fill("scroll bounce test without an end");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Paragraph 120.")).toHaveCount(1, { timeout: 60_000 });
}

/** Marks the first word on a whole line of the screen, and where it stands in the window. */
const lookAtFirstLine = (page) =>
  transcript(page).evaluate((el) => {
    const { top, left, width } = el.getBoundingClientRect();
    const column = el.querySelector('[data-slot="markdown"]').getBoundingClientRect();
    for (let y = top + 2; ; y += 3) {
      const { offsetNode: text, offset } = document.caretPositionFromPoint(
        Math.max(left, column.left) + 2,
        y,
      );
      if (!(text instanceof Text) || !el.contains(text) || offset >= text.length) continue;
      const word = document.createRange();
      word.setStart(text, offset);
      word.setEnd(text, offset + 1);
      window.__word = () => word.getClientRects()[0].top;
      if (window.__word() >= top && width > 0) return window.__word();
    }
  });

/** Where that word stood in every frame painted at the new width, for a second and a half. */
async function placesAt(page, width) {
  await page.evaluate((to) => {
    window.__places = [];
    const until = performance.now() + 20_000;
    let end = until;
    // The next width may be in already, laid out but neither painted nor heard of by the page: a
    // reading at another width than the frame began with is of no frame.
    const read = (began) => {
      if (began === to && innerWidth === to) {
        window.__places.push(window.__word());
        end = Math.min(end, performance.now() + 1500);
      }
      if (performance.now() < end) next();
      else window.__done = true;
    };
    const next = () => requestAnimationFrame(() => setTimeout(read, 0, innerWidth));
    window.__done = false;
    next();
  }, width);
  await page.setViewportSize({ width, height: HEIGHT });
  await page.waitForFunction(() => window.__done, null, { timeout: 30_000 });
  return page.evaluate(() => window.__places);
}

test("the words on the screen stay there at every width while the reply is written", async ({
  page,
}) => {
  await openRunning(page, "readresize");
  await transcript(page).hover();
  for (let i = 0; i < 8; i += 1) await page.mouse.wheel(0, -500);
  await page.waitForTimeout(800);
  const was = await lookAtFirstLine(page);
  const before = await written(page);
  const off = {};
  for (const width of [780, 760, 1000, 600, 390, 1180]) {
    const places = await placesAt(page, width);
    expect(places.length, `${width}: frames seen`).toBeGreaterThan(3);
    off[width] = Math.round(Math.max(...places.map((top) => Math.abs(top - was))) * 10) / 10;
  }
  console.log("READING", JSON.stringify(off));
  for (const [width, far] of Object.entries(off))
    expect(far, `at ${width} px, how far the words went`).toBeLessThanOrEqual(1);
  expect(await written(page), "the reply went on").toBeGreaterThan(before);
});

test("the menu of a selected text stays open until the reader scrolls", async ({ page }) => {
  await openRunning(page, "readmenu");
  const copy = page.getByRole("menuitem", { name: "复制" });
  // The view follows its end, and the paragraph stands in the middle of it.
  const at = await transcript(page).evaluate((el) => {
    const { top, height } = el.getBoundingClientRect();
    const p = [...el.querySelectorAll("p")].find(
      (one) => one.getBoundingClientRect().top > top + height / 3,
    );
    getSelection().selectAllChildren(p);
    const box = p.getBoundingClientRect();
    return { x: box.left + 40, y: box.top + 10 };
  });
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect(copy).toBeVisible();
  const before = await written(page);
  await page.waitForTimeout(1500);
  expect(await written(page), "the reply went on").toBeGreaterThan(before);
  await expect(copy).toBeVisible();
  // Beside the menu, which opens to the right of the pointer.
  await page.mouse.move(at.x - 30, at.y);
  await page.mouse.wheel(0, -300);
  await expect(copy).toHaveCount(0);
});
