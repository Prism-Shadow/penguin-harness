/**
 * What a person types after sending the first message from home, without a click, lands in the
 * conversation's composer, in order. The conversation shows that composer before its history is in,
 * so its read is held back here to type in between.
 *
 * - Given the message on its way, when the person goes on typing while the page changes and while
 *   the conversation loads, every key is in its composer, once, and the next keys go there too.
 * - Given one long word typed over the change, whose drafts take a while to be saved, it stays one
 *   word, whichever letter the conversation's composer takes over at.
 * - Given words typed right behind the message, without a space, and an account that is slow to save
 *   them, they are in the conversation alone: none stays in New chat or in the sidebar.
 * - Given a Chinese word being composed when the Session is ready, home stays until the word is
 *   committed. Given another one being composed when the conversation is drawn, it is committed
 *   whole, and both words are in the composer with the focus.
 * - Given the conversation still loading, when the person opens New chat with its keys, or another
 *   conversation from Search, the next keys go to that one's composer; what was typed for the
 *   first waits in its own.
 * - Given its history cannot be read, its composer has the words and the keyboard, and nothing out
 *   of sight does.
 * - Given Search opened while the message is on its way, it keeps the keyboard once that has gone.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { composer, mockProject, send, sentMessages } from "./home-send.mjs";

const MESSAGE = "the first message";
const isTask = (call) => call.method === "POST" && /\/sessions\/[^/]+\/tasks$/.test(call.path);
const isHistory = (call) => /\/sessions\/[^/]+\/history(\?|$)/.test(call.path);

/** The title of a conversation that is there before the message goes, with nothing said in it. */
const EARLIER = "Chart the northern harbour";
async function earlierConversation(page, project) {
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { provider: "custom", modelId: "claude-4-8" },
  });
  const { sessionId } = (await made.json()).session;
  const api = `${project.split("/projects/")[0]}/sessions/${sessionId}`;
  const titled = await page.request.patch(api, { data: { title: EARLIER } });
  expect(titled.ok(), "title the earlier conversation").toBeTruthy();
  return sessionId;
}

/**
 * Sends MESSAGE from home; the first Task and the new Session's history wait for their release, and
 * the account gets the drafts `savingMs` late.
 */
