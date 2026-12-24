/**
 * Two windows of one signed-in browser: a window that is just opening takes the account's drafts
 * into the storage both share, and must leave alone what was typed in the other one meanwhile.
 *
 * - Given a draft open in one window, and a second window whose read of the account's drafts
 *   is still on its way, when more is typed in the first and the second window's answer then
 *   arrives, the longer text stays in the browser, reaches the account, and is there after a reload.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { watchSocket } from "./api-socket.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;

test("text typed while a second window opens survives a reload", async ({ page, context }) => {
  const { userId } = await provisionAndLogin(page.request, "twowindows", "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const { projectId } = projects[0];
  const model = { provider: "custom", modelId: "claude-4-8" };
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();

  // The first window: an older text, which the account has.
  const socket = await watchSocket(page);
  await page.goto(`${BASE}/chat`);
  const composer = page.getByPlaceholder(/输入消息/);
  const inBrowser = (key) => page.evaluate((k) => localStorage.getItem(k), key);
  const draft = `penguin.chatDraft.${userId}.${projectId}`;
  await composer.fill("older");
  await expect.poll(() => inBrowser(draft)).toContain("older");
  await expect.poll(() => inBrowser(`penguin.syncPending.${userId}`)).toBeNull();

  // The second window: the server has read the drafts, the answer has not arrived yet. One more
  // draft in it shows that the window took the answer, which it drops after a few seconds.
  const second = await context.newPage();
  let deliver;
  const delivered = new Promise((resolve) => (deliver = resolve));
  const secondSocket = await watchSocket(second);
  const read = new Promise((resolve) => {
    secondSocket.answer("GET", "/api/me/drafts", async () => {
      const res = await page.request.get(`${BASE}/api/me/drafts`);
      const { drafts } = await res.json();
      const response = { status: res.status(), body: { drafts: { ...drafts, "org:arrived": {} } } };
      resolve();
      await delivered;
      return response;
    });
  });
  await second.goto(`${BASE}/chat`, { waitUntil: "commit" });
  await read;

  const saved = socket.nextAnswer((c) => c.method === "PATCH" && c.path === "/api/me/drafts");
  await composer.fill("older, hello");
  await page.waitForFunction((k) => localStorage.getItem(k)?.includes("hello"), draft);
  deliver();
  await expect(second.getByPlaceholder(/输入消息/)).toBeVisible();
  expect(await inBrowser(`penguin.orgCreateDraft.${userId}.arrived`)).toBe("{}");

  expect(await inBrowser(draft)).toContain("older, hello");
  await saved;
  await page.reload();
  await expect(composer).toHaveValue("older, hello");
});
