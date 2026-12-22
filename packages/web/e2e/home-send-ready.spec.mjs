/**
 * A message sent from the home composer before the draft knows all a new Session needs is sent
 * once it does, never dropped and never sent as if the Project had no defaults (draft-view.tsx's
 * onSend).
 *
 * Send checks the text alone, so it can be pressed before the Agent list, the models and the
 * Project's chat defaults are in. The Project here pins new Sessions to "read-only".
 * - Given the chat defaults still on their way, when the person presses Enter, the message waits:
 *   Send says so, the draft keeps the text, there is no Session. A second Enter sends nothing
 *   more. When the defaults arrive it goes out once, and the server stored the pinned mode.
 * - Given text typed and a file attached while a sent message is on its way, only the message is
 *   sent; the rest is in the new Session's composer.
 * - Given chat defaults that cannot be read, Enter creates no Session and a notice says why, the
 *   text kept; once they can be read, Enter sends and the server stored the pinned mode.
 * - Given the page left while a message waits, no Session is created, a notice says the message
 *   was not sent, and New chat still holds it.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { composer, mockProject, send, sentMessages } from "./home-send.mjs";

const BASE = process.env.BASE_URL;
const MESSAGE = "sent before the agent";

const isDefaultsRead = (call) => call.method === "GET" && /\/chat-defaults(\?|$)/.test(call.path);
const isCreate = (call) => call.method === "POST" && /\/agents\/[^/]+\/sessions$/.test(call.path);
const isTask = (call) => call.method === "POST" && /\/sessions\/[^/]+\/tasks$/.test(call.path);

/** Holds the page's reads of the chat defaults until `gate.resolve()`. */
function holdDefaults(frames) {
  const gate = Promise.withResolvers();
  frames.slowDown(async (call) => {
    if (isDefaultsRead(call)) await gate.promise;
    return 0;
  });
  return gate;
}

/** A person whose Project pins new Sessions to "read-only"; returns the Project's API address. */
async function pinnedProject(page, user) {
  const project = await mockProject(page, user);
  const defaults = await page.request.put(`${project}/chat-defaults`, {
    data: { approvalMode: "read-only" },
  });
  expect(defaults.ok(), "pin the approval mode").toBeTruthy();
  return project;
}

/** The home page with the message typed and Send live. */
async function typed(page) {
  await page.goto("/chat/new");
  await expect(composer(page)).toBeFocused();
  await page.keyboard.type(MESSAGE);
  await expect(send(page)).toBeEnabled();
}

/** The one Session the message opened, as the server stored it. */
async function storedSession(page) {
  await page.waitForURL(/\/chat\/session-/);
  const sessionId = new URL(page.url()).pathname.split("/chat/")[1];
  const res = await page.request.get(`${BASE}/api/sessions/${sessionId}`);
  expect(res.ok(), "read the Session").toBeTruthy();
  return { ...(await res.json()).session, sessionId };
}

test("Enter before the defaults are in waits, then sends once in the pinned mode", async ({
  page,
}) => {
  await pinnedProject(page, "homesendready");
  // Every API call rides the page's API socket, so the reads are held there (api-socket.mjs).
  const frames = await watchSocket(page);
  const gate = holdDefaults(frames);
  await typed(page);
  await page.keyboard.press("Enter");
  // Waiting, not dropped: Send says so, still home, the text still there, no Session made.
  await expect(send(page)).toHaveAttribute("aria-busy", "true");
  await expect(send(page)).toHaveAccessibleName("等待发送");
  expect(page.url()).toMatch(/\/chat\/new/);
  await expect(composer(page)).toHaveValue(MESSAGE);
  await page.keyboard.press("Enter");
  expect(frames.calls.filter(isCreate)).toHaveLength(0);

  gate.resolve();
  const session = await storedSession(page);
  expect(session.approvalMode).toBe("read-only");
  await expect(sentMessages(page)).toHaveText(MESSAGE);
  // Sent once: one Session created, one first Task posted.
  expect(frames.calls.filter(isCreate)).toHaveLength(1);
  const tasks = frames.calls.filter(isTask);
  expect(tasks).toHaveLength(1);
  expect(tasks[0].path).toContain(session.sessionId);
});

test("what is written while the message is on its way is in the new Session's composer", async ({
  page,
}) => {
  await pinnedProject(page, "homesendrest");
  const frames = await watchSocket(page);
  const gate = holdDefaults(frames);
  await typed(page);
  await page.keyboard.press("Enter");
  await expect(send(page)).toHaveAttribute("aria-busy", "true");
  await page.keyboard.type(" and then the tests");
  await page.locator('[data-pane] input[type="file"]:not([accept])').setInputFiles({
    name: "later-notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("For the next message."),
  });
  const attached = page.locator("[data-pane]").getByText("later-notes.txt", { exact: true });
  await expect(attached).toBeVisible();

  gate.resolve();
  await storedSession(page);
  await expect(sentMessages(page)).toHaveText(MESSAGE);
  await expect(composer(page)).toHaveValue("and then the tests");
  await expect(attached).toBeVisible();
});

test("defaults that cannot be read keep the message, and send it once they can", async ({
  page,
}) => {
  const project = await pinnedProject(page, "homesendfailed");
  let down = true;
  const frames = await watchSocket(page);
  frames.answer("GET", `${new URL(project).pathname}/chat-defaults`, async () =>
    down
      ? { status: 500, body: { error: { code: "internal", message: "defaults unreadable" } } }
      : {
          status: 200,
          body: await (await page.request.get(`${project}/chat-defaults`)).json(),
        },
  );
  await typed(page);
  await page.keyboard.press("Enter");
  await expect(page.getByText(/没能读取这个 Project 的新对话默认值/)).toBeVisible({
    timeout: 30_000,
  });
  expect(frames.calls.filter(isCreate)).toHaveLength(0);
  await expect(composer(page)).toHaveValue(MESSAGE);
  await expect(send(page)).not.toHaveAttribute("aria-busy");

  down = false;
  await composer(page).press("Enter");
  expect((await storedSession(page)).approvalMode).toBe("read-only");
  expect(frames.calls.filter(isCreate)).toHaveLength(1);
});

test("leaving while the message waits says it was not sent, and New chat keeps it", async ({
  page,
}) => {
  await pinnedProject(page, "homesendleft");
  const frames = await watchSocket(page);
  const gate = holdDefaults(frames);
  await typed(page);
  await page.keyboard.press("Enter");
  await expect(send(page)).toHaveAttribute("aria-busy", "true");
  await page.locator('a[href="/agents"]').first().click();
  await expect(page.getByText("消息没有发出，还在「新建对话」里。")).toBeVisible();

  gate.resolve();
  await page.goBack();
  await expect(composer(page)).toHaveValue(MESSAGE);
  expect(frames.calls.filter(isCreate)).toHaveLength(0);
});
