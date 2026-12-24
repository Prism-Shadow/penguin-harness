/**
 * The page is loaded again after a message went out and before its answer came, or New chat is
 * left and opened again. The server has the message, or is about to, so it must not be in the box
 * again, where the next Enter would send it twice.
 *
 * - Given a message sent into a conversation, the box is empty after the reload, and the message is
 *   in the conversation once.
 * - Given the first message sent from home, the reloaded page goes to the conversation it began,
 *   with what was typed after it, and New chat is empty.
 * - Given New chat is opened again while that message is on its way, no draft of it is left in the
 *   sidebar once it went, also when the page is loaded again before its answer came.
 * - Given a message the server never got, it is still in the box.
 * - Given the first message sent from home and slow to go, Send says so, before and after Back and
 *   Forward; another Enter sends nothing, and what was typed meanwhile goes to the conversation.
 * - Given a message handed to another Agent or model, what is typed or attached after it goes along
 *   to the conversation it began, whether the answer comes late or never.
 * - Given a goal whose answer was lost, the box is empty after the reload, however many rounds
 *   the goal has run since.
 * - Given a conversation left and opened again while its message is on its way, Send says so and
 *   sends nothing; then the message leaves the box, and what was typed after it stays.
 * - Given a message with a file, or a picture alone, whose answer was lost, the reloaded page has
 *   none of it attached; what was attached after it is there, in the conversation it began too.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { composer, mockProject, send, sentMessages } from "./home-send.mjs";

const isCreate = (call) => call.method === "POST" && /\/agents\/[^/]+\/sessions$/.test(call.path);
const isHistory = (call) => /\/sessions\/[^/]+\/history(\?|$)/.test(call.path);
const isTask = (call) => call.method === "POST" && /\/sessions\/[^/]+\/tasks$/.test(call.path);
/** One server answers both: how many messages were posted to conversations. */
const tasks = (frames) => frames.calls.filter(isTask).length;

/** Home, or a conversation with one message and its answer; `frames` steers the page's calls. */
async function open(page, user, { conversation }) {
  const project = await mockProject(page, user);
  const agent = await page.request.post(`${project}/agents`, {
    data: { agentId: "second_agent", name: "Second" },
  });
  expect(agent.ok(), "create an Agent").toBeTruthy();
  const frames = await watchSocket(page);
  await page.goto("/chat/new");
  await expect(composer(page)).toBeFocused();
  if (conversation) {
    await write(page, "the first message");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/chat\/session-/);
    await expect(sentMessages(page)).toHaveText("the first message");
    // What is sent while the answer runs goes along with it instead of beginning one.
    await expect(page.getByText("Command finished")).toBeVisible();
    await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);
  }
  const box = composer(page).filter({ visible: true });
  return { frames, box, sendButton: send(page).filter({ visible: true }) };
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
  await page.keyboard.type(" and later");

  await page.reload();
  await page.waitForURL(/\/chat\/session-/);
  await expect(sentMessages(page)).toHaveText("the first message");
  await expect(box).toHaveValue("and later");
  await page.goto("/chat/new");
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("");
});

for (const reloads of [false, true]) {
  const how = reloads ? "before a reload" : "that then arrives";
  test(`a first message left for New chat ${how} is no draft`, async ({ page }) => {
    const { frames, box } = await open(page, `parked${reloads}`, { conversation: false });
    const drafts = page.getByRole("button", { name: "草稿", exact: true });
    const created = Promise.withResolvers();
    if (!reloads) frames.slowDown((call) => (isCreate(call) ? created.promise.then(() => 0) : 0));
    await write(page, "the first message");
    const asked = frames.nextCall(isCreate);
    if (reloads) await sendUnheard(page, frames);
    else await page.keyboard.press("Enter");
    await asked;
    await page.keyboard.press("ControlOrMeta+Alt+n");
    await expect(drafts).toBeVisible();
    await expect(box).toHaveValue("");
    if (reloads) await page.reload();
    else created.resolve();
    await expect(page.locator("[data-session-id]").first()).toBeVisible();
    await expect(drafts).toHaveCount(0);
    await expect(box).toHaveValue("");
  });
}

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

