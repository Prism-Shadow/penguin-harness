/**
 * A conversation whose newest messages can't be read again (one line over it says so) still shows
 * what comes from now on: the transcript on screen goes on, and gives way to the one read later.
 *
 * - Given that line, when a message is sent, then it stands at the end at once and its answer below
 *   it, and both are there once when the messages could be read.
 * - Given that line, when the Agent asks for approval, then the question can be answered; answered
 *   on another device, it goes.
 * - Given an open question, when the messages have to be read again and can't be, then it stays and
 *   its answer counts.
 */
import { test, expect } from "@playwright/test";
import { answer } from "./approvals.mjs";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const REFUSED = { status: 500, body: { error: { code: "internal", message: "out of order" } } };
const line = (page) => page.locator("[data-history-unread]");
const allow = (page) => page.getByRole("button", { name: "仅本次允许", exact: true });
const box = (page) => page.getByPlaceholder(/输入消息|留言/);
const transcript = (page) => page.locator('[data-find-region="conversation"]');
const sentMessages = (page) => transcript(page).getByText(/^the (first|second) message$/);
const replies = (page) => transcript(page).getByText("Command finished");

async function say(page, words) {
  await box(page).fill(words);
  await box(page).press("Enter");
}
const atRest = (page) =>
  expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);

/** A conversation on screen, and what makes its messages unreadable. */
async function conversation(page, name, approvalMode) {
  await provisionAndLogin(page.request, `${name}${Date.now().toString(36)}`, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const model = { provider: "custom", modelId: "claude-4-8" };
  const mock = { apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 };
  const put = await page.request.put(`${project}/models`, {
    data: { defaultModel: model, models: [{ ...model, ...mock }] },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const created = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { ...model, approvalMode },
  });
  const { session } = await created.json();
  const socket = await watchSocket(page);
  await page.goto(`${BASE}/chat/${session.sessionId}`);
  await say(page, "the first message");
  /** Every read of the messages fails from now on, also the one asked for here. */
  const unread = async () => {
    const works = socket.answer("GET", /\/sessions\/[^/]+\/history(\?|$)/, REFUSED);
    const stream = socket.calls.find((call) => /\/sessions\/[^/]+\/stream$/.test(call.path)).path;
    // As the server says it when a full disk took the records after all.
    socket.emit(stream, "server_event", { type: "resync_required", filled: true });
    await expect(line(page)).toBeVisible();
    return async () => {
      works();
      // The page also reads again by itself, and may be first: then there is no button to press.
      const retry = line(page).getByRole("button", { name: "重试" });
      await retry.click({ timeout: 5_000 }).catch(() => undefined);
      await expect(line(page)).toHaveCount(0);
    };
  };
  return { unread, api: `/api/sessions/${session.sessionId}` };
}

test("a message sent meanwhile stands at the end at once, and once", async ({ page }) => {
  const { unread } = await conversation(page, "unreadsent", "allow-all");
  await expect(replies(page)).toHaveCount(1);
  await atRest(page);
  const read = await unread();
  await say(page, "the second message");
  await expect(box(page)).toHaveValue("");
  await expect(sentMessages(page)).toHaveText(["the first message", "the second message"]);
  await expect(sentMessages(page).last()).toBeInViewport();
  await expect(replies(page)).toHaveCount(2);
  await atRest(page);
  await expect(line(page)).toBeVisible();
  await read();
  await expect(sentMessages(page)).toHaveText(["the first message", "the second message"]);
  await expect(replies(page)).toHaveCount(2);
});

test("a question asked meanwhile can be answered, here or elsewhere", async ({ page }) => {
  const { unread, api } = await conversation(page, "unreadasked", "always-ask");
  await answer(allow(page));
  await expect(replies(page)).toHaveCount(1);
  await atRest(page);
  const read = await unread();
  await say(page, "run it once more");
  await expect(allow(page)).toBeVisible();
  // Another device gives the answer.
  const { approvals } = await (await page.request.get(`${api}/approvals`)).json();
  expect(approvals).toHaveLength(1);
  const { id, tool_call: call } = approvals[0];
  const given = await page.request.post(`${api}/approvals/${call.tool_call_id}`, {
    data: { decision: "allow", id },
  });
  expect(given.ok()).toBe(true);
  await expect(allow(page)).toHaveCount(0);
  await expect(replies(page)).toHaveCount(2);
  await read();
  await expect(allow(page)).toHaveCount(0);
  await expect(replies(page)).toHaveCount(2);
});

test("an open question stays, and its answer counts", async ({ page }) => {
  const { unread } = await conversation(page, "unreadopen", "always-ask");
  await expect(allow(page)).toBeVisible();
  const read = await unread();
  await expect(allow(page)).toBeVisible();
  await read();
  await expect(allow(page)).toBeVisible();
  await answer(allow(page));
  await expect(replies(page)).toHaveCount(1);
  await atRest(page);
});
