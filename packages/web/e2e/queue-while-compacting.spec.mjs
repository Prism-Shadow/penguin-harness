/**
 * Messages sent while the context is being compacted wait, and are answered after it.
 *
 * Given a conversation whose /compact is under way, when the person sends two messages, then both
 * stand above the composer as queued, are still there after a reload, and once the compaction ends
 * they are sent and answered one after the other, with nothing more to press.
 *
 * Given a message on its way to a slow server, when the person types the next one, then the first
 * leaves the box as it is taken and the next one stays, to be sent in its turn.
 *
 * The LLM is mock-llm.mjs's "held summary test": the summary is not written until the spec asks
 * for it, so the compaction lasts exactly as long as the steps in the middle need.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;

async function createSession(page) {
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  const model = { provider: "custom", modelId: "claude-4-8" };
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const res = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
    { data: { ...model, approvalMode: "allow-all" } },
  );
  expect(res.ok(), `create session: ${await res.text()}`).toBeTruthy();
  return (await res.json()).session.sessionId;
}

test("two messages sent during /compact are answered in order once it ends", async ({ page }) => {
  await provisionAndLogin(page.request, "queuecompactuser", "password123");
  const sessionId = await createSession(page);
  await page.goto(`${BASE}/chat/${sessionId}`);
  const box = page.locator("textarea").first();
  await box.fill("held summary test");
  await box.press("Enter");
  await expect(page.getByText("Answer to: held summary test")).toBeVisible();

  await box.fill("/compact");
  await box.press("Enter");
  // Nothing typed: the button stops the compaction.
  await expect(page.getByRole("button", { name: "停止", exact: true })).toBeVisible();

  const queued = page.getByText(/^跟进消息已排队/);
  await box.fill("first question");
  await page.getByRole("button", { name: "排队为下一条消息" }).click();
  await expect(queued).toHaveText([/first question$/]);
  await box.fill("second question");
  await box.press("Enter");
  await expect(queued).toHaveText([/first question$/, /second question$/]);
  await expect(box).toHaveValue("");

  await page.reload();
  await expect(queued).toHaveText([/first question$/, /second question$/]);
  await expect(page.getByText(/^Answer to: (first|second)/)).toHaveCount(0);

  const release = await page.request.post(`${MOCK}/release-summary`);
  expect(await release.text()).toBe("1");
  await expect(page.getByText(/^Answer to: (first|second)/)).toHaveText([
    "Answer to: first question",
    "Answer to: second question",
  ]);
  await expect(queued).toHaveCount(0);
  await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);
});

test("the next message typed while one is on its way stays in the box", async ({ page }) => {
  await provisionAndLogin(page.request, "typeaheaduser", "password123");
  const sessionId = await createSession(page);
  const socket = await watchSocket(page);
  await page.goto(`${BASE}/chat/${sessionId}`);
  const box = page.locator("textarea").first();
  await box.fill("held summary test");
  await box.press("Enter");
  await expect(page.getByText("Answer to: held summary test")).toBeVisible();
  await expect(box).toHaveValue("");

  const isSend = (call) => call.method === "POST" && call.path.endsWith("/tasks");
  let letThrough;
  const held = new Promise((resolve) => (letThrough = resolve));
  socket.slowDown(async (call) => {
    if (isSend(call)) await held;
    return 0;
  });
  const onItsWay = socket.nextCall(isSend);
  await box.fill("first question");
  await box.press("Enter");
  await onItsWay;
  await box.fill("second question");
  letThrough();
  await expect(page.getByText("Answer to: first question")).toBeVisible();
  await expect(box).toHaveValue("second question");

  await box.press("Enter");
  await expect(page.getByText("Answer to: second question")).toBeVisible();
  await expect(box).toHaveValue("");
});
