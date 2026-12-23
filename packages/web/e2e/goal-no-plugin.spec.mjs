/**
 * Goal mode on an Agent without the goal plugin, in a real browser against the real server.
 *
 * - Given the plugin check cannot be read (so nothing holds Send) and the sidebar's list
 *   answers slowly, when a goal is sent from the new-chat page, the server refuses its first
 *   Task and the Session created for it is deleted: no row is left in the sidebar, even once
 *   the list answer that read the Session lands, and the draft is kept.
 * - Given the check can be read, engaging goal mode shows the plugin notice and holds Send,
 *   creating nothing; installing from the notice releases Send, and sending opens the new
 *   conversation.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const OBJECTIVE = "Write hello.txt containing hello";

test.setTimeout(60_000);
test.use({ actionTimeout: 10_000 });

const isListFetch = (call) => call.path.endsWith("/sessions/batch");
const isCreate = (call) => call.method === "POST" && /\/agents\/[^/]+\/sessions$/.test(call.path);

/** Engages goal mode from the composer's "+" menu. */
async function engageGoal(page) {
  await page.getByRole("button", { name: "更多输入方式" }).click();
  await page.getByRole("button", { name: /^目标模式 / }).click();
}

test("goal mode without its plugin leaves no row behind, and installs from the composer", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "goalnoplugin", "password123");
  const projectId = (await (await page.request.get(`${BASE}/api/projects`)).json()).projects[0]
    .projectId;
  const models = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey: "sk-mock",
          baseUrl: MOCK,
          contextWindow: 200000,
        },
      ],
    },
  });
  expect(models.ok(), await models.text()).toBeTruthy();
  const stripped = await page.request.delete(
    `${BASE}/api/projects/${projectId}/agents/default_agent/hooks/goal`,
  );
  expect(stripped.status()).toBe(204);

  const socket = await watchSocket(page);
  const creates = () => socket.calls.filter(isCreate).length;

  // —— The server's refusal: the check is unreadable, so the goal goes out and is refused.
  const readable = socket.answer("GET", `/api/projects/${projectId}/agents/default_agent/plugins`, {
    status: 500,
    body: { error: { code: "internal", message: "unreadable" } },
  });
  await page.goto("/chat/new");
  const input = page.getByPlaceholder(/输入消息/);
  await expect(input).toBeVisible();
  await engageGoal(page);
  await input.fill(OBJECTIVE);
  // The list the new Session's announcement reloads is read while the Session exists, and
  // reaches the page only after it was deleted. The list read after the delete, which would put
  // things right by itself, is held longer.
  const refused = socket.nextAnswer((c) => c.method === "POST" && c.path.endsWith("/tasks"));
  const deleting = socket.nextCall((c) => c.method === "DELETE");
  const deleted = socket.nextAnswer((c) => c.method === "DELETE");
  const stale = Promise.withResolvers();
  const fresh = Promise.withResolvers();
  const held = [];
  socket.delayAnswers((call, answer) => {
    if (!isListFetch(call) || creates() === 0) return undefined;
    const list = JSON.stringify(answer.body);
    held.push(list);
    return list.includes("session-") ? stale.promise : fresh.promise;
  });
  await input.press("Enter");
  expect((await refused).status).toBe(409);
  expect((await deleted).status).toBe(204);
  const gone = (await deleting).path.split("/").pop();
  expect(
    held.some((list) => list.includes(gone)),
    "a list naming the deleted Session is still on its way",
  ).toBe(true);
  const sidebar = page.locator("aside");
  await expect(sidebar.getByText("新对话", { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText("临时工作区", { exact: true })).toHaveCount(0);
  await expect(input).toHaveValue(OBJECTIVE);
  expect(creates()).toBe(1);
  readable();

  // —— The composer's check: engaged again, the plugin is found missing before anything is sent.
  await page.getByRole("button", { name: "退出目标模式" }).click();
  await engageGoal(page);
  const notice = page.getByText("目标模式需要 goal 插件：安装到此 Agent 后即可发起目标。");
  await expect(notice).toBeVisible();
  const send = page.getByRole("button", { name: "发送", exact: true });
  await expect(send).toBeDisabled();
  await input.press("Enter");
  expect(creates()).toBe(1);

  // Now the held list lands, and brings no row back.
  stale.resolve();
  await stale.promise; // passed on to the page
  await page.evaluate(
    () => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))),
  );
  await expect(sidebar.getByText("新对话", { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText("临时工作区", { exact: true })).toHaveCount(0);
  fresh.resolve();

  await page.getByRole("button", { name: "安装到此 Agent" }).click();
  await expect(notice).toHaveCount(0);
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page).toHaveURL(/\/chat\/session-/);
  expect(creates()).toBe(2);
  // The goal now loops against the mock model: stop it so it does not outlive the test.
  const sessionId = new URL(page.url()).pathname.split("/").pop();
  await page.request.post(`${BASE}/api/sessions/${sessionId}/abort`);
});