test("New chat opened again while its message is on its way goes on with it", async ({ page }) => {
  const { frames, box, sendButton } = await open(page, "reloadback", { conversation: true });
  await page.keyboard.press("ControlOrMeta+Alt+n");
  await expect(page).toHaveURL(/\/chat\/new/);
  await expect(box).toBeFocused();
  const created = Promise.withResolvers();
  const history = Promise.withResolvers();
  let newer = false;
  frames.slowDown(async (call) => {
    if (isCreate(call)) await created.promise;
    if (newer && isHistory(call)) await history.promise;
    return 0;
  });
  await write(page, "newer");
  const asked = frames.nextCall(isCreate);
  await page.keyboard.press("Enter");
  await asked;
  await page.keyboard.type(" plus");
  await expect(sendButton).toHaveAttribute("aria-busy", "true");

  await page.goBack();
  await expect(sentMessages(page)).toHaveText("the first message");
  await page.goForward();
  await expect(box).toHaveValue("newer plus");
  await expect(sendButton).toHaveAttribute("aria-busy", "true");
  await box.press("Enter");

  newer = true;
  created.resolve();
  await page.waitForURL(/\/chat\/session-/);
  await page.keyboard.type(" one");
  await page.keyboard.press("Enter");
  history.resolve();
  await expect(sentMessages(page)).toHaveText(["newer", "plus one"]);
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();
  // The conversation at the start, and this one.
  expect(frames.calls.filter(isCreate)).toHaveLength(2);
});

/** Runs a slash command, and picks the last of what it offers. */
async function pickLast(page, command) {
  await page.keyboard.type(command);
  await page.getByRole("option").filter({ visible: true }).first().waitFor();
  await page.keyboard.press("Enter");
  await expect(composer(page).filter({ visible: true })).toHaveValue("");
  await page.getByRole("option").filter({ visible: true }).last().click();
}

for (const command of ["/agent", "/model"]) {
  test(`what is typed after a message handed on with ${command} goes along`, async ({ page }) => {
    const { frames, box, sendButton } = await open(page, `reload${command.slice(1)}`, {
      conversation: true,
    });
    const from = page.url();
    // Its answer comes late.
    const held = Promise.withResolvers();
    frames.slowDown(async (call) => (isTask(call) ? (await held.promise, 0) : 0));
    await pickLast(page, command);
    await box.focus();
    await write(page, "over to you");
    const posted = frames.nextCall(isTask);
    await page.keyboard.press("Enter");
    await posted;
    await page.keyboard.type(" and later");
    await attach(page, NEXT);
    held.resolve();
    await expect(page).not.toHaveURL(from);
    await expect(sentMessages(page)).toHaveText(["over to you"]);
    await expect(box).toHaveValue("and later");
    await expect(box).toBeFocused();
    const attached = page
      .locator('[data-pane] [data-slot="composer"]')
      .filter({ visible: true })
      .getByText(NEXT.name, { exact: true });
    await expect(attached).toBeVisible();
    await page.reload();
    await expect(attached).toBeVisible();

    // Its answer never comes.
    await page.goto(from);
    await expect(sentMessages(page)).toHaveText("the first message");
    await expect(box).toHaveValue("");
    await expect(attached).toHaveCount(0);
    await pickLast(page, command);
    await box.focus();
    await write(page, "once more");
    frames.answers.length = 0;
    await sendUnheard(page, frames);
    await page.keyboard.type(" and then");
    await expect(sendButton).toHaveAttribute("aria-busy", "true");
    await page.waitForTimeout(400);
    await page.reload();
    await expect(page).not.toHaveURL(from);
    await expect(sentMessages(page)).toHaveText(["once more"]);
    await expect(box).toHaveValue("and then");
    await page.goto(from);
    await expect(sentMessages(page)).toHaveText("the first message");
    await expect(box).toHaveValue("");
  });
}

test("a goal that has run on for many rounds is not in the box again", async ({ page }) => {
  const { frames, box } = await open(page, "reloadgoal", { conversation: true });
  const session = `${process.env.BASE_URL}/api/sessions/${page.url().split("/").at(-1)}`;
  await page.keyboard.type("/goal");
  await page.getByRole("option").filter({ visible: true }).first().waitFor();
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("");
  await write(page, "reach the goal");
  frames.answers.length = 0;
  await sendUnheard(page, frames);
  await page.keyboard.type(" and later");
  // More rounds than a conversation opens on.
  await expect
    .poll(async () => (await (await page.request.get(`${session}/goal`)).json()).goal?.rounds, {
      timeout: 120_000,
    })
    .toBeGreaterThan(25);
  await page.request.post(`${session}/abort`);

  await page.reload();
  await expect(box).toHaveValue("and later");
  await page.reload();
  await expect(box).toHaveValue("and later");
});

