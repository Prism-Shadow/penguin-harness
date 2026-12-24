/**
 * The Task Manager stops what runs and keeps the conversation.
 *
 * - Given a conversation that is answering and one at rest, the page lists the first under what runs
 *   and has the other folded away. Stop cuts off the answer: the conversation goes to the idle ones,
 *   is not archived, and the page stays.
 * - Given a conversation at rest whose command still runs in the background, it stands under what
 *   runs, with the command. Stop says that it ends the command, does, and the page then says that
 *   nothing runs. The conversation and its messages stay.
 * - Given a conversation that waits for an approval and whose reader had left it at its top, a click
 *   on its row opens it with the question and its answers in view.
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
  return async (title, approvalMode = "allow-all") => {
    const made = await page.request.post(
      `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
      { data: { ...MODEL, approvalMode } },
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
  // The conversation is where it was, with what was asked, and takes the next message.
  const { archived } = await read(page, asked);
  expect(archived ?? false).toBe(false);
  await page.goto(`/chat/${asked}`);
  await expect(page.getByText("slow text test").first()).toBeVisible();
});

test("Stop ends the command that a conversation at rest left running", async ({ page }) => {
  const conversation = await setUp(page, "tasksstop2");
  const served = await conversation("Served");
  await run(page, served, "background server test");
  await expect.poll(async () => (await read(page, served)).status).toBe("idle");
  await page.goto("/tasks");
  await expect(rowOf(page, served)).toContainText("sleep 600");
  await expect(rowOf(page, served).getByTestId("task-stop")).toHaveText("停止命令");
  await rowOf(page, served).getByTestId("task-stop").click();
  await expect(rowOf(page, served).getByTestId("task-stop")).toHaveCount(0);
  await expect(page.getByText("现在没有任务在运行。")).toBeVisible();
});

test("a row that waits for an approval opens the conversation at its question", async ({
  page,
}) => {
  const conversation = await setUp(page, "tasksstop3");
  const asks = await conversation("Asks", "always-ask");
  // Something to have scrolled up in: a few finished answers.
  for (const n of [0, 1, 2, 3, 4]) {
    expect((await run(page, asks, `still at rest test ${n}`)).ok()).toBeTruthy();
    await expect.poll(async () => (await read(page, asks)).status).toBe("idle");
  }
  // Within one page from here on: a reload would forget where the reader was.
  await page.goto("/tasks");
  await rowOf(page, asks).press("Enter");
  await expect(page).toHaveURL(new RegExp(`/chat/${asks}$`));
  const transcript = page.locator('[data-find-region="conversation"]');
  await expect(page.getByText("still at rest test 4")).toBeVisible();
  const box = await transcript.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(async () => {
    await page.mouse.wheel(0, -2000);
    expect(await transcript.evaluate((el) => el.scrollTop)).toBeLessThan(20);
  }).toPass();
  await run(page, asks, "please list the files");
  await expect.poll(async () => (await read(page, asks)).pendingApprovalCount).toBe(1);
  const allow = page.locator('[data-slot="confirmation-action"][data-decision="allow"]');
  await page.goBack();
  await expect(rowOf(page, asks)).toContainText("待审批");
  // Any other way back leads to where the reader was, with the question below the fold.
  await page.goForward();
  await expect(page.getByText("still at rest test 0")).toBeInViewport();
  await expect(allow).not.toBeInViewport();

  await page.goBack();
  await expect(rowOf(page, asks)).toContainText("待审批");
  await rowOf(page, asks).click();
  await expect(page).toHaveURL(new RegExp(`/chat/${asks}#question$`));
  await expect(allow).toBeInViewport({ ratio: 1 });
});
