/**
 * A message sent from the home composer before the draft knows its Agent is sent once it does,
 * never dropped (draft-view.tsx's onSend).
 *
 * The Agent is named once the Agent list and the Project's chat defaults are in; Send only checks
 * the text and the model, so it can be enabled before then.
 * - Given the chat defaults still on their way and Send enabled, when the person presses Enter,
 *   the message waits (the draft keeps it, no Session yet); when the defaults arrive, it goes out
 *   once: one new Session, opened, holding the message. A second Enter while it waits sends
 *   nothing more.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { watchSocket } from "./api-socket.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";

test("Enter before the draft knows its Agent sends once the Agent is known", async ({ page }) => {
  await provisionAndLogin(page.request, "homesendready", P);
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        { provider: "custom", modelId: "claude-4-8", apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();

  // Hold the Project's chat defaults: until they arrive the draft names no Agent. Every API call
  // rides the page's API socket, so they are held there (api-socket.mjs).
  const frames = await watchSocket(page);
  const gate = Promise.withResolvers();
  const defaultsCall = (call) => call.method === "GET" && /\/chat-defaults(\?|$)/.test(call.path);
  frames.slowDown(async (call) => {
    if (defaultsCall(call)) await gate.promise;
    return 0;
  });
  await page.goto("/chat/new");
  const text = page.locator('[data-pane] [data-slot="composer"] textarea');
  await expect(text).toBeFocused();
  await page.keyboard.type("sent before the agent");
  await expect(page.locator("[data-pane] .pk-prompt-input-submit")).toBeEnabled();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(800);
  // Waiting, not dropped: still home, the text still there, no Session made.
  expect(page.url()).toMatch(/\/chat\/new/);
  await expect(text).toHaveValue("sent before the agent");
  await page.keyboard.press("Enter");

  gate.resolve();
  await page.waitForURL(/\/chat\/session-/);
  const sessionId = page.url().split("/chat/")[1];
  await expect(
    page.locator('[data-pane] [data-slot="message"][data-align="end"] .pk-bubble-content'),
  ).toHaveText("sent before the agent");

  // Sent once: one Session created, one first Task posted.
  const created = frames.calls.filter((c) => c.method === "POST" && /\/agents\/[^/]+\/sessions$/.test(c.path));
  const tasks = frames.calls.filter((c) => c.method === "POST" && /\/sessions\/[^/]+\/tasks$/.test(c.path));
  expect(created).toHaveLength(1);
  expect(tasks).toHaveLength(1);
  expect(tasks[0].path).toContain(sessionId);
});
