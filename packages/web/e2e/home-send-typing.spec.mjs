/**
 * What a person types after sending the first message from home, without a click, lands in the
 * conversation's composer, in order. The conversation draws that composer only once its history is
 * in, so its read is held back here.
 *
 * - Given the message on its way, when the person goes on typing while the page changes and while
 *   the conversation loads, every key is in its composer, once, and the next keys go there too.
 * - Given a Chinese word being composed when the Session is ready, home stays until the word is
 *   committed. Given another one being composed when the conversation is drawn, it is committed
 *   whole, and both words are in the composer with the focus.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { composer, mockProject, send, sentMessages } from "./home-send.mjs";

const MESSAGE = "the first message";
const isTask = (call) => call.method === "POST" && /\/sessions\/[^/]+\/tasks$/.test(call.path);
const isHistory = (call) => /\/sessions\/[^/]+\/history(\?|$)/.test(call.path);

/** Sends MESSAGE from home; the first Task and the new Session's history wait for their release. */
async function sendFromHome(page, user) {
  await mockProject(page, user);
  const frames = await watchSocket(page);
  const task = Promise.withResolvers();
  const history = Promise.withResolvers();
  frames.slowDown(async (call) => {
    if (isTask(call)) await task.promise;
    if (isHistory(call)) await history.promise;
    return 0;
  });
  await page.goto("/chat/new");
  await expect(composer(page)).toBeFocused();
  await page.keyboard.type(MESSAGE);
  await expect(send(page)).toBeEnabled();
  const posted = frames.nextCall(isTask);
  await page.keyboard.press("Enter");
  await posted;
  return { frames, task, history };
}

/** The conversation's page is up and its history not in yet. */
async function conversationLoading(page, frames) {
  await page.waitForURL(/\/chat\/session-/);
  await expect.poll(() => frames.calls.filter(isHistory).length).toBeGreaterThan(0);
  await expect(composer(page).filter({ visible: true })).toHaveCount(0);
}

test("every key typed after Enter is in the conversation's composer, in order", async ({
  page,
}) => {
  const { frames, task, history } = await sendFromHome(page, "homesendtyping");
  await page.keyboard.type("abc ");
  task.resolve();
  // Through the change itself: no wait between these keys and the page's.
  for (const key of "def ghi jkl ") await page.keyboard.type(key, { delay: 30 });
  await conversationLoading(page, frames);
  await page.keyboard.type("mno");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("pqr stu");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Backspace");

  history.resolve();
  const box = composer(page).filter({ visible: true });
  await expect(box).toHaveValue("abc def ghi jkl mno\npqr su");
  await expect(box).toBeFocused();
  // The caret stayed where it was typed to.
  await page.keyboard.type("v");
  await expect(box).toHaveValue("abc def ghi jkl mno\npqr svu");
  await expect(sentMessages(page)).toHaveText(MESSAGE);
});

test("a word being composed is never cut off by the change of page", async ({ page }) => {
  const { frames, task, history } = await sendFromHome(page, "homesendime");
  const ime = await page.context().newCDPSession(page);
  const compose = (text) =>
    ime.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  const commit = (text) => ime.send("Input.insertText", { text });

  await compose("ni hao");
  const answered = frames.nextAnswer(isTask);
  task.resolve();
  await answered;
  await compose("ni hao ma");
  expect(page.url()).toMatch(/\/chat\/new/);
  await commit("你好吗");
  await conversationLoading(page, frames);

  await compose("shi jie");
  history.resolve();
  const box = composer(page).filter({ visible: true });
  await expect(box).toBeVisible();
  await compose("shi jie shang");
  await expect(box).not.toBeFocused();
  await commit("世界上");
  await expect(box).toHaveValue("你好吗世界上");
  await expect(box).toBeFocused();
  await expect(sentMessages(page)).toHaveText(MESSAGE);
});
