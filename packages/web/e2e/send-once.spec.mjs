/**
 * A message goes once, however far the person goes while it is on its way, and takes no other
 * words with it.
 *
 * - Given a message sent from a conversation, then the Project switched and switched back, which
 *   takes the page down and opens a new one: the box shows the message and Enter does not send it
 *   again. When it has gone, the box is empty, also when it went while another page was shown.
 * - Given Enter before New chat has the models, Send says that the message waits, and it goes once
 *   they are in. A model list that fails is asked for again.
 * - Given New chat pressed while its message is on its way, the same words can be sent again, and
 *   no draft of the first one stays in the sidebar.
 * - Given words typed after Enter, they are in the box of the conversation the message opens, with
 *   the caret behind them.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { composer, sentMessages } from "./home-send.mjs";
import { watchSocket } from "./api-socket.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const isTask = (call) => call.method === "POST" && /\/sessions\/[^/]+\/tasks$/.test(call.path);

const box = composer;
const row = (page, id) => page.locator(`button[data-session-id="${id}"]:visible`);
const said = (page, words) => sentMessages(page).filter({ hasText: new RegExp(`^${words}$`) });
const newChat = (page) => page.keyboard.press("ControlOrMeta+Alt+n");

/** New chat with `text` typed, once it knows its model and Agent. */
async function newChatReady(page, text) {
  await page.goto("/chat/new");
  await box(page).fill(text);
  await expect(page.getByRole("button", { name: /^claude-4-8.*, Choose model$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "General Agent, choose agent" })).toBeVisible();
}

/** Gives a Project the mock model, and `count` conversations; resolves their ids. */
async function fill(page, projectId, count) {
  const base = `/api/projects/${projectId}`;
  const model = { provider: "custom", modelId: "claude-4-8" };
  const saved = await page.request.put(`${base}/models`, {
    data: {
      defaultModel: model,
      models: [
        { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
      ],
    },
  });
  expect(saved.ok()).toBeTruthy();
  const ids = [];
  for (let i = 0; i < count; i += 1) {
    const made = await page.request.post(`${base}/agents/default_agent/sessions`, { data: model });
    const { sessionId } = (await made.json()).session;
    await page.request.patch(`/api/sessions/${sessionId}`, { data: { title: `Other ${i}` } });
    ids.push(sessionId);
  }
  return ids;
}

/** Signs `user` in, whose Project gets the mock model and `count` conversations. */
async function project(page, user, count) {
  await provisionAndLogin(page.request, user, "password123");
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get("/api/projects")).json();
  return { projectId: projects[0].projectId, ids: await fill(page, projects[0].projectId, count) };
}

/** Sends what the box holds; the server gets it only once `release` is called. */
async function sendHeld(page, frames) {
  const held = Promise.withResolvers();
  frames.slowDown(async (call) => (isTask(call) ? (await held.promise, 0) : 0));
  const posted = frames.nextCall(isTask);
  await page.keyboard.press("Enter");
  await posted;
  return held.resolve;
}

