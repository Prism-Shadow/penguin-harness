/**
 * A message goes once, however far the person goes while it is on its way.
 *
 * - Given it was sent from a conversation, which is opened again after so many others that its page
 *   had been taken down meanwhile, the composer shows it and Send waits; when it has gone, it is in
 *   the conversation once and the box is empty.
 * - Given the first message of New chat, the same.
 * - Given Enter before New chat has the models, the message goes once they are in.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { watchSocket } from "./api-socket.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

/** More conversations than the page keeps at once. */
const MANY = 12;
const isTask = (call) => call.method === "POST" && /\/sessions\/[^/]+\/tasks$/.test(call.path);
const isModels = (call) => call.method === "GET" && /\/projects\/[^/]+\/models$/.test(call.path);

const box = (page) => page.locator('[data-slot="composer"] textarea').filter({ visible: true });
const sendButton = (page) =>
  page.getByRole("button", { name: "Send", exact: true }).filter({ visible: true });
const row = (page, id) => page.locator(`button[data-session-id="${id}"]:visible`);
const said = (page, words) => page.locator(".bg-accent-tint p").getByText(words, { exact: true });

/** A Project with a mock model and `count` conversations; resolves their ids. */
async function project(page, user, count) {
  await provisionAndLogin(page.request, user, "password123");
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get("/api/projects")).json();
  const base = `/api/projects/${projects[0].projectId}`;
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

/** Opens every conversation of `ids` from the sidebar, one after the other; it folds a long list. */
async function visit(page, ids) {
  await page.getByRole("button", { name: /^Show \d+ more chats?$/ }).click();
  for (const id of ids) {
    await row(page, id).click();
    await expect(page).toHaveURL(new RegExp(id));
    await expect(box(page)).toBeEditable();
  }
}

test("a message in a conversation goes once", async ({ page }) => {
  const [first, ...others] = await project(page, "sendonce", MANY + 1);
  const frames = await watchSocket(page);
  await page.goto(`/chat/${first}`);
  await box(page).fill("alpha once");
  const held = Promise.withResolvers();
  frames.slowDown(async (call) => (isTask(call) ? (await held.promise, 0) : 0));
  const posted = frames.nextCall(isTask);
  await page.keyboard.press("Enter");
  await posted;
  await visit(page, others);
  await row(page, first).click();
  await expect(box(page)).toHaveValue("alpha once");
  await expect(sendButton(page)).toBeDisabled();
  await box(page).press("Enter");
  held.resolve();
  await expect(box(page)).toHaveValue("");
  await expect(said(page, "alpha once")).toHaveCount(1);
  expect(frames.calls.filter(isTask)).toHaveLength(1);
});

test("the first message of a new chat goes once", async ({ page }) => {
  const others = await project(page, "sendoncenew", MANY);
  const frames = await watchSocket(page);
  await page.goto("/chat/new");
  await box(page).fill("alpha once");
  await expect(sendButton(page)).toBeEnabled();
  const held = Promise.withResolvers();
  frames.slowDown(async (call) => (isTask(call) ? (await held.promise, 0) : 0));
  const posted = frames.nextCall(isTask);
  await page.keyboard.press("Enter");
  await posted;
  await visit(page, others);
  await page.keyboard.press("ControlOrMeta+Alt+n");
  await expect(page).toHaveURL(/\/chat\/new/);
  await expect(box(page)).toHaveValue("alpha once");
  await expect(sendButton(page)).toBeDisabled();
  await box(page).press("Enter");
  held.resolve();
  await expect(box(page)).toHaveValue("");
  expect(frames.calls.filter(isTask)).toHaveLength(1);
});

test("Enter before New chat has the models sends the message once they are in", async ({
  page,
}) => {
  await project(page, "sendearly", 0);
  const frames = await watchSocket(page);
  const known = Promise.withResolvers();
  frames.slowDown(async (call) => (isModels(call) ? (await known.promise, 0) : 0));
  await page.goto("/chat/new");
  await box(page).fill("alpha once");
  await expect(sendButton(page)).toBeEnabled();
  await box(page).press("Enter");
  await expect(sendButton(page)).toBeDisabled();
  known.resolve();
  await page.waitForURL(/\/chat\/session-/);
  await expect(said(page, "alpha once")).toHaveCount(1);
  expect(frames.calls.filter(isTask)).toHaveLength(1);
});
