/**
 * A message goes once, whatever becomes of the connection it was sent over. Each has a key, under
 * which the server takes it once, and the page asks what became of one whose answer never came
 * before its text can be sent again (chat/sent-draft.ts).
 *
 * - Given the connection ends when the server has the message, and the person presses Enter again
 *   and again, it is in the conversation once and the box is empty: a Task, one with a file, and
 *   one given to a running answer.
 * - Given the connection ends before the server has it, the page says that it checks, then that the
 *   message did not arrive; the text stays and goes with the next Enter.
 * - Given the first message of a new chat, the page goes on to the conversation it began when only
 *   the answer was lost; when the message was, it is sent with the next Enter. One conversation.
 * - Given the server hangs, so that the page gives up waiting, and works again later: the message
 *   goes once and its box is empty, whether the person stayed, went to another conversation and
 *   came back, or had sent it so late that the connection was given up first. When the server hears
 *   first that the page has given the message up, it doesn't take it: the page says that it did not
 *   arrive, the text stays, and the next Enter sends it, once.
 * - Given the server made the Session for a first message, but its answer was lost, the next Enter
 *   sends the message to that Session; no empty one is left.
 * - Given the same words were sent just before and still wait for the run, a second message that
 *   gets lost is not taken for the first: its text stays, and the next Enter sends it.
 * - Given the server died between taking a first message and writing it down, the Session it left
 *   behind is no proof: the text is back in the box, and the page says so.
 * - Given the server has started since and knows no keys, the transcript decides, which has the
 *   message.
 * - Given a second window that shows the same draft, a message sent from the first leaves its box
 *   too, in a conversation; on the home page it can be sent from there, and goes once.
 * - Once it is accepted, the account's draft has its words no more, also when the answer was lost;
 *   refused, they are in the box and on the account, once.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { composer, mockProject, send, sentMessages } from "./home-send.mjs";

const isTask = (call) => call.method === "POST" && /\/sessions\/[^/]+\/tasks$/.test(call.path);
const isCreate = (call) => call.method === "POST" && /\/agents\/[^/]+\/sessions$/.test(call.path);
const isSteer = (call) => call.method === "POST" && /\/sessions\/[^/]+\/steer$/.test(call.path);
const isDraftsRead = (call) => call.method === "GET" && /^\/api\/me\/drafts/.test(call.path);
const isQuestion = (call) => /\/sessions\/[^/]+\/sent\/[^/]+$/.test(call.path);

/** A conversation that holds "the first message", and its answer. */
async function conversation(page, name) {
  await mockProject(page, name);
  const frames = await watchSocket(page);
  await page.goto("/chat/new");
  await expect(composer(page)).toBeFocused();
  await write(page, "the first message");
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/chat\/session-/);
  await expect(sentMessages(page)).toHaveText("the first message");
  await expect(page.getByText("Command finished")).toBeVisible();
  // The next message starts a run of its own: one given to a run that ends meanwhile is refused.
  await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);
  const box = composer(page).filter({ visible: true });
  await expect(box).toBeFocused();
  return { frames, box };
}

/** A conversation whose answer waits for a person to allow its command, for as long as it takes. */
async function heldAnswer(page, name) {
  const project = await mockProject(page, name);
  const created = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { provider: "custom", modelId: "claude-4-8", approvalMode: "always-ask" },
  });
  const { session } = await created.json();
  const frames = await watchSocket(page);
  await page.goto(`/chat/${session.sessionId}`);
  const box = composer(page).filter({ visible: true });
  await expect(box).toBeFocused();
  await write(page, "the first message");
  await page.keyboard.press("Enter");
  const allow = page.getByRole("button", { name: "仅本次允许", exact: true });
  await expect(allow).toBeVisible();
  await expect(box).toHaveValue("");
  await box.click();
  /** Lets the answer go on to its end, with all it was given meanwhile. */
  const finish = async () => {
    await expect(async () => {
      if (await allow.isVisible()) await allow.click({ timeout: 1_000 });
      await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0, {
        timeout: 500,
      });
    }).toPass();
  };
  return { frames, box, finish };
}

async function write(page, text) {
  await page.keyboard.type(text);
  await expect(send(page).filter({ visible: true })).toBeEnabled();
}

/** The Project's conversations; asked again when the server had just ended the idle connection. */
async function sessionsOf(page, project) {
  const path = `${project}/agents/default_agent/sessions`;
  return (await (await page.request.get(path, { maxRetries: 3 })).json()).sessions;
}

/** How often the drafts of the account hold "alpha once". */
async function onAccount(page) {
  const answer = await page.request.get("/api/me/drafts?browser=spec", { maxRetries: 3 });
  return JSON.stringify((await answer.json()).drafts).split("alpha once").length - 1;
}

