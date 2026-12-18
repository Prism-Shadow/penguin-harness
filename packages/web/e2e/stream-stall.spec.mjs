/**
 * A Session stream that dies silently mid-run: the page must catch up without a reload.
 *
 * Mid-reply the tab stops hearing the API socket carrying the Session, including its heartbeats.
 * The server still receives calls, just as it would through a stuck downstream proxy.
 * The run finishes on the server; then the page's clock jumps past the liveness window, and
 * the page must reconnect from the last event it saw and show the whole reply exactly once.
 * The mock LLM's "slow text test" streams 40 chunks, one every 200 ms.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "stalluser";
const P = "password123";

/** Create a session for the user's auto-provisioned project (models PUT is idempotent). */
async function createSession(page) {
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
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
  expect(put.ok(), "put models").toBeTruthy();
  const res = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
    { data: { provider: "custom", modelId: "claude-4-8", approvalMode: "allow-all" } },
  );
  expect(res.ok(), `create session: ${await res.text()}`).toBeTruthy();
  return (await res.json()).session.sessionId;
}

test("a Session stream that goes silent mid-run catches up on its own, without a reload", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const sessionId = await createSession(page);
  const socket = await watchSocket(page);
  const path = `/api/sessions/${sessionId}/stream`;
  // A fake clock that runs at real speed until the test jumps it forward.
  await page.clock.install();
  await page.goto(`${BASE}/chat/${sessionId}`);
  // Survives only if the page is never reloaded.
  await page.evaluate(() => {
    window.__stallMarker = "same page";
  });

  const ta = page.getByPlaceholder(/输入消息/);
  await ta.waitFor();
  await ta.fill("slow text test");
  await page.getByRole("button", { name: "发送" }).click();
  const reply = page.locator(".md-body", { hasText: /chunk-1\s/ }).first();
  await expect(reply).toContainText("chunk-3 ");

  const cursor = socket.silenceSocket(path);
  expect(cursor, "the Session received events before going silent").toBeTruthy();
  const beforeReconnect = socket.calls.length;

  // The run finishes on the server while the page hears nothing.
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`${BASE}/api/sessions/${sessionId}`)).json()).session.status,
      { timeout: 30_000 },
    )
    .toBe("idle");
  await expect(reply).not.toContainText("chunk-40");

  // Past the liveness window: the page notices the silence and reconnects.
  await page.clock.fastForward(60_000);
  await expect(reply).toContainText("chunk-40", { timeout: 15_000 });
  const resumed = socket.calls.slice(beforeReconnect).find((call) => call.path === path);
  expect(resumed).toMatchObject({ headers: { "last-event-id": cursor } });
  const text = await reply.textContent();
  expect(text.match(/chunk-5 /g)).toHaveLength(1);
  expect(text.match(/chunk-39 /g)).toHaveLength(1);
  expect(await page.evaluate(() => window.__stallMarker)).toBe("same page");
});