async function sendFromHome(page, user, { savingMs = 0 } = {}) {
  const earlier = await earlierConversation(page, await mockProject(page, user));
  const frames = await watchSocket(page);
  const task = Promise.withResolvers();
  const history = Promise.withResolvers();
  frames.slowDown(async (call) => {
    if (isTask(call)) await task.promise;
    if (isHistory(call) && !call.path.includes(earlier)) await history.promise;
    return call.method === "PATCH" && call.path === "/api/me/drafts" ? savingMs : 0;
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

/** The conversation's page is up, and its message box has the keyboard. */
async function conversationThere(page) {
  await page.waitForURL(/\/chat\/session-/);
  await expect(composer(page).filter({ visible: true })).toBeFocused();
}

/** The conversation's page is up with its message box, and its history not in yet. */
async function conversationLoading(page, frames) {
  await page.waitForURL(/\/chat\/session-/);
  await expect.poll(() => frames.calls.filter(isHistory).length).toBeGreaterThan(0);
  await expect(composer(page).filter({ visible: true })).toBeFocused();
  await expect(sentMessages(page)).toHaveCount(0);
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

test("a word typed over the change of page stays one word", async ({ page }) => {
  const { frames, task, history } = await sendFromHome(page, "homesendword", { savingMs: 250 });
  const word = "abcdefghijklmnopqrstuvwxyz".repeat(3);
  await page.keyboard.type(word.slice(0, 3));
  task.resolve();
  await page.keyboard.type(word.slice(3), { delay: 25 });
  await conversationLoading(page, frames);
  await page.keyboard.type("123", { delay: 25 });
  const box = composer(page).filter({ visible: true });
  await expect(box).toHaveValue(`${word}123`);
  history.resolve();
  // Longer than the page and the account take to save it.
  await page.waitForTimeout(1_500);
  await expect(box).toHaveValue(`${word}123`);
});

test("words typed right behind the message leave nothing in New chat", async ({ page }) => {
  test.slow();
  // The account has them long after the page has changed.
  const { frames, task, history } = await sendFromHome(page, "homesendleft", { savingMs: 15_000 });
  await page.keyboard.type("and mo");
  // Saved in the browser, and typed on from there: what is stored is behind the box.
  await page.waitForTimeout(600);
  await page.keyboard.type("re a");
  task.resolve();
  history.resolve();
  await conversationThere(page);
  await page.keyboard.type("nd more");
  const words = "and more and more";
  await expect(composer(page).filter({ visible: true })).toHaveValue(words);

  /** Every draft of the account, those in the sidebar too. */
  const texts = async () => {
    const { drafts } = await (await page.request.get("/api/me/drafts")).json();
    return Object.values(drafts)
      .flat()
      .map((value) => (value.draft ?? value).text ?? "")
      .filter(Boolean);
  };
  await expect.poll(texts, { timeout: 60_000 }).toContain(words);
  // With the answers to all that was still to be saved.
  frames.slowDown(() => 0);
  await page.waitForTimeout(17_000);
  expect(await texts()).toEqual([words]);
  await page.keyboard.press("ControlOrMeta+Alt+n");
  await expect(page).toHaveURL(/\/chat\/new/);
  await expect(composer(page).filter({ visible: true })).toHaveValue("");
});

/** The two ways to another page that leave the focus where it was, or give it back there. */
const LEAVE = {
  "New chat's keys": async (page) => {
    await page.keyboard.press("ControlOrMeta+Alt+n");
    await expect(page).toHaveURL(/\/chat\/new/);
  },
  Search: async (page) => {
    await page.keyboard.press("ControlOrMeta+k");
    const search = page.getByRole("dialog");
    await expect(search.getByRole("combobox")).toBeFocused();
    await page.keyboard.type("northern harbour");
    await expect(search.getByRole("option", { selected: true })).toContainText(EARLIER);
    await page.keyboard.press("Enter");
    await expect(search).toHaveCount(0);
  },
};
for (const [way, leave] of Object.entries(LEAVE)) {
  test(`leaving the conversation while it loads takes the keyboard along: ${way}`, async ({
    page,
  }) => {
    const { frames, task, history } = await sendFromHome(page, "homesendleave");
    await page.keyboard.type("for the first");
    task.resolve();
    await conversationLoading(page, frames);
    const first = page.url();

    await leave(page);
    const box = composer(page).filter({ visible: true });
    await expect(box).toBeFocused();
    expect(page.url()).not.toBe(first);
    await page.keyboard.type("something new");
    await expect(box).toHaveValue("something new");

    history.resolve();
    await page.goBack();
    await expect(page).toHaveURL(first);
    await expect(box).toHaveValue("for the first");
    await expect(sentMessages(page)).toHaveText(MESSAGE);
  });
}

test("a conversation that cannot be read has the words in its box, and no hidden one", async ({
  page,
}) => {
  const { frames, task } = await sendFromHome(page, "homesendgone");
  await page.keyboard.type("for later");
  task.resolve();
  await conversationLoading(page, frames);
  const read = frames.calls.find(isHistory);
  frames.emit(read.path, "error", { code: "internal", message: "no history" });
  await expect(page.getByRole("button", { name: /重试|Retry/ })).toBeVisible();
  await expect(page.locator("textarea[data-next-message]")).toHaveCount(0);
  const box = composer(page).filter({ visible: true });
  await expect(box).toHaveValue("for later");
  await expect(box).toBeFocused();
});

test("a search opened meanwhile keeps the keyboard when the message has gone", async ({ page }) => {
  const { task, history } = await sendFromHome(page, "homesendsearch");
  await page.keyboard.press("ControlOrMeta+k");
  const field = page.getByRole("dialog").getByRole("combobox");
  await expect(field).toBeFocused();
  await page.keyboard.type("northern ");
  history.resolve();
  task.resolve();
  await expect(sentMessages(page)).toHaveText(MESSAGE);
  await expect(composer(page).filter({ visible: true })).toHaveValue("");
  await page.keyboard.type("harbour");
  await expect(field).toHaveValue("northern harbour");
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
  await commit("世界上");
  await expect(box).toHaveValue("你好吗世界上");
  await expect(box).toBeFocused();
  await expect(sentMessages(page)).toHaveText(MESSAGE);
});