/** Picks the Project `to` in the switcher, whose button reads `from`; retried while it renders. */
async function switchProject(page, from, to) {
  const switcher = (name) =>
    page.locator('aside [data-sidebar="header"] button[aria-haspopup="menu"]').filter({
      hasText: name,
    });
  await expect(async () => {
    if (await switcher(to).isVisible()) return;
    const choice = page.getByRole("menuitemradio", { name: new RegExp(`^${to}`) });
    if (!(await choice.isVisible())) await switcher(from).click({ timeout: 2_000 });
    await choice.click({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

/** A message on its way from the first of two conversations, whose page was then taken down. */
async function takenDown(page, user) {
  const { projectId, ids } = await project(page, user, 2);
  await page.request.patch(`/api/projects/${projectId}`, { data: { name: "Alpha Project" } });
  const beta = { projectId: `${user}-beta`, name: "Beta Project" };
  expect((await page.request.post("/api/projects", { data: beta })).ok()).toBeTruthy();
  await fill(page, beta.projectId, 0);
  const frames = await watchSocket(page);
  await page.goto(`/chat/${ids[0]}`);
  await box(page).fill("alpha once");
  const release = await sendHeld(page, frames);
  await switchProject(page, "Alpha Project", "Beta Project");
  await expect(row(page, ids[0])).toHaveCount(0);
  await switchProject(page, "Beta Project", "Alpha Project");
  await row(page, ids[0]).click();
  await expect(page).toHaveURL(new RegExp(ids[0]));
  await expect(box(page)).toHaveValue("alpha once");
  return { frames, release, ids };
}

test("a message goes once when its page was taken down and opened again", async ({ page }) => {
  const { frames, release } = await takenDown(page, "sendonce");
  await box(page).press("Enter");
  release();
  await expect(said(page, "alpha once").first()).toBeVisible();
  expect(frames.calls.filter(isTask)).toHaveLength(1);
  await expect(box(page)).toHaveValue("");
});

test("a message that went while its page was hidden is not in the box any more", async ({
  page,
}) => {
  const { frames, release, ids } = await takenDown(page, "sendhidden");
  await row(page, ids[1]).click();
  await expect(page).toHaveURL(new RegExp(ids[1]));
  const taken = frames.nextAnswer(isTask);
  release();
  await taken;
  await row(page, ids[0]).click();
  await expect(said(page, "alpha once")).toHaveCount(1);
  await expect(box(page)).toHaveValue("");
});

/** New chat of a Project whose model list `answer` gives, call by call. */
async function newChatReadingModels(page, user, answer) {
  const { projectId } = await project(page, user, 0);
  const frames = await watchSocket(page);
  const path = `/api/projects/${projectId}/models`;
  const body = await (await page.request.get(path)).json();
  let asked = 0;
  frames.answer("GET", path, () => answer({ status: 200, body }, (asked += 1)));
  await page.goto("/chat/new");
  await box(page).fill("alpha once");
  await expect.poll(() => asked).toBeGreaterThan(0);
  return frames;
}
const waits = (page) => page.getByRole("button", { name: "Waiting to send" });

test("Enter before New chat has the models sends the message once they are in", async ({
  page,
}) => {
  const known = Promise.withResolvers();
  const frames = await newChatReadingModels(page, "sendearly", async (table) => {
    await known.promise;
    return table;
  });
  await box(page).press("Enter");
  await expect(waits(page)).toBeVisible();
  await expect(box(page)).toHaveValue("alpha once");
  known.resolve();
  await page.waitForURL(/\/chat\/session-/);
  await expect(said(page, "alpha once")).toHaveCount(1);
  expect(frames.calls.filter(isTask)).toHaveLength(1);
});

test("the models are asked for again when the list fails, and the message goes", async ({
  page,
}) => {
  const failure = { status: 500, body: { error: { code: "internal", message: "internal" } } };
  let well = false;
  const frames = await newChatReadingModels(page, "sendretry", async (table) =>
    well ? table : failure,
  );
  await box(page).press("Enter");
  await expect(waits(page)).toBeVisible();
  well = true;
  await page.waitForURL(/\/chat\/session-/, { timeout: 40_000 });
  expect(frames.calls.filter(isTask)).toHaveLength(1);
});

test("New chat pressed while a message goes leaves no draft of it, and takes the same words again", async ({
  page,
}) => {
  await project(page, "sendagain", 0);
  const frames = await watchSocket(page);
  await newChatReady(page, "alpha twice");
  const release = await sendHeld(page, frames);
  await newChat(page);
  await expect(box(page)).toHaveValue("");
  const draft = page.getByText("alpha twice", { exact: true }).filter({ visible: true });
  await expect(draft).toHaveCount(1);
  await box(page).fill("alpha twice");
  await box(page).press("Enter");
  release();
  await page.waitForURL(/\/chat\/session-/);
  await expect(said(page, "alpha twice")).toHaveCount(1);
  expect(frames.calls.filter(isTask)).toHaveLength(2);
  await expect(page.getByText("Drafts", { exact: true })).toHaveCount(0);
});

test("words typed after Enter are in the box of the conversation it opens", async ({ page }) => {
  await project(page, "sendmore", 0);
  const frames = await watchSocket(page);
  await newChatReady(page, "alpha once");
  const release = await sendHeld(page, frames);
  await page.keyboard.type(" and then beta");
  release();
  await page.waitForURL(/\/chat\/session-/);
  await expect(said(page, "alpha once")).toHaveCount(1);
  await expect(box(page)).toHaveValue("and then beta");
  await expect(box(page)).toBeFocused();
  await page.keyboard.type(" and gamma");
  await expect(box(page)).toHaveValue("and then beta and gamma");
});
