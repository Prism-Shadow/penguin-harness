/**
 * Interrupt, then send: the run stops and the message goes out right after the turn it cut.
 *
 * Two ways in: the Interrupt on a queued steering message's row, and the Interrupt mid-run send
 * mode. Either way the message is delivered as the next Task's input — not handed back to the
 * composer the way a plain Stop hands back undelivered steering — and the conversation goes
 * on from the cut turn. On the way from the queue into the conversation it is on screen in
 * every painted frame.
 *
 * The LLM is mock-llm.mjs's "slow stream test": a ~8s exec_command keeps the Task busy. Cut
 * there, the turn's tool call is already committed, so the next request carries its (aborted)
 * result and the mock answers with its turn-2 text.
 */
import { test, expect } from "@playwright/test";
import { answer } from "./approvals.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";
const REPLY = "Command finished; the result looks as expected.";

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
    { data: { provider: "custom", modelId: "claude-4-8", approvalMode: "always-ask" } },
  );
  expect(res.ok(), `create session: ${await res.text()}`).toBeTruthy();
  return (await res.json()).session.sessionId;
}

/** Opens the session and starts the slow tool run, approved; resolves with the composer. */
async function startSlowRun(page, sessionId) {
  await page.goto(`${BASE}/chat/${sessionId}`);
  const ta = page.locator("textarea").first();
  await ta.waitFor();
  await ta.fill("slow stream test");
  await page.getByRole("button", { name: "发送" }).click();
  await expect(page.locator('[data-slot="confirmation-title"]')).toHaveText("允许运行这条命令？");
  await answer(page.getByRole("button", { name: "允许" }));
  return ta;
}

/** The person's message in the conversation, as its bubble has it. */
const inConversation = (page, text) =>
  page.locator('[data-slot="bubble-content"]').getByText(text, { exact: true });

/**
 * Looks at every painted frame from the first one that shows `text` (its row fades in); the function
 * returned counts the ones without it after that.
 */
async function watchFrames(page, text) {
  await page.evaluate((words) => {
    const shows = (el) => {
      let opacity = 1;
      for (let at = el; at !== null; at = at.parentElement)
        opacity *= Number(getComputedStyle(at).opacity);
      return opacity > 0.05 && el.getBoundingClientRect().height > 1;
    };
    const seen = { frames: 0, without: 0 };
    window.framesWithout = seen;
    const look = () => {
      const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let there = false;
      while (!there && texts.nextNode())
        there = texts.currentNode.data.includes(words) && shows(texts.currentNode.parentElement);
      if (there || seen.frames > 0) seen.frames += 1;
      if (!there && seen.frames > 0) seen.without += 1;
      requestAnimationFrame(look);
    };
    look();
  }, text);
  return async () => {
    const seen = await page.evaluate(() => window.framesWithout);
    expect(seen.frames).toBeGreaterThan(1);
    return seen.without;
  };
}

test("the Interrupt on a queued steering message sends it right after the turn it cut", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "interruptlinkuser", P);
  const sessionId = await createSession(page);
  const ta = await startSlowRun(page, sessionId);

  const text = "steer: stop and summarize what you have";
  await ta.fill(text);
  await ta.press("Enter");
  // Queued in the tray on the composer's top edge.
  await expect(page.getByRole("list", { name: "排队中的引导" }).getByText(text)).toBeVisible();

  const framesWithout = await watchFrames(page, text);
  await page.getByRole("button", { name: "打断", exact: true }).click();

  // Delivered as the next message, and the conversation goes on from the cut turn.
  await expect(inConversation(page, text)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(REPLY)).toBeVisible({ timeout: 15_000 });
  expect(await framesWithout()).toBe(0);
  await expect(page.getByRole("list", { name: "排队中的引导" })).toHaveCount(0);
  // Not handed back the way a plain Stop hands back undelivered steering.
  await expect(ta).toHaveValue("");
});

test("in Interrupt mode a message sent mid-run stops the run and goes out next", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "interruptmodeuser", P);
  await setAccountPrefs(page.request, { steerMode: "interrupt" });
  const sessionId = await createSession(page);
  const ta = await startSlowRun(page, sessionId);

  const text = "never mind the loop, just summarize";
  await ta.fill(text);
  await expect(page.getByRole("button", { name: "打断并发送" })).toBeVisible();
  await ta.press("Enter");
  await expect(ta).toHaveValue("");

  await expect(inConversation(page, text)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(REPLY)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("list", { name: "排队中的引导" })).toHaveCount(0);
  await expect(page.getByText(/正在打断/)).toHaveCount(0);
});