/** Enter, and again every moment until the box is empty: what a person does after "network error". */
async function insist(page, box) {
  await expect(async () => {
    await page.keyboard.press("Enter");
    await expect(box).toHaveValue("", { timeout: 100 });
  }).toPass();
}

/** What the app says once an answer was lost, and once it knows that the message was too. */
const CHECKING = "连接中断，正在确认消息是否送达。";
const NOT_ARRIVED = "消息没有送达，还在输入框里。";

for (const file of [false, true]) {
  test(`a message ${file ? "with a file " : ""}the server has is not sent again`, async ({
    page,
  }) => {
    const { frames, box } = await conversation(page, file ? "oncefile" : "once");
    if (file) {
      const picker = page.locator('[data-pane] input[type="file"]:not([accept])');
      await picker.setInputFiles({
        name: "notes.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("notes"),
      });
      await expect(page.locator("[data-pane]").getByText("notes.txt")).toBeVisible();
    }
    await write(page, "alpha once");
    const cut = frames.cutAt(isTask, "answer");
    await page.keyboard.press("Enter");
    await cut;
    await insist(page, box);
    await expect(sentMessages(page)).toHaveText(["the first message", /^alpha once/]);
    // For good: what a second one would have begun is in the transcript after a reload too.
    await page.reload();
    await expect(sentMessages(page)).toHaveText(["the first message", /^alpha once/]);
    await expect(box).toHaveValue("");
    expect(await onAccount(page)).toBe(0);
  });
}

test("a message the server never got goes with the next Enter", async ({ page }) => {
  const { frames, box } = await conversation(page, "oncenever");
  await write(page, "alpha once");
  const cut = frames.cutAt(isTask, "call");
  const told = frames.nextAnswer(isQuestion);
  await page.keyboard.press("Enter");
  await cut;
  await expect(page.getByText(CHECKING)).toBeVisible();
  await told;
  await expect(page.getByText(NOT_ARRIVED)).toBeVisible();
  await expect(page.getByText(CHECKING)).toHaveCount(0);
  await expect(box).toHaveValue("alpha once");
  await expect(send(page).filter({ visible: true })).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect(sentMessages(page)).toHaveText(["the first message", "alpha once"]);
  await expect(box).toHaveValue("");
});

test("a server that has started since leaves it to the transcript", async ({ page }) => {
  const { frames, box } = await conversation(page, "oncerestart");
  await write(page, "alpha once");
  const asked = Promise.withResolvers();
  const read = Promise.withResolvers();
  frames.onCall((call) => {
    if (!isTask(call)) return;
    const session = call.path.replace(/\/tasks$/, "");
    // The answer of a server that knows nothing yet.
    frames.answer("GET", `${session}/sent/${call.body.messageKey}`, async () => {
      asked.resolve();
      await read.promise;
      return { status: 200, body: { keptMs: 0 } };
    });
  });
  const cut = frames.cutAt(isTask, "answer");
  await page.keyboard.press("Enter");
  await cut;
  await asked.promise;
  const tasks = () => frames.calls.filter(isTask).length;
  const before = tasks();
  // Nothing goes while nobody knows, and the transcript can say it first.
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("");
  read.resolve();
  await expect(page.getByText(NOT_ARRIVED)).toHaveCount(0);
  expect(tasks()).toBe(before);
  await expect(sentMessages(page)).toHaveText(["the first message", "alpha once"]);
});

test("a first message that ended with its server is back in the box", async ({ page }) => {
  await mockProject(page, "oncedied");
  const frames = await watchSocket(page);
  await page.goto("/chat/new");
  await expect(composer(page)).toBeFocused();
  await write(page, "alpha once");
  frames.onCall((call) => {
    if (!isTask(call)) return;
    const session = call.path.replace(/\/tasks$/, "");
    // Started since, and the message is not in the file. The Session's row has its title already.
    const sent = `${session}/sent/${call.body.messageKey}`;
    frames.answer("GET", sent, { status: 200, body: { keptMs: 0 } });
    const last = `${session}/messages?tailLimit=5`;
    frames.answer("GET", last, { status: 200, body: { messages: [] } });
  });
  const cut = frames.cutAt(isTask, "answer");
  await page.keyboard.press("Enter");
  await cut;
  await expect(page.getByText(NOT_ARRIVED)).toBeVisible();
  await expect(composer(page)).toHaveValue("alpha once");
  await expect(page).not.toHaveURL(/session-/);
});

