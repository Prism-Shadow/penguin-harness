/**
 * A persistent goal (PRFC-0032) in a real browser against the real server and the shipped goal
 * plugin; the model is the shared mock ("persistent goal test" in mock-llm.mjs).
 *
 * - Given a persistent goal whose model starts a service and a long evaluation in the background
 *   and asks to rest, the goal line reads resting and names the evaluation, and after a reload it
 *   still does. The hints on what it waits for and on the state name the service as well.
 * - Given the goal at rest, the goal line's stop ends it as cancelled, with no further model
 *   request; a reload still says so, until the person writes again.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const OBJECTIVE = "persistent goal test: improve validation accuracy";

test.setTimeout(90_000);
test.use({ actionTimeout: 10_000 });

test("a persistent goal rests on its evaluation, survives a reload, and stops at rest", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "persistentgoal", "password123");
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
  const sess = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8", approvalMode: "allow-all" },
    })
  ).json();
  const sessionId = sess.session.sessionId;

  await page.goto(`${BASE}/chat/${sessionId}`);
  const ta = page.getByPlaceholder(/输入消息/);
  await ta.waitFor();
  await page.getByRole("button", { name: "更多输入方式" }).click();
  await page.getByRole("button", { name: /^目标模式 / }).click();
  await page.getByRole("button", { name: "预算不限" }).click();
  await page.getByRole("switch", { name: "持续" }).click();
  await page.locator("#goal-time-limit-input").fill("1h");
  await page.locator("#goal-time-limit-input").press("Enter");
  await expect(page.getByRole("button", { name: "预算不限，持续 1h" })).toBeVisible();
  await ta.fill(OBJECTIVE);
  await page.getByRole("button", { name: "发送" }).click();

  const line = page.locator(".ui-frame", { hasText: OBJECTIVE }).first();
  await expect(line.getByText("休眠中")).toBeVisible({ timeout: 30_000 });
  await expect(line.getByText("等待 sleep 120")).toBeVisible();
  await expect(line.getByText(/已用 .+ \/ 1h 00m/)).toBeVisible();

  await page.reload();
  const restored = page.locator(".ui-frame", { hasText: OBJECTIVE }).first();
  await expect(restored.getByText("休眠中")).toBeVisible({ timeout: 15_000 });
  await expect(restored.getByText("等待 sleep 120")).toBeVisible();

  const hint = page.getByText("等待 sleep 120 · sleep 180");
  for (const part of ["+1", "休眠中"]) {
    await restored.getByText(part).hover();
    await expect(hint).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(hint).toBeHidden();
  }

  const goal = await (await page.request.get(`${BASE}/api/sessions/${sessionId}/goal`)).json();
  expect(goal.goal).toMatchObject({
    status: "resting",
    persistent: { awaiting: ["sleep 180", "sleep 120"] },
  });

  await restored.getByRole("button", { name: "停止目标" }).click();
  await expect(restored.getByText("已取消")).toBeVisible();
  const after = await (await page.request.get(`${BASE}/api/sessions/${sessionId}/goal`)).json();
  expect(after.goal.status).toBe("cancelled");

  await page.reload();
  const ended = page.locator(".ui-frame", { hasText: OBJECTIVE }).first();
  await expect(ended.getByText("已取消")).toBeVisible({ timeout: 15_000 });
  await expect(ended.getByText(/已用 .+ \/ 1h 00m/)).toBeVisible();
  await page.getByPlaceholder(/输入消息/).fill("thanks");
  await page.getByRole("button", { name: "发送" }).click();
  await expect(ended.getByText("已取消")).toBeHidden();
});
