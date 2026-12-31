/**
 * Project settings › the safety policy, end to end.
 *
 * - Each default rule is a sentence with a switch, and no pattern shows until a rule is edited. Off,
 *   the rules can be read and no switch of theirs answers.
 * - Switches store themselves: the rules the server handed out, with only the switched one changed.
 *   Save stands there only while an edited rule waits for it.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const U = `safety_${Date.now().toString(36)}`;

test("the safety policy: sentences and switches, the pattern only while editing", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, "password123");
  const projectId = (await (await page.request.get(`${BASE}/api/projects`)).json()).projects[0]
    .projectId;
  const policy = async () =>
    (await page.request.get(`${BASE}/api/projects/${projectId}/command-policy`)).json();
  const before = await policy();
  expect(before.enabled).toBe(false);

  // The Project has no model: the first-run guide would stand over the page.
  await page.addInitScript(
    (id) => localStorage.setItem("penguin.modelOnboardingDismissed", JSON.stringify([id])),
    projectId,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  // Not /chat: it moves on to /chat/new a moment later, and the address holds the open dialog.
  await page.goto(`${BASE}/agents?projectSettings=security`);
  const dialog = page.getByRole("dialog", { name: "Project 设置" });
  const master = dialog.getByRole("switch", { name: "先拦下危险命令" });
  await expect(master).toBeVisible();
  const row = (text) => dialog.locator('[data-slot="item"]').filter({ hasText: text });
  await expect(row("用 dd 直接写入磁盘")).toBeVisible();
  await expect(row("用 dd 直接写入磁盘").getByRole("switch")).toBeDisabled();

  await master.click();
  await expect(row("用 dd 直接写入磁盘").getByRole("switch")).toBeEnabled();
  const pattern = before.rules.find((r) => r.name === "dd-to-block-device").pattern;
  await expect(dialog.getByText(pattern, { exact: true })).toHaveCount(0);
  await row("发布 npm 包").getByRole("switch").click();
  await dialog.getByRole("button", { name: "编辑规则 用 dd 直接写入磁盘" }).click();
  await expect(dialog.getByLabel("正则表达式")).toHaveValue(pattern);
  await dialog.getByRole("button", { name: "取消", exact: true }).first().click();

  const flipped = (r) => (r.name === "package-publish" ? { ...r, enabled: !r.enabled } : r);
  await expect.poll(async () => (await policy()).rules).toEqual(before.rules.map(flipped));
  expect((await policy()).enabled).toBe(true);
  await expect(dialog.getByRole("button", { name: "保存", exact: true })).toHaveCount(0);
});
