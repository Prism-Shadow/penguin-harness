/**
 * Two background subagents of which one asks for an approval, end to end in the real app.
 *
 * - Given the panel shows the subagent that writes, when its sibling asks, then the sibling is
 *   marked with the sidebar's hourglass and its words, the toolbar says that somebody waits though
 *   the parent's turn is over, and the panel neither switches nor moves a line that is being read.
 * - Given that, when the sign is pressed, then the question is on screen with its command and both
 *   buttons, and once it is answered every sign of it is gone.
 * - Given a window of any width from 320 px and any height from 460 px with the panel closed, when
 *   the sign in the toolbar is pressed, then the command and both buttons can be seen and pressed.
 * Mock branches: "two subagents test" in mock-llm.mjs.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";
const COMMAND = "sleep 1; echo counting";
const WORDS = "1 个待审批";

/** A Session under always-ask whose two subagents are asked for; the parent's two calls wait for an allow. */
async function askForTwo(page, username) {
  await provisionAndLogin(page.request, username, P);
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects[0].projectId;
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
  const { session } = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8", approvalMode: "always-ask" },
    })
  ).json();
  const sent = await page.request.post(`${BASE}/api/sessions/${session.sessionId}/tasks`, {
    data: { input: [{ type: "text", text: "two subagents test" }] },
  });
  expect(sent.ok(), `send: ${await sent.text()}`).toBeTruthy();
  return session.sessionId;
}

/** Allows the parent's launch of the subagent with this prompt, once it asks. */
async function allowLaunch(page, sessionId, prompt) {
  const url = `${BASE}/api/sessions/${sessionId}/approvals`;
  let id;
  await expect(async () => {
    const { approvals } = await (await page.request.get(url)).json();
    id = approvals.find((a) => !a.origin && a.tool_call.arguments.includes(prompt))?.tool_call
      .tool_call_id;
    expect(id).toBeTruthy();
  }).toPass();
  const ok = await page.request.post(`${url}/${id}`, { data: { decision: "allow" } });
  expect(ok.ok()).toBeTruthy();
}

const dock = (page) => page.getByTestId("dock");
const status = (page) => page.getByTestId("show-waiting-subagent");
const sign = (page) => page.getByTestId("agents-waiting-sign").filter({ visible: true });

/** The question's command and its two buttons are on top where they stand, inside the window. */
async function expectQuestion(page, at) {
  const card = dock(page).locator('[data-slot="confirmation"]');
  await expect(card).toBeVisible();
  const parts = {
    command: card.getByText(COMMAND).first(),
    allow: card.getByRole("button", { name: "允许", exact: true }),
    deny: card.getByRole("button", { name: "拒绝", exact: true }),
  };
  await expect(async () => {
    for (const [name, part] of Object.entries(parts)) {
      const seen = await part.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return box.bottom <= innerHeight && top !== null && (el.contains(top) || top.contains(el));
      });
      expect(seen, `${name} at ${at}`).toBe(true);
    }
  }).toPass({ timeout: 5_000 });
}

test("a subagent that asks is marked, nothing moves, and one press shows its question", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await askForTwo(page, "waitsuser1");
  await allowLaunch(page, id, "Read the release notes aloud");
  await page.goto(`${BASE}/chat/${id}`);
  await page
    .getByRole("button", { name: /子会话.*/ })
    .first()
    .click();
  const reading = dock(page).getByText(/^Note 5\./);
  await reading.scrollIntoViewIfNeeded();
  await dock(page).locator('[role="log"], [data-find-region]').first().hover();
  await page.mouse.wheel(0, -200);
  await expect(reading).toBeVisible();

  // Where the line that is being read, the graph's bar and the tab stand, on every painted frame.
  await page.evaluate(() => {
    const dock = document.querySelector('[data-testid="dock"]');
    const line = [...dock.querySelectorAll("p")].find((p) => p.textContent.startsWith("Note 5."));
    const tab = dock.querySelector('[role="tab"][aria-selected="true"]');
    window.seen = [];
    const look = () => {
      const at = (el) =>
        [el.getBoundingClientRect().x, el.getBoundingClientRect().y].map(Math.round);
      window.seen.push(JSON.stringify([at(line), at(tab)]));
      window.looking = requestAnimationFrame(look);
    };
    look();
  });
  await allowLaunch(page, id, "Count the TODO items in the repository");
  await expect(sign(page)).toBeVisible();
  await expect(status(page)).toBeVisible();
  await expect(page.getByText("Both subagents are on their way.")).toBeVisible();
  const seen = await page.evaluate(() => {
    cancelAnimationFrame(window.looking);
    return [...new Set(window.seen)];
  });
  expect(seen, "nothing moved as the question arrived").toHaveLength(1);
  await expect(reading).toBeVisible();

  const graph = dock(page).getByRole("group", { name: "调用关系" });
  await expect(graph.getByRole("button", { name: new RegExp(WORDS) })).toHaveCount(1);
  await expect(dock(page).getByRole("tab", { selected: true })).toHaveAccessibleDescription(WORDS);

  await sign(page).click();
  await expectQuestion(page, "1440x900");
  await dock(page).getByRole("button", { name: "允许", exact: true }).click();
  await expect(sign(page)).toHaveCount(0);
  await expect(status(page)).toHaveCount(0);
  await expect(dock(page).locator('[data-slot="waiting"]')).toHaveCount(0);
});

test("the question can be seen and answered in every window", async ({ page }) => {
  const id = await askForTwo(page, "waitsuser2");
  await allowLaunch(page, id, "Read the release notes aloud");
  await allowLaunch(page, id, "Count the TODO items in the repository");
  const sizes = [
    [1440, 900],
    [1100, 900],
    [1016, 900],
    [1016, 460],
    [900, 700],
    [700, 900],
    [360, 800],
    [360, 640],
    [320, 460],
  ];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto(`${BASE}/chat/${id}`);
    await status(page).click();
    await expectQuestion(page, `${width}x${height}`);
  }
  await dock(page).getByRole("button", { name: "允许", exact: true }).click();
  await expect(status(page)).toHaveCount(0);
});
