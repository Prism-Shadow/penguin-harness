/**
 * The conversation's composer has the keyboard as soon as a Session is on screen.
 *
 * - Given the home composer, when a message is sent with Enter, the app enters the new Session
 *   and the next keystrokes land in that Session's composer, while the reply streams, after a
 *   steering message queues above the composer, and after the run ends.
 * - Given two Sessions, when one is opened from the sidebar, typing lands in its composer; when
 *   the first is opened again (kept alive by the page workspace), typing lands there too, after
 *   the text already in it.
 * - Given a caret or a selection in the middle of an unsent text, also in the expanded box, coming
 *   back finds it there, with the text scrolled as it was.
 * - Given a phone (touch is the primary pointer), opening a Session leaves the composer alone,
 *   so the on-screen keyboard does not cover the conversation until the user taps the field.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";

/** The composer of the page in front (a hidden page keeps its own, without `data-pane`). */
const COMPOSER = '[data-pane] [data-slot="composer"] textarea';
/** The composer of one Session's page, once that page is in front. */
const sessionComposer = (page, sessionId) =>
  page.locator(`[data-pane][data-workspace-page$="${sessionId}"] [data-slot="composer"] textarea`);

async function setUp(page, userId) {
  await provisionAndLogin(page.request, userId, P);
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
  return projectId;
}

/** A finished one-message Session under a title of its own, so the sidebar row is unambiguous. */
async function finishedSession(page, projectId, title) {
  const created = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
    { data: { provider: "custom", modelId: "claude-4-8" } },
  );
  expect(created.ok(), await created.text()).toBeTruthy();
  const sessionId = (await created.json()).session.sessionId;
  const task = await page.request.post(`${BASE}/api/sessions/${sessionId}/tasks`, {
    data: { input: [{ type: "text", text: "hello" }] },
  });
  expect(task.ok(), await task.text()).toBeTruthy();
  const renamed = await page.request.patch(`${BASE}/api/sessions/${sessionId}`, {
    data: { title },
  });
  expect(renamed.ok(), await renamed.text()).toBeTruthy();
  return sessionId;
}

test("entering a Session from the home composer, from the sidebar and back hands it the keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const projectId = await setUp(page, "composerfocus");
  const other = await finishedSession(page, projectId, "Focus target two");

  await page.goto("/chat/new");
  const home = page.locator(COMPOSER);
  await expect(home).toBeFocused();
  await page.keyboard.type("slow text test");
  // Send can be enabled before the draft knows its Agent, and an Enter then sends nothing (the
  // draft's onSend returns without a word): press again until the route changes. An Enter while
  // the first send is in flight is ignored, so nothing is sent twice.
  await expect(page.locator("[data-pane] .pk-prompt-input-submit")).toBeEnabled();
  await expect(async () => {
    if (!/\/chat\/session-/.test(page.url())) await page.keyboard.press("Enter");
    await page.waitForURL(/\/chat\/session-/, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  const first = page.url().split("/chat/")[1];
  const composer = sessionComposer(page, first);
  await expect(composer).toBeFocused();

  // Typing while the reply streams goes into this composer; a queued steering line appears
  // above it and the keyboard stays.
  await page.keyboard.type("steer note");
  await expect(composer).toHaveValue("steer note");
  await expect(page.locator("[data-pane] .pk-prompt-input-submit")).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("list", { name: "排队中的引导" }).getByText("steer note"),
  ).toBeVisible();
  await expect(composer).toBeFocused();
  await expect(page.getByText(/chunk-40/)).toBeVisible({ timeout: 20_000 });
  await expect(composer).toBeFocused();
  await page.keyboard.type(" kept");
  await expect(composer).toHaveValue(/ kept$/);

  // A title of its own, so its sidebar row can be found.
  const renamed = await page.request.patch(`${BASE}/api/sessions/${first}`, {
    data: { title: "Focus target one" },
  });
  expect(renamed.ok()).toBeTruthy();

  const sidebar = page.getByRole("complementary");
  await sidebar.getByText("Focus target two", { exact: true }).click();
  await page.waitForURL(new RegExp(`/chat/${other}`));
  await expect(sessionComposer(page, other)).toBeFocused();
  await page.keyboard.type("to two");
  await expect(sessionComposer(page, other)).toHaveValue("to two");

  // Back to the first: its page was kept alive, its draft is still there, and the caret
  // lands after it.
  await sidebar.getByText("Focus target one", { exact: true }).click();
  await page.waitForURL(new RegExp(`/chat/${first}`));
  const back = sessionComposer(page, first);
  await expect(back).toBeFocused();
  const before = await back.inputValue();
  expect(before).toMatch(/ kept$/);
  await page.keyboard.type("!");
  await expect(back).toHaveValue(`${before}!`);
});

test("coming back finds the caret, the selection and the text's place as they were left", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const projectId = await setUp(page, "composercaret");
  // Titles of this run alone, should the server have seen the user before.
  const run = Date.now().toString(36);
  const one = await finishedSession(page, projectId, `Caret one ${run}`);
  const two = await finishedSession(page, projectId, `Caret two ${run}`);
  const sidebar = page.getByRole("complementary");
  const open = async (title, id) => {
    await sidebar.getByText(`${title} ${run}`, { exact: true }).click();
    await page.waitForURL(new RegExp(`/chat/${id}`));
    await expect(sessionComposer(page, id)).toBeFocused();
    await page.waitForTimeout(300);
  };
  const place = () =>
    sessionComposer(page, one).evaluate((el) => ({
      start: el.selectionStart,
      end: el.selectionEnd,
      direction: el.selectionDirection,
      top: Math.round(el.scrollTop),
    }));

  await page.goto(`/chat/${one}`);
  const text = sessionComposer(page, one);
  await expect(text).toBeFocused();
  await text.fill(Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of the draft`).join("\n"));
  for (const expanded of [false, true]) {
    if (expanded) await page.locator("[data-pane] .pk-prompt-input-expand").click();
    for (const [start, end, direction] of [
      [70, 70, "none"],
      [40, 95, "forward"],
      [40, 95, "backward"],
    ]) {
      await text.evaluate(
        (el, at) => {
          el.setSelectionRange(...at);
          el.scrollTop = 30;
        },
        [start, end, direction],
      );
      const left = await place();
      await open("Caret two", two);
      await open("Caret one", one);
      const what = `${expanded ? "expanded, " : ""}${start} to ${end}, ${direction}`;
      expect(await place(), what).toEqual(left);
    }
  }

  // The next letter goes where the caret is.
  await text.evaluate((el) => el.setSelectionRange(4, 4));
  await open("Caret two", two);
  await open("Caret one", one);
  await page.keyboard.type("X");
  await expect(text).toHaveValue(/^LineX 1 of the draft/);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("opening a Session leaves the composer to a tap", async ({ page }) => {
    const projectId = await setUp(page, "composerfocusphone");
    const sessionId = await finishedSession(page, projectId, "Phone focus");
    await page.goto(`/chat/${sessionId}`);
    const composer = sessionComposer(page, sessionId);
    await expect(composer).toBeVisible();
    // Long enough for the history to load and the composer to come on screen.
    await expect(page.getByText("hello", { exact: true })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(composer).not.toBeFocused();
    await composer.tap();
    await expect(composer).toBeFocused();
  });
});
