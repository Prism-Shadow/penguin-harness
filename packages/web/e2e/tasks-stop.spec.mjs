/**
 * The Task Manager stops what runs and keeps the conversation.
 *
 * - Given a conversation that is answering and one at rest, the page lists the first under what runs
 *   and has the other folded away. Stop cuts off the answer: the conversation goes to the idle ones,
 *   is not archived, and the page stays.
 * - Given a conversation at rest whose command still runs in the background, it stands under what
 *   runs, with the command. Stop ends the command, and the page then says that nothing runs.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };

async function setUp(page, user) {
  await provisionAndLogin(page.request, user, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const { projectId } = projects[0];
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200_000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  return async (title) => {
    const made = await page.request.post(
      `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
      { data: { ...MODEL, approvalMode: "allow-all" } },
    );
    const { sessionId } = (await made.json()).session;
    await page.request.patch(`${BASE}/api/sessions/${sessionId}`, { data: { title } });
    return sessionId;
  };
}

const read = async (page, id) =>
  (await (await page.request.get(`${BASE}/api/sessions/${id}`)).json()).session;
const run = (page, id, text) =>
  page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
    data: { input: [{ type: "text", text }] },
  });
const rowOf = (page, id) =>
  page.locator(`[data-testid="task-session-row"][data-session-id="${id}"]`);

test("Stop cuts off an answer and leaves the conversation among the idle ones", async ({
  page,
}) => {
  const conversation = await setUp(page, "tasksstop1");
  const asked = await conversation("Asked");
  const aside = await conversation("Aside");
  await run(page, asked, "slow text test");
  await page.goto("/tasks");
  await expect(rowOf(page, asked)).toBeVisible();
  await expect(rowOf(page, aside)).toHaveCount(0);

  await rowOf(page, asked).getByTestId("task-stop").click();
  await expect(rowOf(page, asked)).toHaveCount(0);
  await expect.poll(async () => (await read(page, asked)).status).toBe("idle");
  // Folded as it was: a list the person closed doesn't open by itself.
  await page.getByTestId("idle-sessions").click();
  await expect(rowOf(page, asked)).toBeVisible();
  await expect(rowOf(page, asked).getByTestId("task-stop")).toHaveCount(0);
  await expect(rowOf(page, aside)).toBeVisible();
  await expect(page).toHaveURL(/\/tasks$/);
});

test("Stop ends the command that a conversation at rest left running", async ({ page }) => {
  const conversation = await setUp(page, "tasksstop2");
  const served = await conversation("Served");
  await run(page, served, "background server test");
  await expect.poll(async () => (await read(page, served)).status).toBe("idle");
  await page.goto("/tasks");
  await expect(rowOf(page, served)).toContainText("sleep 600");
  await rowOf(page, served).getByTestId("task-stop").click();
  await expect(rowOf(page, served).getByTestId("task-stop")).toHaveCount(0);
  await expect(page.getByText("现在没有任务在运行。")).toBeVisible();
});
