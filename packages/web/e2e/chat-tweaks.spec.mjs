/**
 * Chat/schedule tweaks:
 * - the schedule create form's model/workspace use the same form-style pickers as the
 *   Project defaults dialog, and its bind-Session field is a searchable dropdown (not a
 *   raw id text input);
 * - the chat details card shows the Session id as a click-to-copy row (the button's icon
 *   flips to the check and its tooltip to "已复制", with the same confirmation in a
 *   visually hidden live region for screen readers — no visible text label, #312).
 *
 * (The Project-defaults "已保存" toast is a one-line success path exercised manually; it is
 * left out here — dirtying the defaults block through its custom pickers is too sensitive
 * to first-run config-load timing to assert reliably.)
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "tweakuser";
const P = "password123";

test("schedule form pickers and details Session-id copy", async ({ page }) => {
  await provisionAndLogin(page.request, U, P);
  const projectId = (await (await page.request.get(`${BASE}/api/projects`)).json()).projects[0]
    .projectId;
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
        {
          provider: "custom",
          modelId: "haiku-x",
          apiKey: "sk-mock",
          baseUrl: MOCK,
          contextWindow: 100000,
        },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();

  // A session to bind the schedule to (and to open in chat for the details card).
  const sess = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8", approvalMode: "allow-all" },
    })
  ).json();
  const sessionId = sess.session.sessionId;
  const idTail = sessionId.slice(-6);

  const dlg = () => page.getByRole("dialog").last();

  // --- Schedule form pickers ---
  await page.goto(`${BASE}/agents/default_agent?tab=schedules`);
  await page.getByRole("button", { name: "新建定时任务" }).click();
  await page.getByRole("menuitem", { name: /^自己填写/ }).click();
  await dlg().getByText("每次新建对话").first().waitFor();
  // New-session mode: model + workspace are the form-style dropdowns (not native selects),
  // matching the Project defaults dialog.
  await expect(dlg().getByRole("button", { name: "选择模型" })).toBeVisible();
  await expect(dlg().getByRole("button", { name: /工作区/ })).toBeVisible();

  // Switch to bind-Session mode → the searchable session dropdown replaces the id input.
  // The Target control is a custom Select (accessible name = its label); its
  // open-on-click is momentarily racy under full-page load, so retry the whole
  // open-then-pick block rather than a single click (Playwright's toPass idiom).
  await expect(async () => {
    await dlg().getByRole("combobox", { name: "发到哪里" }).click();
    await page.getByRole("option", { name: "绑定已有对话" }).click({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await dlg().getByRole("combobox", { name: "请选择要绑定的对话" }).click();
  const search = page.getByPlaceholder(/搜索标题/);
  await search.waitFor();
  // Filter by the session id tail — deterministic regardless of the generated title.
  await search.fill(idTail);
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option").filter({ hasText: idTail }).click();
  // The trigger now shows the bound session, not the placeholder: a chat without a title of its
  // own is told apart by the end of its id.
  const bound = dlg().getByRole("combobox", { name: "请选择要绑定的对话" });
  await expect(bound).toContainText(idTail);
  await expect(bound).not.toContainText("请选择要绑定的对话");

  // --- Details card Session id + copy ---
  // The id is selectable mono text with the copy button beside it (not inside it); the
  // copied feedback is the button's own icon flipping to the check — NO text changes: no
  // "已复制" label, the tooltip keeps naming the action (#312), and "会话 ID" is untouched.
  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  await page.getByRole("button", { name: /会话信息$/ }).click();
  await expect(page.getByText(sessionId, { exact: true }).first()).toBeVisible();
  const copyBtn = page.getByRole("button", { name: "复制会话 ID" });
  await copyBtn.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(sessionId);
  // Feedback at the button: its name and its icon-only content stay — no transient text anywhere.
  await expect(copyBtn).toHaveAttribute("aria-label", "复制会话 ID");
  await expect(copyBtn).toHaveText("");
  // An icon swap is silent, so the confirmation ALSO lands in a visually hidden live
  // region beside the button — present in the DOM (that is what a screen reader reads)
  // while the button itself stays icon-only, as asserted right above.
  await expect(page.getByText("已复制", { exact: true })).toHaveCount(1);
  // …and the announcement clears once the copied flash ends (1.5s).
  await expect(page.getByText("已复制", { exact: true })).toHaveCount(0, { timeout: 5_000 });
  // The row's label is not the feedback target — it stays "会话 ID".
  await expect(page.getByText("会话 ID", { exact: true })).toBeVisible();
});

test("the thinking level can be changed while the Agent works", async ({ page }) => {
  await provisionAndLogin(page.request, "levelwhilerunning", P);
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const model = { provider: "custom", modelId: "claude-4-8" };
  await page.request.put(`${project}/models`, {
    data: { defaultModel: model, models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK }] },
  });
  const { session } = await (
    await page.request.post(`${project}/agents/default_agent/sessions`, {
      data: { ...model, approvalMode: "always-ask" },
    })
  ).json();
  await page.goto(`${BASE}/chat/${session.sessionId}`);
  await page.getByPlaceholder(/输入消息/).fill("Help me set up @theme");
  await page.getByRole("button", { name: "发送" }).click();
  // The Task waits for an approval, so it runs for as long as this takes.
  await expect(page.getByRole("button", { name: "仅本次允许", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /, 选择模型$/ }).click();
  const levels = page.getByRole("radiogroup", { name: "思考等级" });
  await expect(levels.getByRole("radio").last()).toBeEnabled();
});
