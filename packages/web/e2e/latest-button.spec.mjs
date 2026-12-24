/**
 * The button back to the latest message floats over the transcript and covers only its own circle
 * (the kit's MessageScrollerFloatingButton, composer-footer.tsx).
 *
 * - Given a conversation longer than the window, when the reader stands anywhere above its end,
 *   the transcript runs right down to what stands in the page's foot (the composer, at rest and
 *   with a draft in it), every line keeps its full ink (no mask, fade or clip over it), and the
 *   only thing painted over a line is the button.
 * - When the button comes, no line moves; at the end it is gone, and the last line stands clear
 *   above the foot.
 * - Given a company channel longer than the window, when the reader stands above its end, every
 *   line keeps its full ink as well; and when messages arrive meanwhile, the button that counts
 *   them is as wide as its label, not as the column.
 * - Given an approval that comes while the reader stands further up, the button is there and leads
 *   to it; while the approval's answers are in sight at the foot, no button lies on them.
 */
import { test, expect, request } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";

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
  test(`only the button's circle covers the transcript, composer ${draft ? "with a draft" : "empty"}`, async ({
    page,
  }) => {
    await longConversation(page);
    if (draft) {
      await page.locator(TEXT).fill(draft);
      await page.waitForTimeout(400);
    }
    const end = await look(page);
    expect(
      Math.abs(end.gap),
      "the transcript ends where the foot's content begins",
    ).toBeLessThanOrEqual(1);
    expect(end.button, "no button at the end").toBeNull();
    expect(end.lastLineClear, "the last line stands clear of the foot").toBeGreaterThanOrEqual(16);

    const view = page.locator(`${PANE} [data-find-region]`);
    const room = await view.evaluate((el) => el.scrollHeight - el.clientHeight);
    let reached = 0;
    for (let i = 1; i <= 10; i++) {
      await view.evaluate(
        (el, top) => el.scrollTo({ top }),
        Math.round(room - (room * i) / 11 - i * 7),
      );
      await expect(page.locator(BUTTON)).toBeVisible();
      await page.waitForTimeout(500);
      const at = await look(page);
      expect(Math.abs(at.gap), `position ${i}: no strip above the foot`).toBeLessThanOrEqual(1);
      expect(at.faded, `position ${i}: full ink`).toEqual([]);
      expect(at.over, `position ${i}: nothing but the button over a line`).toEqual([]);
      expect(at.button.width, "small").toBeLessThanOrEqual(32);
      expect(Math.abs(at.button.width - at.button.height), "round").toBeLessThanOrEqual(1);
      expect(at.button.toFoot, "close above the foot").toBeLessThanOrEqual(12);
      expect(at.button.toFoot).toBeGreaterThanOrEqual(4);
      if (at.lowest > -4) reached++;
    }
    // Lines are read down to the foot's edge, not only above a strip there.
    expect(reached, "positions where a line meets the foot").toBeGreaterThanOrEqual(3);
  });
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

test("in a channel too, only the button covers the messages, and it is as wide as its label", async ({
  page,
}) => {
  const admin = await request.newContext();
  await login(admin, ADMIN_ID, ADMIN_PASSWORD);
  const on = await admin.put(`${BASE}/api/admin/settings`, { data: { companyMode: true } });
  expect(on.ok(), "company mode").toBeTruthy();
  await admin.dispose();
  const api = await signIn(page, "latestchannel");
  // Its own organization per run, so the spec can be repeated on one data root.
  const orgId = `latest_${Date.now().toString(36)}`;
  const org = await page.request.post(`${api}/organizations`, {
    data: { orgId, mission: "Read to the end." },
  });
  expect(org.ok(), await org.text()).toBeTruthy();
  const post = async (text) => {
    const sent = await page.request.post(
      `${api}/organizations/${orgId}/channels/default_channel/messages`,
      { data: { text } },
    );
    expect(sent.ok(), await sent.text()).toBeTruthy();
  };
  for (let i = 1; i <= 30; i++)
    await post(`Message ${i}. ${"Long enough to wrap onto a second line. ".repeat(4)}`);
  await page.goto(`/org/${api.split("/").pop()}/${orgId}/channels/default_channel`);
  const stream = page.locator('[data-slot="message-scroller-viewport"]');
  await expect(stream.getByText(/^Message 30\./)).toBeVisible({ timeout: 30_000 });
  await stream.hover();
  await page.mouse.wheel(0, -700);
  const button = page.locator('[data-slot="message-scroller-button"][data-active="true"]');
  await expect(button).toBeVisible();

  // Only what fades: an icon is a mask of a picture, and a line that can shimmer has no box at rest.
  const faded = await stream.evaluate((view) =>
    [view, ...view.querySelectorAll("*")]
      .filter((el) => el.getClientRects().length > 0)
      .filter((el) => getComputedStyle(el).maskImage.includes("gradient"))
      .map((el) => el.dataset.slot ?? el.outerHTML.slice(0, 200)),
  );
  expect(faded, "every message at full ink").toEqual([]);
  const arrow = await button.boundingBox();
  expect(arrow.width, "the arrow").toBeLessThanOrEqual(32);
  expect(Math.abs(arrow.width - arrow.height), "round").toBeLessThanOrEqual(1);

  await post("One more.");
  await post("And another.");
  await expect(button).toContainText("2");
  await page.waitForTimeout(500);
  const [bar, column] = [await button.boundingBox(), await stream.boundingBox()];
  const label = await button.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().width;
  });
  expect(bar.width - label, "as wide as its label").toBeLessThanOrEqual(32);
  expect(
    Math.abs(bar.x + bar.width / 2 - column.x - column.width / 2),
    "centred",
  ).toBeLessThanOrEqual(1);
});
