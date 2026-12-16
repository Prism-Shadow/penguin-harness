/**
 * - A quota refusal (403) ends the run without an automatic retry.
 * - Repeated rate limits (429) share one countdown. Each retry-now click advances it,
 *   the clock ticks during a wait, and the answer arrives after the last skip.
 * - Stopping during backoff interrupts the run and frees the composer.
 * - A rejected credential (401) stays in history. Retry uses the held input and the
 *   current Project key, failing again until the user fixes it.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;

async function updateKey(page, projectId, apiKey) {
  const models = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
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
  await expect(models).toBeOK();
}

/** Provision a user with a configured mock model and one session; returns ids for later config updates. */
async function makeSession(page, userId, apiKey = "sk-mock") {
  await provisionAndLogin(page.request, userId, "password123");
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  await updateKey(page, projectId, apiKey);
  const sess = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8" },
    })
  ).json();
  return { sessionId: sess.session.sessionId, projectId };
}

async function trace(page, sessionId) {
  const res = await page.request.get(`${BASE}/api/sessions/${sessionId}/messages`);
  await expect(res).toBeOK();
  return (await res.json()).messages.map((message) => message.payload);
}

async function send(page, sessionId, text) {
  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).fill(text);
  await page.getByRole("button", { name: "发送", exact: true }).click();
}

test("a quota-403 ends the run without automatic retry", async ({ page }) => {
  const { sessionId } = await makeSession(page, "quotadenied");
  await send(page, sessionId, "quota denied test");
  await expect(page.getByText(/模型请求错误.*HTTP 403/)).toBeVisible();
  await expect(page.getByRole("button", { name: "重试", exact: true })).toBeEnabled();
  await expect(page.locator("[data-retry-phase]")).toHaveCount(0);
  const ends = (await trace(page, sessionId)).filter((m) => m.type === "request_end");
  expect(ends).toHaveLength(1);
  expect(ends[0]).toMatchObject({ status: "fatal", error_code: "denied" });
  expect(ends[0].error_message).toContain("insufficient_user_quota");
  expect(ends[0].retry_in_ms).toBeUndefined();
});

test("rate limits share a live countdown and 'retry now' skips the wait", async ({ page }) => {
  const { sessionId } = await makeSession(page, "quotauser");
  const socket = await watchSocket(page);
  await send(page, sessionId, "quota retry test");
  const ladder = page.locator("[data-retry-phase]");
  const retry = ladder.getByRole("button", { name: "立即重试" });
  for (let attempt = 2; attempt <= 6; attempt++) {
    await expect(ladder).toHaveCount(1);
    await expect(ladder).toContainText(new RegExp(`秒后发起第 ${attempt}/\\d+ 次请求.*HTTP 429`));
    if (attempt === 6) {
      const seconds = async () => Number(/(\d+) 秒后/.exec(await ladder.textContent())?.[1]);
      const first = await seconds();
      expect(first).toBeGreaterThan(1);
      await expect.poll(seconds).toBeLessThan(first);
    }
    // Check the server actually shortened the wait, even if a fast reply collapses the group.
    const skipped = socket.nextAnswer(
      (call) => call.path === `/api/sessions/${sessionId}/retry-now`,
    );
    await retry.click();
    expect((await skipped).body.skipped).toBe(true);
  }
  await expect(page.getByText("Quota recovered; the answer is 42.")).toBeVisible({ timeout: 1500 });
  await page.getByRole("button", { name: /运行完毕/ }).click();
  await expect(ladder).toHaveAttribute("data-retry-phase", "retried");
  await expect(ladder).toContainText(/已发起第 6\/\d+ 次请求/);
  await expect(page.getByText(/已中断/)).toHaveCount(0);
  await expect(page.getByPlaceholder(/输入消息/)).toBeEnabled();

  const records = await trace(page, sessionId);
  const failed = records.filter((m) => m.type === "request_end" && m.status === "retryable");
  expect(failed).toHaveLength(5);
  for (const [index, failure] of failed.entries()) {
    expect(failure.error_code).toBe("rate_limited");
    expect(failure.error_message).toContain("rate_limit_exceeded");
    expect(failure.retry_in_ms).toBeGreaterThan(failed[index - 1]?.retry_in_ms ?? 0);
  }
  expect(records.some((m) => m.type === "abort")).toBe(false);
});

test("stopping a retry interrupts backoff and frees the composer", async ({ page }) => {
  const { sessionId } = await makeSession(page, "giveupuser");
  await send(page, sessionId, "quota giveup test");
  await page.getByRole("button", { name: "放弃重试" }).click();
  await expect(page.getByText(/已中断.*重试等待中被中断/)).toBeVisible();
  await expect(page.locator("[data-retry-phase]")).toHaveAttribute("data-retry-phase", "gaveUp");
  await expect(page.getByPlaceholder(/输入消息/)).toBeEnabled();
  const records = await trace(page, sessionId);
  expect(records.find((m) => m.type === "abort")).toMatchObject({
    error_code: "backoff_interrupted",
  });
});

test("after a 401, Retry reuses the unfinished input and picks up a corrected key", async ({
  page,
}) => {
  const { sessionId, projectId } = await makeSession(page, "authuser", "sk-auth-bad");
  await send(page, sessionId, "auth dead test");
  const failure = page.getByText(/模型请求错误.*凭据被拒绝.*HTTP 401/);
  const retry = page.getByRole("button", { name: "重试", exact: true });
  const input = page.getByPlaceholder(/输入消息/);
  await expect(failure).toBeVisible();
  await expect(input).toBeEnabled();
  await page.locator("[data-failure-details]").click();
  const details = page.getByRole("dialog", { name: "请求失败详情" });
  await expect(details).toContainText("invalid x-api-key");
  await expect(details).not.toContainText("sk-auth-bad");
  await page.keyboard.press("Escape");

  // Reload replays the failure. Trying again on the same key fails again and offers Retry.
  await page.reload();
  await expect(failure).toBeVisible();
  await retry.click();
  await expect(failure).toHaveCount(2);
  await expect(retry).toHaveCount(1);
  const records = await trace(page, sessionId);
  const ends = records.filter((m) => m.type === "request_end");
  expect(ends).toHaveLength(2);
  for (const end of ends) {
    expect(end).toMatchObject({ status: "fatal", error_code: "auth" });
    expect(end.error_message).toContain("invalid x-api-key");
  }
  expect(records.some((m) => m.type === "abort")).toBe(false);

  // Correct the credentials on the existing model without reloading the conversation.
  await updateKey(page, projectId, "sk-auth-good");
  await retry.click();
  const reply = page.getByText("Auth restored; hello again.");
  await expect(reply).toBeVisible();
  await page.reload();
  await expect(reply).toBeVisible();
  await expect(page.getByText("auth dead test", { exact: true })).toHaveCount(1);
  await expect(retry).toHaveCount(0);
  await expect(input).toBeEnabled();
});
