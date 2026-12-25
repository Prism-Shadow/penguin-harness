/**
 * What a conversation does when the provider refuses or fails a request:
 *
 * 1. An overloaded provider (503) is asked again after 2 s, then 4 s (backoff.ts): the mock fails
 *    the first two requests, so the second wait is long enough to be seen. One line says what
 *    happened and counts the seconds down; "retry now" (立即重试) skips the rest of the wait, and
 *    the turn completes without an abort.
 * 2. Giving up (放弃重试) in a wait ends the turn, and the message box is usable at once.
 * 3. A key the provider refuses (401) is not sent again by itself: the line names the cause, and
 *    its first button leads to the Models page. A Retry with the same key is refused again. Once
 *    the key is another one, Retry goes on with the same message, and the answer stays after a
 *    reload.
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

/** The line of the request that is being tried, or was tried last. */
const ladder = (page) => page.locator("[data-pane] [data-retry-phase]");
const send = async (page, text) => {
  await page.locator('[data-pane] [data-slot="composer"] textarea').fill(text);
  await page.getByRole("button", { name: "发送" }).click();
};
const messagesOf = async (page, sessionId) =>
  (await (await page.request.get(`${BASE}/api/sessions/${sessionId}/messages`)).json()).messages;

test("an overloaded provider is asked again after a countdown; 'retry now' skips the wait and the turn completes", async ({
  page,
}) => {
  const { sessionId } = await makeSession(page, "overloaduser");
  await page.goto(`${BASE}/chat/${sessionId}`);
  await send(page, "overload retry test");

  // One line for all attempts, which moves on through them.
  const third = ladder(page).filter({ hasText: /第 3 次尝试将在 \d+ 秒后开始/ });
  await expect(third).toBeVisible({ timeout: 20000 });
  await expect(ladder(page)).toHaveCount(1);
  await expect(ladder(page)).toContainText("暂时出了问题");
  const seconds = async () => {
    const text = await third.textContent({ timeout: 500 }).catch(() => "");
    return Number(/将在 (\d+) 秒后开始/.exec(text)?.[1] ?? NaN);
  };
  const first = await seconds();
  expect(first).toBeGreaterThan(1);
  await expect.poll(seconds, "it counts down").toBeLessThan(first);

  await page.getByRole("button", { name: "立即重试" }).click();
  const pressed = Date.now();
  await expect(page.getByText("Service is back; the answer is 42.")).toBeVisible();
  await expect(page.getByText(/已中断/)).toHaveCount(0);
  await expect(page.getByPlaceholder(/输入消息/)).toBeEnabled();

  // The Trace has both failures with what the provider said and the wait each announced.
  const messages = await messagesOf(page, sessionId);
  const failed = messages.filter(
    (m) => m.payload.type === "request_end" && m.payload.status !== "completed",
  );
  expect(failed.map((m) => m.payload.retry_in_ms)).toEqual([2000, 4000]);
  for (const m of failed) expect(m.payload.error_message).toContain("too busy right now");
  expect(messages.some((m) => m.payload.type === "abort")).toBe(false);
  // And the skip was one: the third request went out with the press, not when the 4 s were over.
  const times = (type) =>
    messages.filter((m) => m.payload.type === type).map((m) => Date.parse(m.timestamp));
  const [begins, ends] = [times("request_begin"), times("request_end")];
  expect(begins).toHaveLength(3);
  expect(begins[2] - ends[1], "ms until the third request").toBeLessThan(4000);
  expect(begins[2] - pressed, "ms from the press to it").toBeLessThan(1000);
});

test("giving up in a wait ends the turn, and the message box is usable again", async ({ page }) => {
  const { sessionId } = await makeSession(page, "giveupuser");
  await page.goto(`${BASE}/chat/${sessionId}`);
  await send(page, "overload giveup test");
  await page.getByRole("button", { name: "放弃重试" }).click();

  await expect(page.getByText("已中断：在等待重试时停止")).toBeVisible();
  await expect(ladder(page)).toHaveAttribute("data-retry-phase", "gaveUp");
  await expect(page.getByRole("button", { name: "放弃重试" })).toHaveCount(0);
  await expect(page.getByPlaceholder(/输入消息/)).toBeEnabled();
});

test("a refused key names the way to another one, and Retry goes on once there is one", async ({
  page,
}) => {
  // The mock refuses this key with a 401 and takes any other.
  const { sessionId, projectId } = await makeSession(page, "authuser", "sk-auth-bad");
  await page.goto(`${BASE}/chat/${sessionId}`);
  await send(page, "auth dead test");

  const refused = page
    .locator('[data-pane] [data-slot="notice-line"]')
    .filter({ hasText: "模型服务不接受这个 API key" });
  const retry = refused.getByRole("button", { name: "重试", exact: true });
  const newKey = refused.getByRole("button", { name: "更换 key" });
  await expect(refused).toHaveCount(1);
  await expect(refused).toContainText("换一个可用的 key，再重试。");
  // Nothing is tried again by itself, and the box takes the next message.
  await expect(ladder(page)).toHaveCount(0);
  await expect(page.getByPlaceholder(/输入消息/)).toBeEnabled();
  const ends = (await messagesOf(page, sessionId)).filter((m) => m.payload.type === "request_end");
  expect(ends.map(({ payload }) => [payload.status, payload.error_code])).toEqual([
    ["fatal", "auth"],
  ]);
  expect(ends[0].payload.error_message).toContain("invalid x-api-key");

  // A reload reads the same from the Trace.
  await page.reload();
  await expect(retry).toBeVisible();
  await newKey.click();
  await expect(page).toHaveURL(/\/models$/);
  // The model's settings, with its name as their title.
  const settings = page.getByRole("dialog", { name: "claude-4-8" });
  await expect(settings).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  await page.goBack();

  // The same key again: refused again, and only the last line has buttons that help.
  await retry.click();
  await expect(refused).toHaveCount(2);
  await expect(retry).toHaveCount(1);
  await expect(newKey).toHaveCount(1);
  await expect(refused.first()).toContainText("已重新发送");

  // Another key, as the Models page saves it. The same message goes on with it.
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
  for (let reload = 0; reload < 2; reload++) {
    await expect(page.getByText("auth dead test", { exact: true })).toHaveCount(1);
    await expect(retry).toHaveCount(0);
    await expect(newKey).toHaveCount(0);
    if (reload === 0) await page.reload();
    await expect(page.getByText("Auth restored; hello again.")).toBeVisible();
  }
  await expect(page.getByPlaceholder(/输入消息/)).toBeEnabled();
});