test("a conversation opened again while its message is on its way sends it once", async ({
  page,
}) => {
  const { frames, box, sendButton } = await open(page, "reloadleft", { conversation: true });
  const first = page.url();
  await page.keyboard.press("ControlOrMeta+Alt+n");
  await expect(page).toHaveURL(/\/chat\/new/);
  await expect(box).toBeFocused();
  await write(page, "another one");
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/chat\/session-/);
  await expect(sentMessages(page)).toHaveText("another one");
  await page.goBack();
  await expect(page).toHaveURL(first);
  await expect(box).toBeFocused();

  const before = tasks(frames);
  const held = Promise.withResolvers();
  frames.slowDown(async (call) => (isTask(call) ? (await held.promise, 0) : 0));
  await write(page, "only once");
  const posted = frames.nextCall(isTask);
  await page.keyboard.press("Enter");
  await posted;
  await page.goForward();
  await expect(sentMessages(page)).toHaveText("another one");
  await page.goBack();
  await expect(sentMessages(page)).toHaveText("the first message");
  await expect(box).toHaveValue("only once");
  await box.click();
  await page.keyboard.press("Enter");
  await page.keyboard.type(" and more");
  await page.keyboard.press("Enter");
  await expect(sendButton).toHaveAttribute("aria-busy", "true");
  held.resolve();
  await expect(sentMessages(page)).toHaveText(["the first message", "only once"]);
  await expect(box).toHaveValue("and more");
  await expect(sendButton).toBeEnabled();
  expect(tasks(frames)).toBe(before + 1);
});

const FILE = { name: "first.txt", mimeType: "text/plain", buffer: Buffer.from("Read this.") };
const NEXT = { name: "next.txt", mimeType: "text/plain", buffer: Buffer.from("For later.") };
const PICTURE = {
  name: "first.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ),
};

/** Attaches `file` in the composer on screen, and waits until this browser keeps it. */
async function attach(page, file) {
  await page.locator('[data-pane] input[type="file"]:not([accept])').setInputFiles(file);
  await expect.poll(() => keptFiles(page)).toContain(file.name);
}

/** The attachments of unsent messages in this browser, once their bytes are there. */
const keptFiles = (page) =>
  page.evaluate(async () => {
    const done = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await done(indexedDB.open("penguin.keptFiles"));
    const rows = await done(database.transaction("files").objectStore("files").getAll());
    database.close();
    return rows.filter((row) => row.blob !== null && row.upload !== null).map((row) => row.name);
  });

for (const [what, file, text] of [
  ["a file", FILE, "read this"],
  ["a picture alone", PICTURE, ""],
]) {
  for (const conversation of [true, false]) {
    const where = conversation ? "in a conversation" : "from home";
    test(`${what} sent ${where} is not attached again`, async ({ page }) => {
      const user = `reload${file === FILE ? "file" : "picture"}${conversation ? "here" : "home"}`;
      const { frames, box } = await open(page, user, { conversation });
      await attach(page, file);
      await box.focus();
      if (text !== "") await write(page, text);
      await expect(send(page).filter({ visible: true })).toBeEnabled();
      frames.answers.length = 0;
      await sendUnheard(page, frames);
      await attach(page, NEXT);

      await page.reload();
      await page.waitForURL(/\/chat\/session-/);
      const inBox = page.locator('[data-pane] [data-slot="composer"]').filter({ visible: true });
      await expect(inBox.getByText("next.txt", { exact: true })).toBeVisible();
      await expect(box).toHaveValue("");
      await expect.poll(() => keptFiles(page)).toEqual(["next.txt"]);
      await expect(
        inBox.locator("[data-slot^=attachment]").filter({ hasText: "first" }),
      ).toHaveCount(0);
      await expect(inBox.locator("img")).toHaveCount(0);
    });
  }
}
