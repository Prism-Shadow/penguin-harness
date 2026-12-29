/**
 * Steering across a reload (#136/#140): a message steered into a running Task must
 *  (a) leave no composer draft behind — reloading must not resurrect the sent text (the
 *      old behavior revived it as a draft, and re-sending duplicated the steering);
 *  (b) stay queued — its row in the tray on the composer, marked 排队中 — across the reload
 *      (the server's pending-steering mirror rides task_state events and the SSE subscribe
 *      snapshot);
 *  (c) land in the transcript exactly once, as the person's bubble, once delivered.
 *
 * The LLM is mock-llm.mjs's "slow stream test": a ~8s exec_command keeps the Task busy,
 * leaving a wide window to steer and reload before delivery (steering is delivered at the
 * next input assembly, i.e. when the tool output returns).
 */
import { test, expect } from "@playwright/test";
import { answer } from "./approvals.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "steeruser";
const P = "password123";
const STEER_TEXT = "steer: also check the logs";

/** Create a session for the user's auto-provisioned project (models PUT is idempotent). */
async function createSession(page, approvalMode) {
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
    { data: { provider: "custom", modelId: "claude-4-8", approvalMode } },
  );
  expect(res.ok(), `create session: ${await res.text()}`).toBeTruthy();
  return (await res.json()).session.sessionId;
}

test("a steered message survives reload as a queued row — not a draft — and lands exactly once", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const sessionId = await createSession(page, "always-ask");
  await page.goto(`${BASE}/chat/${sessionId}`);
  const ta = page.locator("textarea").first();
  await ta.waitFor();
  await ta.fill("slow stream test");
  await page.getByRole("button", { name: "发送" }).click();
  await expect(page.locator('[data-slot="confirmation-title"]')).toHaveText("允许运行这条命令？");
  await answer(page.getByRole("button", { name: "仅本次允许", exact: true }));

  // Steer while the ~8s tool run keeps the Task busy (default mid-run mode is steer).
  await ta.fill(STEER_TEXT);
  await ta.press("Enter");
  // The message waits in the queued tray, and the composer is cleared.
  await expect(ta).toHaveValue("");
  await expect(
    page.getByRole("list", { name: "排队中的引导" }).getByText(STEER_TEXT),
  ).toBeVisible();
  await expect(page.getByText("排队中", { exact: true })).toBeVisible();

  // Reload mid-run: the sent text must NOT come back as a draft (#136 — that resurrection
  // is what produced duplicates), while the queued row returns from the server's mirror.
  await page.reload();
  const ta2 = page.locator("textarea").first();
  await ta2.waitFor();
  await expect(page.getByRole("list", { name: "排队中的引导" }).getByText(STEER_TEXT)).toBeVisible({
    timeout: 5000,
  });
  // A queued row is a paragraph too, of the kit's: the conversation's have no slot.
  const said = page.locator("p:not([data-slot])", { hasText: STEER_TEXT });
  await expect(said).toHaveCount(0);
  await expect(ta2).toHaveValue("");

  // Delivered with the next turn: the row left as the bubble came, so the text shows exactly
  // once, in the conversation, and nothing is queued any more.
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible({
    timeout: 30_000,
  });
  await expect(said).toHaveCount(1);
  await expect(page.getByRole("list", { name: "排队中的引导" })).toHaveCount(0);
});

test("a skill selected in the running slash menu steers this Task once and keeps the original draft", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const sid = await createSession(page, "always-ask");
  const { projects } = await (await page.request.get(BASE + "/api/projects")).json();
  const { skills } = await (
    await page.request.get(
      BASE + "/api/projects/" + projects[0].projectId + "/agents/default_agent/skills",
    )
  ).json();
  const name = skills.find((s) => /^[a-z][a-z0-9-]+$/.test(s.name)).name;
  const cmd = "/" + name;
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(BASE + "/chat/" + sid);
  const composer = page.locator("textarea").first();
  await composer.fill("slow stream test");
  await composer.press("Enter");
  const approval = page.getByRole("button", { name: "仅本次允许", exact: true });
  await expect(approval).toBeVisible();
  const note = "Review the saved notes";
  await composer.fill(note + " /");
  const row = page.getByRole("option").filter({ has: page.getByText(cmd, { exact: true }) });
  await expect(row).toBeVisible();
  for (const command of ["/goal", "/compact", "/model", "/agent", "/plan"]) {
    await expect(
      page.getByRole("option").filter({ has: page.getByText(command, { exact: true }) }),
    ).toHaveCount(0);
  }
  await composer.press("Escape");
  await expect(row).toHaveCount(0);
  await expect(composer).toHaveValue(note + " /");
  await expect(approval).toBeVisible();
  await composer.fill(note);
  await composer.press("End");
  await composer.pressSequentially(" " + cmd);
  await expect(row).toBeVisible();
  await composer.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(row).toBeVisible();
  await composer.press("ArrowDown");
  await composer.press("Tab");
  await expect(row).toHaveCount(0);
  await expect(composer).toHaveValue(new RegExp(note));
  await page.reload();
  await expect(approval).toBeVisible();
  await expect(composer).toHaveValue(new RegExp(note));
  await composer.press("Enter");
  await expect(composer).toHaveValue("");
  // Queued, its Skills block read as the slash command that picked it.
  await expect(
    page.getByRole("list", { name: "排队中的引导" }).getByText(cmd + " " + note),
  ).toBeVisible();
  await answer(approval);
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByRole("list", { name: "排队中的引导" })).toHaveCount(0);
  await expect(page.locator("p:not([data-slot])", { hasText: note })).toHaveCount(1);
});
