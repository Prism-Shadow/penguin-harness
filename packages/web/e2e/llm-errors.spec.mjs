/**
 * LLM request-failure recovery:
 *
 * - Given a provider that rate-limits (429, retryable) twice and then answers, the conversation
 *   keeps one retry line that moves through the attempts; the wait before the third attempt
 *   counts down live, and "retry now" skips the rest of it: the turn completes without an abort.
 * - Given a provider that never stops rate-limiting, "stop retrying" during a wait ends the turn
 *   and leaves the composer usable.
 * - Given a provider that refuses the credentials (401, fatal), the run ends at once on a line
 *   that names the cause, without a retry; the composer stays usable. Retry with the same key
 *   fails the same way; once the Project's model has a good key, Retry in the same conversation
 *   completes, and a reload shows the finished conversation.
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

const retryLine = (page) => page.locator("[data-retry-phase]");
const composer = (page) => page.getByPlaceholder(/输入消息/);

async function send(page, text) {
  await composer(page).fill(text);
  await page.getByRole("button", { name: "发送", exact: true }).click();
}

/** The Session's model requests that ended, as the Trace has them. */
async function requestEnds(page, sessionId) {
  const { messages } = await (
    await page.request.get(`${BASE}/api/sessions/${sessionId}/messages`)
  ).json();
  return messages.filter((m) => m.payload.type === "request_end").map((m) => m.payload);
}

test("a rate-limited request retries with a live countdown; 'retry now' skips the wait and the turn completes", async ({
  page,
}) => {
  const { sessionId } = await makeSession(page, "ratelimituser");
  await page.goto(`${BASE}/chat/${sessionId}`);
  await send(page, "rate limit retry test");

  // The 4s wait before the third attempt: whole seconds, ticking down, on the one line the
  // ladder keeps.
  const countdown = retryLine(page).getByText(/\d+ 秒后发起第 3\/10 次请求.*HTTP 429/);
  await expect(countdown).toBeVisible({ timeout: 20000 });
  await expect(retryLine(page)).toHaveCount(1);
  const seconds = async () =>
    Number(/(\d+) 秒后/.exec(await countdown.textContent({ timeout: 500 }))[1]);
  const first = await seconds();
  await expect.poll(seconds, { intervals: [200] }).toBeLessThan(first);

  await page.getByRole("button", { name: "立即重试" }).click();
  await expect(page.getByText("The limit has passed; the answer is 42.")).toBeVisible();

  // The run recovered: no abort, and the composer stays usable.
  await expect(page.getByText(/已中断/)).toHaveCount(0);
  await expect(composer(page)).toBeEnabled();

  // The Trace has both rejections with the provider's words and the wait each announced, and the
  // third request started before the announced 4s had passed: "retry now" skipped the rest.
  const ends = await requestEnds(page, sessionId);
  const rejected = ends.filter((e) => e.status === "retryable");
  expect(rejected.map((e) => e.retry_in_ms)).toEqual([2000, 4000]);
  for (const e of rejected) expect(e.error_message).toContain("slow down, please");
  expect(ends.at(-1).status).toBe("completed");
  const { messages } = await (
    await page.request.get(`${BASE}/api/sessions/${sessionId}/messages`)
  ).json();
  const at = (m) => Date.parse(m.timestamp);
  const lastRejection = messages.findLast((m) => m.payload.status === "retryable");
  const nextRequest = messages
    .slice(messages.indexOf(lastRejection))
    .find((m) => m.payload.type === "request_begin");
  expect(at(nextRequest) - at(lastRejection)).toBeLessThan(4000);
});

test("'stop retrying' on the countdown ends the turn and the composer is usable again", async ({
  page,
}) => {
  const { sessionId } = await makeSession(page, "giveupuser");
  await page.goto(`${BASE}/chat/${sessionId}`);
  await send(page, "rate limit giveup test");

  await page.getByRole("button", { name: "放弃重试" }).click({ timeout: 20000 });

  // The stop lands mid-wait: the ladder's line becomes the run's failure, nothing waits or
  // retries any more, and the composer is usable again.
  await expect(retryLine(page)).toHaveAttribute("data-retry-phase", "gaveUp");
  await expect(retryLine(page)).toContainText("[请求失败]");
  await expect(page.getByRole("button", { name: "放弃重试" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);
  await expect(composer(page)).toBeEnabled();
});

test("a 401 ends the run on a line that names the cause; a new key and Retry finish the conversation", async ({
  page,
}) => {
  // The mock rejects the provisioned key (`sk-auth-bad`) with a 401 and accepts any other.
  const { sessionId, projectId } = await makeSession(page, "authuser", "sk-auth-bad");
  await page.goto(`${BASE}/chat/${sessionId}`);
  await send(page, "auth dead test");

  const refused = page.getByText(/\[错误\]：模型请求错误（.*HTTP 401）/);
  await expect(refused).toBeVisible();
  await expect(retryLine(page)).toHaveCount(0);
  await expect(composer(page)).toBeEnabled();
  const ends = await requestEnds(page, sessionId);
  expect(ends).toHaveLength(1);
  expect(ends[0]).toMatchObject({ status: "fatal", error_code: "auth" });
  expect(ends[0].error_message).toContain("invalid x-api-key");

  // Reload: the failure and its way out are still there. Retrying with the key unchanged is
  // refused again.
  await page.reload();
  await expect(refused).toBeVisible();
  const retry = page.getByRole("button", { name: "重试", exact: true });
  await retry.click();
  await expect.poll(async () => (await requestEnds(page, sessionId)).length).toBe(2);
  await expect(refused.last()).toBeVisible();
  await expect(retry).toBeVisible();

  // The Project's model gets a good key (as the Models page saves it): Retry continues the same
  // conversation on it, without a reload.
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
  const answer = page.getByText("Auth restored; hello again.");
  await expect(answer).toBeVisible();
  await expect(retry).toHaveCount(0);

  await page.reload();
  await expect(answer).toBeVisible();
  await expect(retry).toHaveCount(0);
  await expect(composer(page)).toBeEnabled();
});
