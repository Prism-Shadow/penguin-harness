/**
 * A message to a conversation that is answering and whose page has not heard so yet: the run was
 * started elsewhere (another window, a schedule, the command line), and the sidebar shows it idle.
 *
 * - Sent with Enter, it leaves the box and reaches the conversation once: into the run, or after it
 *   for somebody whose messages wait for the end.
 * - Once the page hears of the run, the message waits in the same row as one sent on purpose while
 *   the conversation answers.
 * - Given the server's answer to it is lost, it is there once all the same.
 *
 * mock-llm.mjs's "slow text test" keeps the run at work for about eight seconds.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };

async function setUp(page) {
  await provisionAndLogin(page.request, "busyunseen", "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const { projectId } = projects[0];
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200_000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const conversation = async (title) => {
    const made = await page.request.post(
      `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
      { data: { ...MODEL, approvalMode: "allow-all" } },
    );
    const { sessionId } = (await made.json()).session;
    await page.request.patch(`${BASE}/api/sessions/${sessionId}`, { data: { title } });
    return sessionId;
  };
  return { asked: await conversation("Asked"), other: await conversation("Aside") };
}

const status = async (page, id) =>
  (await (await page.request.get(`${BASE}/api/sessions/${id}`)).json()).session.status;
const run = (page, id, text) =>
  page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
    data: { input: [{ type: "text", text }] },
  });
const timesIn = async (page, id, text) =>
  (await (await page.request.get(`${BASE}/api/sessions/${id}/history`)).text()).split(text).length -
  1;

for (const { mode, lost, how } of [
  { mode: "steer", lost: false, how: "goes into its run" },
  { mode: "followup", lost: false, how: "waits for its end where messages do" },
  { mode: "steer", lost: true, how: "is there once when the answer to it is lost" },
])
  test(`a message to a conversation that is answering unseen ${how}`, async ({ page }) => {
    test.setTimeout(180_000);
    const { asked, other } = await setUp(page);
    // The conversation has a round already: its page opens with something in it.
    await run(page, asked, "Hello.");
    await expect.poll(() => status(page, asked)).toBe("idle");
    await page.request.put(`${BASE}/api/me/prefs`, { data: { steerMode: mode } });
    const socket = await watchSocket(page);
    await page.goto(`${BASE}/chat/${other}`);
    const row = page
      .locator(`:is(aside, [data-slot=sidebar]) [data-session-id="${asked}"]`)
      .first();
    await expect(row).toBeVisible();
    // Nobody tells this page how the conversation is doing until `heard`.
    const { promise: heard, resolve: hear } = Promise.withResolvers();
    const tells = ({ path }) => ["/api/events", `/api/sessions/${asked}/stream`].includes(path);
    socket.answerLate(tells, () => heard);

    await row.click();
    const pane = page.locator(`[data-workspace-page="chat:${asked}"]`);
    const box = pane.locator("[data-slot=composer] textarea");
    await expect(box).toBeFocused();
    await run(page, asked, "slow text test");
    const gone = lost
      ? socket.cutAt(({ method, path }) => method === "POST" && /\/tasks$/.test(path), "answer")
      : undefined;
    const words = "and look at the harbour too";
    await page.keyboard.type(words);
    expect(await status(page, asked), "it is answering at the Enter").toBe("running");
    await page.keyboard.press("Enter");
    await gone;
    if (lost) hear();
    await expect(box).toHaveValue("");
    const sent = socket.calls.filter(
      ({ method, path }) => method === "POST" && path === `/api/sessions/${asked}/tasks`,
    );
    expect(sent[0].body).toMatchObject(
      mode === "steer" ? { steerIfBusy: true } : { queueIfBusy: true },
    );

    if (!lost) {
      hear();
      // The next one goes out while the page knows of the run: the way everybody sends one.
      const list = pane.getByRole("listitem").filter({ hasText: /harbour|on purpose/ });
      await expect(list.filter({ hasText: words })).toHaveCount(1);
      await page.keyboard.type("on purpose");
      await page.keyboard.press("Enter");
      await expect(list).toHaveCount(2);
      const [unseen, meant] = await list.evaluateAll((rows) =>
        rows.map((el) => el.innerHTML.replace(/ (id|aria-[a-z]+)="[^"]*"/g, "")),
      );
      expect(unseen.replaceAll(words, "")).toBe(meant.replaceAll("on purpose", ""));
      await page.screenshot({ path: test.info().outputPath("rows.png") });
    }
    await expect.poll(() => timesIn(page, asked, words), { timeout: 90_000 }).toBe(1);
    await expect.poll(() => status(page, asked), { timeout: 90_000 }).toBe("idle");
    expect(await timesIn(page, asked, words)).toBe(1);
  });
