/**
 * The button back to the latest message floats over the transcript and covers only its own circle
 * (the kit's MessageScrollerFloatingButton, composer-footer.tsx).
 */
import { test, expect, request } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;

/** Parts of the page in front (a hidden page keeps its own, without `data-pane`). */
const PANE = "[data-pane]";
const TEXT = `${PANE} [data-slot="composer"] textarea`;
const BUTTON = `${PANE} [data-slot="message-scroller-floating-button"]:not([inert])`;

const model = { provider: "custom", modelId: "claude-4-8" };

/** Signs `userId` in, with a project whose model is the mock; returns the project's API address. */
async function signIn(page, userId) {
  await provisionAndLogin(page.request, userId, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const api = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${api}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  return api;
}

/** Starts a task in the conversation, as a message sent from another window does. */
async function say(page, sessionId, text) {
  const task = await page.request.post(`${BASE}/api/sessions/${sessionId}/tasks`, {
    data: { input: [{ type: "text", text }] },
  });
  expect(task.ok(), await task.text()).toBeTruthy();
}

/** A conversation whose reply is several windows long, read to its end; returns its id. */
async function longConversation(page, settings = {}) {
  const api = await signIn(page, "latestbutton");
  const created = await page.request.post(`${api}/agents/default_agent/sessions`, {
    data: { ...model, ...settings },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { sessionId } = (await created.json()).session;
  await say(page, sessionId, "scroll bounce test");
  await page.goto(`/chat/${sessionId}`);
  // Written to its end: until then the transcript still follows, and the newest lines fade in.
  await expect(page.locator(PANE).getByText(/^Paragraph 80\./)).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(`${PANE} [data-slot="message-footer"]`).last()).toBeVisible();
  await expect.poll(async () => (await look(page)).faded).toEqual([]);
  return sessionId;
}

/** What the reader sees of the transcript's lines, and everything painted over them. */
const look = (page) =>
  page.evaluate(() => {
    const pane = document.querySelector("[data-pane]");
    const view = pane.querySelector("[data-find-region]");
    const foot = pane.querySelector('[data-slot="prompt-input-dock"] > *').getBoundingClientRect();
    const button = pane.querySelector(
      '[data-slot="message-scroller-floating-button"]:not([inert])',
    );
    const box = view.getBoundingClientRect();
    // What the pointer passes through can still be painted: everything answers for this look.
    const all = document.createElement("style");
    all.textContent = "* { pointer-events: auto !important }";
    document.head.append(all);
    const over = [];
    const faded = [];
    const lines = [];
    const words = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
    for (let node = words.nextNode(); node; node = words.nextNode()) {
      if (node.data.trim() === "") continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        if (r.bottom <= box.top + 1 || r.top >= foot.top || r.width < 1) continue;
        lines.push([Math.round(r.top), Math.round(r.bottom)]);
        const y = Math.min(r.top + r.height / 2, foot.top - 1);
        // A point is looked up by whole pixels, and the view's edge may lie between two.
        if (y <= box.top + 1) continue;
        for (let x = r.left + 1; x < r.right; x += 6) {
          for (const el of document.elementsFromPoint(x, y)) {
            if (el.contains(node.parentElement) || node.parentElement.contains(el)) break;
            if (button?.contains(el)) break;
            const style = getComputedStyle(el);
            const clear = style.backgroundColor === "rgba(0, 0, 0, 0)" || style.opacity === "0";
            if (!clear || style.backgroundImage !== "none")
              over.push([el.dataset.slot ?? el.className, Math.round(x), Math.round(y)]);
          }
        }
      }
      for (let el = node.parentElement; el; el = el.parentElement) {
        const style = getComputedStyle(el);
        if (style.maskImage !== "none" || style.opacity !== "1")
          faded.push(el.dataset.slot ?? el.className);
      }
    }
    all.remove();
    const last = [...view.querySelectorAll("p")].at(-1).getBoundingClientRect();
    return {
      gap: foot.top - box.bottom,
      over: [...new Set(over.map(String))],
      faded: [...new Set(faded)],
      lowest: Math.max(...lines.map(([, bottom]) => bottom)) - foot.top,
      lastLineClear: foot.top - last.bottom,
      button: button && {
        ...button.getBoundingClientRect().toJSON(),
        toFoot: foot.top - button.getBoundingClientRect().bottom,
      },
      topLine: lines[0]?.[0],
    };
  });

test.use({ viewport: { width: 1080, height: 800 } });

for (const draft of ["", "a draft\nof two lines"]) {
}

test("the button moves no line as it comes, and is gone at the end", async ({ page }) => {
  await longConversation(page);
  const view = page.locator(`${PANE} [data-find-region]`);
  await page.locator(TEXT).fill("keeps the composer open");
  await view.evaluate((el) => el.scrollBy(0, -240));
  const before = await look(page);
  await expect(page.locator(BUTTON)).toBeVisible();
  await page.waitForTimeout(500);
  expect((await look(page)).topLine).toBe(before.topLine);
  await page.locator(BUTTON).click();
  await expect(page.locator(BUTTON)).toHaveCount(0);
  await expect
    .poll(() => view.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
    .toBeLessThanOrEqual(1);
});

test("the button leads to an approval and never lies on its answers", async ({ page }) => {
  const sessionId = await longConversation(page, { approvalMode: "always-ask" });
  const view = page.locator(`${PANE} [data-find-region]`);
  const button = page.locator(BUTTON);
  await view.hover();
  await page.mouse.wheel(0, -900);
  await expect(button).toBeVisible();

  // It comes below what the reader sees: the button stays, and goes there.
  // (The mock goes on writing paragraphs in this conversation, unless asked for a background command.)
  await say(page, sessionId, "background server test");
  const answers = page.locator(`${PANE} [data-slot="confirmation-actions"]`);
  await expect(answers).toBeAttached({ timeout: 30_000 });
  await expect(answers).not.toBeInViewport();
  await expect(button).toBeVisible();
  await button.click();
  await expect(answers).toBeInViewport({ ratio: 1 });
  await expect(button).toHaveCount(0);

  // Up from the end by the wheel, a little at a time: the answers go under the foot step by step.
  await view.hover();
  let inSight = 0;
  for (;;) {
    await page.mouse.wheel(0, -20);
    await page.waitForTimeout(400);
    const { left, under } = await view.evaluate((el) => ({
      left: el.scrollHeight - el.scrollTop - el.clientHeight,
      under:
        el.querySelector('[data-slot="confirmation-actions"]').getBoundingClientRect().top -
        el.getBoundingClientRect().bottom,
    }));
    expect(left, "away from the end").toBeGreaterThan(1);
    if (under >= 0) break;
    inSight++;
    await expect(button, `${left} px from the end, the answers in sight`).toHaveCount(0);
  }
  expect(inSight, "positions with the answers at the foot").toBeGreaterThanOrEqual(3);
  await expect(button, "answers under the foot").toBeVisible();
});