test("a message a hanging server takes late goes once", async ({ page }) => {
  const { frames, box } = await conversation(page, "oncehang");
  await write(page, "alpha once");
  const wake = frames.hang();
  await page.keyboard.press("Enter");
  await expect(page.getByText(CHECKING)).toBeVisible({ timeout: 90_000 });
  await page.keyboard.press("Enter");
  wake();
  await expect(box).toHaveValue("");
  await expect(sentMessages(page)).toHaveText(["the first message", "alpha once"]);
  await expect(page.getByText(NOT_ARRIVED)).toHaveCount(0);
});

test("a message a hanging server no longer takes waits in the box", async ({ page }) => {
  const { frames, box } = await conversation(page, "oncerefused");
  await write(page, "alpha once");
  const wake = frames.hang();
  await page.keyboard.press("Enter");
  await expect(page.getByText(CHECKING)).toBeVisible({ timeout: 90_000 });
  wake({ refuses: true });
  await expect(page.getByText(NOT_ARRIVED)).toBeVisible();
  await expect(box).toHaveValue("alpha once");
  await expect(sentMessages(page)).toHaveText("the first message");
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("");
  await expect(sentMessages(page)).toHaveText(["the first message", "alpha once"]);
});

test("a message sent long after the server's last sign of life goes once", async ({ page }) => {
  const { frames, box } = await conversation(page, "oncelate");
  await write(page, "alpha once");
  await frames.nextBeat();
  const wake = frames.hang();
  await page.waitForTimeout(23_700);
  await page.keyboard.press("Enter");
  await expect(page.getByText(CHECKING)).toBeVisible({ timeout: 90_000 });
  wake();
  await expect(box).toHaveValue("");
  await expect(sentMessages(page)).toHaveText(["the first message", "alpha once"]);
});

test("a message left with a hanging server is not in the box on return", async ({ page }) => {
  const { frames, box } = await conversation(page, "oncereturn");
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
  await write(page, "alpha once");
  const wake = frames.hang();
  const givenUp = frames.nextGivenUp(isTask);
  await page.keyboard.press("Enter");
  await page.goForward();
  await expect(sentMessages(page)).toHaveText("another one");
  await givenUp;
  await page.goBack();
  await expect(box).toHaveValue("alpha once");
  await box.click();
  await page.keyboard.press("Enter");
  wake();
  await expect(box).toHaveValue("");
  await expect(sentMessages(page)).toHaveText(["the first message", "alpha once"]);
});

test("a new chat whose Session was made without an answer goes on in it", async ({ page }) => {
  const project = await mockProject(page, "oncecreate");
  const frames = await watchSocket(page);
  await page.goto("/chat/new");
  await expect(composer(page)).toBeFocused();
  await write(page, "alpha once");
  const cut = frames.cutAt(isCreate, "answer");
  await page.keyboard.press("Enter");
  await cut;
  await expect(send(page).filter({ visible: true })).toBeEnabled();
  await expect(composer(page)).toHaveValue("alpha once");
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/chat\/session-/);
  await expect(sentMessages(page)).toHaveText("alpha once");
  expect(await sessionsOf(page, project)).toHaveLength(1);
});

/** What stands in the conversation or waits for its answer, in these words. */
const saying = (page, words) => page.locator("[data-pane]").getByText(words, { exact: true });

test("a message given to a running answer is not sent again", async ({ page }) => {
  const { frames, box, finish } = await heldAnswer(page, "oncesteer");
  await write(page, "beta once");
  const cut = frames.cutAt(isSteer, "answer");
  await page.keyboard.press("Enter");
  await cut;
  await insist(page, box);
  await expect(saying(page, "beta once")).toHaveCount(1);
  await finish();
  await expect(saying(page, "beta once")).toHaveCount(1);
});

test("the same words sent again are a message of their own", async ({ page }) => {
  const { frames, box, finish } = await heldAnswer(page, "oncetwice");
  await write(page, "go on");
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("");
  await expect(saying(page, "go on")).toHaveCount(1);
  await write(page, "go on");
  const cut = frames.cutAt(isSteer, "call");
  const back = frames.nextCall((call) => /\/sessions\/[^/]+\/stream$/.test(call.path));
  await page.keyboard.press("Enter");
  await cut;
  // Connected again, with the first one still waiting: whatever the page concludes, it has by now.
  await back;
  await page.waitForTimeout(3_000);
  await expect(box).toHaveValue("go on");
  await expect(send(page).filter({ visible: true })).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("");
  await expect(saying(page, "go on")).toHaveCount(2);
  await finish();
  await expect(saying(page, "go on")).toHaveCount(2);
});

