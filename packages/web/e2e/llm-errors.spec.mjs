/**
 * LLM request-failure recovery:
 *
 * 1. A provider out of quota for now (429 insufficient_user_quota) is retried: the mock rejects
 *    the first two requests, and the engine reconnects on its ladder (2 s, then 4 s). One line
 *    follows the whole ladder; its wait is a live countdown whose seconds tick DOWN, and
 *    "retry now" (立即重试) skips the rest of it. The third request answers and the turn
 *    completes normally — no abort.
 * 2. Give-up: a conversation whose quota rejections never stop — 放弃重试 beside the countdown
 *    ends the run there, says why, and the composer is immediately usable again.
 * 3. An authentication failure (401 invalid_api_key) is never retried: the run ends at once on
 *    its error line, which says why and offers Retry. The composer stays usable — the model
 *    reference is fixed at creation, its key comes from the current Project config — so once
 *    the key is corrected, Retry sends the same turn again and the conversation goes on.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;

/** Provision a user with a configured mock model and one session; returns ids for later config updates. */
async function makeSession(page, userId, apiKey = "sk-mock") {
  await provisionAndLogin(page.request, userId, "password123");
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey,
          baseUrl: MOCK,
          contextWindow: 200000,
        },
      ],
    },
  });
  const sess = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8" },
    })
  ).json();
  return { sessionId: sess.session.sessionId, projectId };
}

/** The one line that follows a request's retry ladder. */
const ladder = (page) =>
  page
    .locator("main")
    .getByRole("status")
    .filter({ hasText: /^\[(重试中|已重试|请求失败)\]/ });

test("a rate-limited request retries with a live countdown; 'retry now' skips the wait and the turn completes", async ({
  page,
}) => {
  const { sessionId } = await makeSession(page, "quotauser");

  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).fill("quota retry test");
  await page.getByRole("button", { name: "发送" }).click();

  // The second wait, 4 s: a live countdown (whole seconds, ticking down), with the cause.
  const line = ladder(page);
  const waiting = /^\[重试中\]：(\d+) 秒后发起第 3\/\d+ 次请求（.*HTTP 429）/;
  await expect(line).toHaveText(waiting);
  // One line for the whole ladder, advancing through the ordinals rather than stacking.
  await expect(line).toHaveCount(1);
  const secondsLeft = async () => Number(waiting.exec(await line.textContent())?.[1]);
  const first = await secondsLeft();
  await expect.poll(secondsLeft, { intervals: [200] }).toBeLessThan(first);

  // "Retry now" skips the remaining wait: the next request goes out before the clock would
  // have sent it.
  const retriedAt = Date.now();
  await page.getByRole("button", { name: "立即重试" }).click();
  await expect(page.getByText("Quota recovered; the answer is 42.")).toBeVisible();
  const waited = Date.now() - retriedAt;

  // No stop: the run recovered, the line stays as its record, the composer stays usable.
  await page.getByRole("button", { name: /^运行完毕/ }).click();
  await expect(line).toHaveText(/^\[已重试\]：已发起第 3\/\d+ 次请求（.*HTTP 429）/);
  await expect(page.getByText(/\[(已中断|错误|请求失败)\]/)).toHaveCount(0);
  await expect(page.getByPlaceholder(/输入消息/)).toBeEnabled();

  // Trace: both rejections are recorded as retryable request ends that carry the provider's
  // own words (the Cost center's errors panel reads them from here) and the announced wait;
  // no abort event.
  const { messages } = await (
    await page.request.get(`${BASE}/api/sessions/${sessionId}/messages`)
  ).json();
  const rejected = messages.filter(
    (m) => m.payload.type === "request_end" && m.payload.status === "retryable",
  );
  expect(rejected).toHaveLength(2);
  for (const m of rejected) expect(m.payload.error_message).toContain("no active subscription");
  expect(waited).toBeLessThan(rejected[1].payload.retry_in_ms / 2);
  expect(messages.some((m) => m.payload.type === "abort")).toBe(false);
});

test("'stop retrying' on the countdown ends the run there and the composer is usable again", async ({
  page,
}) => {
  const { sessionId } = await makeSession(page, "giveupuser");

  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).fill("quota giveup test");
  await page.getByRole("button", { name: "发送" }).click();

  // The mock rejects every request, so only the press ends this run.
  await page.getByRole("button", { name: "放弃重试" }).click();
  await expect(ladder(page)).toHaveText(/^\[请求失败\]：.*HTTP 429/);
  await expect(page.getByRole("button", { name: "放弃重试" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);
  await page.getByPlaceholder(/输入消息/).fill("still usable");
  await expect(page.getByRole("button", { name: "发送" })).toBeEnabled();
});

test("an auth-401 ends the run at once, and Retry goes through once the key is corrected", async ({
  page,
}) => {
  // The mock rejects the provisioned key (`sk-auth-bad`) with a 401 and accepts any other.
  const { sessionId, projectId } = await makeSession(page, "authuser", "sk-auth-bad");
  const failed = page.getByText(/\[错误\]：模型请求错误（.*HTTP 401）/);
  const input = page.getByPlaceholder(/输入消息/);
  const retry = page.locator("main").getByRole("button", { name: "重试", exact: true });

  await page.goto(`${BASE}/chat/${sessionId}`);
  await input.fill("auth dead test");
  await page.getByRole("button", { name: "发送" }).click();
  await expect(failed).toBeVisible();
  await expect(retry).toBeVisible();
  await expect(input).toBeEnabled();

  // Trace: the credentials failure is the request's own terminal status, with the provider's
  // words; it was not retried.
  const { messages } = await (
    await page.request.get(`${BASE}/api/sessions/${sessionId}/messages`)
  ).json();
  const ends = messages.filter((m) => m.payload.type === "request_end");
  expect(ends).toHaveLength(1);
  expect(ends[0].payload).toMatchObject({ status: "fatal", error_code: "auth" });
  expect(ends[0].payload.error_message).toContain("invalid x-api-key");

  // A reload rebuilds the same end from the Trace. The key is still wrong, so Retry fails the
  // same way.
  await page.reload();
  await expect(failed).toBeVisible();
  await retry.click();
  await expect(failed).toHaveCount(2);

  // With the key corrected (as the Models page does), Retry sends the turn on the new key, in
  // the same conversation.
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey: "sk-auth-good",
          baseUrl: MOCK,
          contextWindow: 200000,
        },
      ],
    },
  });
  expect(put.status()).toBe(200);
  await retry.click();
  await expect(page.getByText("Auth restored; hello again.")).toBeVisible();
  await expect(retry).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/chat/${sessionId}$`));
});
