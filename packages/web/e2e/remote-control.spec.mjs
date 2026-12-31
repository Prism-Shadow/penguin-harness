/**
 * Remote control on the first connection and after it, end to end, with no messenger reached.
 *
 * - A channel that was never connected shows its steps and one Connect button; pressed with nothing
 *   typed, it says what is missing. Feishu and Lark are chosen by name, and an address is typed
 *   only for another one, and it is still there after a look at Lark.
 * - A stored binding shows its switches: one is stored as it is flipped, and Save stands there only
 *   while a credential is being changed.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const U = `remote_${Date.now().toString(36)}`;

test("remote control: steps first, then switches that store themselves", async ({ page }) => {
  await provisionAndLogin(page.request, U, "password123");
  const projectId = (await (await page.request.get(`${BASE}/api/projects`)).json()).projects[0]
    .projectId;
  const models = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [{ provider: "custom", modelId: "claude-4-8", apiKey: "sk-mock" }],
    },
  });
  expect(models.ok(), "put models").toBeTruthy();
  const created = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
    { data: { provider: "custom", modelId: "claude-4-8" } },
  );
  const sessionId = (await created.json()).session.sessionId;
  // Stored and off, so nothing ever leaves for Telegram.
  const stored = await page.request.put(`${BASE}/api/sessions/${sessionId}/messaging/telegram`, {
    data: { botToken: "123456:made-up-token-of-no-bot-0000000000" },
  });
  expect(stored.ok(), "store a binding").toBeTruthy();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${BASE}/chat`);
  const row = page.locator("aside").first().locator(`[data-session-id="${sessionId}"]`);
  await row.click({ button: "right" });
  // The entries of a row's menu have no role of their own until the list is drawn with the kit.
  await page.getByText("远程控制", { exact: true }).last().click();
  const dialog = page.getByRole("dialog", { name: "远程控制" });
  const save = dialog.getByRole("button", { name: "保存", exact: true });

  await dialog.getByRole("tab", { name: "飞书", exact: true }).click();
  const connect = dialog.getByRole("button", { name: "连接", exact: true });
  await expect(connect).toBeVisible();
  await expect(dialog.getByLabel("API 地址")).toHaveCount(0);
  await dialog.getByRole("radio", { name: "其他地址" }).click();
  await connect.click();
  await expect(dialog.getByLabel("API 地址")).toHaveAttribute("aria-invalid", "true");
  await dialog.getByLabel("API 地址").fill("https://open.example.test");
  await dialog.getByRole("radio", { name: "Lark" }).click();
  await expect(dialog.getByLabel("API 地址")).toHaveCount(0);
  await expect(dialog.getByLabel("App ID")).toHaveAttribute("aria-invalid", "true");
  await dialog.getByRole("radio", { name: "其他地址" }).click();
  await expect(dialog.getByLabel("API 地址")).toHaveValue("https://open.example.test");

  await dialog.getByRole("tab", { name: "Telegram", exact: true }).click();
  await expect(save).toHaveCount(0);
  const onlyFinal = dialog
    .locator('[data-slot="item"]')
    .filter({ hasText: "只发送最终回复" })
    .getByRole("switch");
  const was = await onlyFinal.getAttribute("aria-checked");
  await onlyFinal.click();
  const kept = async () => {
    const res = await page.request.get(`${BASE}/api/sessions/${sessionId}/messaging`);
    return (await res.json()).bindings[0].binding.finalReplyOnly;
  };
  await expect.poll(kept).toBe(was !== "true");
  await expect(save).toHaveCount(0);
  await dialog.getByRole("button", { name: "更换凭证" }).click();
  await dialog.getByLabel(/^Bot Token/).fill("123456:another");
  await expect(save).toBeEnabled();
});