test("a message sent in one window leaves the box of the other", async ({ page, context }) => {
  const { box } = await conversation(page, "oncewindows");
  await write(page, "alpha once");
  const other = await context.newPage();
  await other.goto(page.url());
  const otherBox = composer(other).filter({ visible: true });
  await expect(otherBox).toHaveValue("alpha once");

  await page.bringToFront();
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("");
  await expect(sentMessages(page)).toHaveText(["the first message", "alpha once"]);

  await expect(otherBox).toHaveValue("");
  await expect(sentMessages(other)).toHaveText(["the first message", "alpha once"]);
  // What is written in one by then is not lost to the other, whichever is opened again.
  await write(page, "beta next");
  await expect(async () => {
    const third = await context.newPage();
    await third.goto(page.url());
    await expect(composer(third).filter({ visible: true })).toHaveValue("beta next");
    await third.close();
  }).toPass();
});

for (const lost of ["answer", "call"]) {
  test(`a first message whose ${lost} was lost begins one conversation`, async ({ page }) => {
    const project = await mockProject(page, `oncefirst${lost}`);
    const frames = await watchSocket(page);
    await page.goto("/chat/new");
    await expect(composer(page)).toBeFocused();
    await write(page, "alpha once");
    const cut = frames.cutAt(isTask, lost);
    await page.keyboard.press("Enter");
    await cut;
    if (lost === "call") {
      await expect(page.getByText(NOT_ARRIVED)).toBeVisible();
      await expect(composer(page)).toHaveValue("alpha once");
      await page.keyboard.press("Enter");
    }
    // The page goes on by itself once it knows.
    await page.waitForURL(/\/chat\/session-/);
    await expect(sentMessages(page)).toHaveText("alpha once");
    const begun = (await sessionsOf(page, project)).filter((session) => session.title);
    expect(begun).toHaveLength(1);
    expect(await onAccount(page)).toBe(0);
    await page.goto("/chat/new");
    await expect(composer(page)).toHaveValue("");
  });
}

// The second window hears of the first one's message at once and empties its box. One that has not
// heard yet still holds the words, and its Enter goes to the conversation that has begun.
for (const hears of [true, false]) {
  const name = hears ? "leaves the other window's box" : "from two windows begins one conversation";
  test(`a first message sent ${name}`, async ({ page, context }) => {
    const project = await mockProject(page, `oncehome${hears}`);
    await page.goto("/chat/new");
    await expect(composer(page)).toBeFocused();
    await write(page, "alpha once");
    // Written to storage a moment after the last key.
    await expect
      .poll(() => page.evaluate(() => JSON.stringify({ ...localStorage }).includes("alpha once")))
      .toBe(true);
    const other = await context.newPage();
    const frames = await watchSocket(other);
    if (!hears) {
      await other.addInitScript(() => {
        window.addEventListener("storage", (event) => event.stopImmediatePropagation(), true);
      });
    }
    await other.goto("/chat/new");
    await expect(composer(other)).toHaveValue("alpha once");
    // The account would tell it as well.
    if (!hears) frames.onCall((call) => isDraftsRead(call) && frames.silence(call));

    await page.bringToFront();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/chat\/session-/);
    await expect(sentMessages(page)).toHaveText("alpha once");

    if (hears) await expect(composer(other)).toHaveValue("");
    await composer(other).press("Enter");
    if (hears) await expect(other).toHaveURL(/\/chat\/new$/);
    else {
      await other.waitForURL(page.url());
      await expect(sentMessages(other)).toHaveText("alpha once");
    }
    await expect.poll(async () => (await sessionsOf(page, project)).length).toBe(1);
  });
}

test("a first message that was refused goes into a Session of its own", async ({ page }) => {
  const project = await mockProject(page, "oncerefused");
  const frames = await watchSocket(page);
  // The first Session's Task is refused, and its delete takes a while to get there.
  const made = [];
  frames.onAnswer((answer, call) => {
    if (!isCreate(call)) return;
    const { sessionId } = answer.body.session;
    made.push(sessionId);
    if (made.length > 1) return;
    const error = { code: "not_now", message: "Not now." };
    frames.answer("POST", `/api/sessions/${sessionId}/tasks`, { status: 500, body: { error } });
  });
  const isDelete = (call) => call.method === "DELETE";
  frames.slowDown((call) => (isDelete(call) ? 2_000 : 0));
  const deleted = frames.nextAnswer(isDelete);
  await page.goto("/chat/new");
  await expect(composer(page)).toBeFocused();
  await write(page, "alpha once");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Not now.")).toBeVisible();
  await expect(composer(page)).toHaveValue("alpha once");
  await expect.poll(() => onAccount(page)).toBe(1);
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/chat\/session-/);
  await deleted;
  expect(new Set(made).size).toBe(2);
  await expect(sentMessages(page)).toHaveText("alpha once");
  const kept = await sessionsOf(page, project);
  expect(kept.map((session) => session.sessionId)).toEqual([made[1]]);
  expect(await onAccount(page)).toBe(0);
});
