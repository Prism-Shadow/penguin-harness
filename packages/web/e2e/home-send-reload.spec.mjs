/**
 * The page is loaded again after a message went out and before its answer came. The server has
 * the message, so it must not be in the box again, where the next Enter would send it twice.
 *
 * - Given a message sent into a conversation, the box is empty after the reload, and the message is
 *   in the conversation once.
 * - Given the first message sent from home, the reloaded page goes to the conversation it began,
 *   and New chat is empty.
 * - Given a message the server never got, it is still in the box.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { composer, mockProject, send, sentMessages } from "./home-send.mjs";

const isTask = (call) => call.method === "POST" && /\/sessions\/[^/]+\/tasks$/.test(call.path);

/** Home, or a conversation with one message and its answer; `frames` steers the page's calls. */
async function open(page, user, { conversation }) {
  await mockProject(page, user);
  const frames = await watchSocket(page);
  await page.goto("/chat/new");
  await expect(composer(page)).toBeFocused();
  if (conversation) {
    await write(page, "the first message");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/chat\/session-/);
    await expect(sentMessages(page)).toHaveText("the first message");
  }
  return { frames, box: composer(page).filter({ visible: true }) };
}

async function write(page, text) {
  await page.keyboard.type(text);
  await expect(send(page)).toBeEnabled();
}

/** Enter, with the server's answer to it lost on the way back; the server has the message. */
async function sendUnheard(page, frames) {
  frames.onCall((call) => isTask(call) && frames.silence(call));
  await page.keyboard.press("Enter");
  await expect.poll(() => frames.answers.filter(({ status }) => status === 202).length).not.toBe(0);
}

test("a message a conversation has is not in its box again", async ({ page }) => {
  const { frames, box } = await open(page, "reloadhere", { conversation: true });
  await expect(box).toBeFocused();
  await write(page, "and the second");
  frames.answers.length = 0;
  await sendUnheard(page, frames);
  await expect(sentMessages(page)).toHaveText(["the first message", "and the second"]);

  await page.reload();
  await expect(sentMessages(page)).toHaveText(["the first message", "and the second"]);
  await expect(box).toHaveValue("");
  // For good: nothing stored brings it back.
  await page.reload();
  await expect(box).toBeVisible();
  await expect(box).toHaveValue("");
});

test("the first message from home leads on to its conversation", async ({ page }) => {
  const { frames, box } = await open(page, "reloadhome", { conversation: false });
  await write(page, "the first message");
  await sendUnheard(page, frames);
  expect(page.url()).toMatch(/\/chat\/new/);

  await page.reload();
  await page.waitForURL(/\/chat\/session-/);
  await expect(sentMessages(page)).toHaveText("the first message");
  await expect(box).toHaveValue("");
  await page.goto("/chat/new");
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("");
});

test("a message the server never got is still in the box", async ({ page }) => {
  const { frames, box } = await open(page, "reloadlost", { conversation: true });
  await expect(box).toBeFocused();
  await write(page, "and the second");
  const posted = frames.nextCall(isTask);
  frames.slowDown((call) => (isTask(call) ? new Promise(() => {}) : 0));
  await page.keyboard.press("Enter");
  await posted;

  await page.reload();
  await expect(sentMessages(page)).toHaveText("the first message");
  await expect(box).toHaveValue("and the second");
});
