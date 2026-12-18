/**
 * Regression: switching conversations while a Files-panel HTML preview is open must
 * never resurrect the old session's preview against the new session.
 *
 * Under per-conversation docks the guard is structural: B has no workspace tab of its
 * own, so switching shows NO dock at all — nothing to replay A's preview into — and B's
 * own workspace (opened via the toolbar toggle and the picker) starts on B's empty list.
 * Switching back to A remounts A's workspace tab fresh, on A's file list (the preview
 * state does not survive the scope switch — the tab's body unmounted with it).
 */
import { test, expect } from "@playwright/test";
import { filesProject } from "./files-project.mjs";

const BASE = process.env.BASE_URL;

test("switching conversations closes the old session's HTML preview and shows the new session's list", async ({
  page,
}) => {
  // --- seed via API: one project, two sessions; demo.html exists only in A ---
  const createSession = await filesProject(page.request, "e2eswitch");
  const sidA = await createSession();
  const sidB = await createSession();
  const html = Buffer.from("<html><body><h1>Session A page</h1></body></html>").toString("base64");
  const up = await page.request.put(`${BASE}/api/sessions/${sidA}/files/content?path=demo.html`, {
    data: { dataBase64: html },
  });
  expect(up.ok(), "upload html").toBeTruthy();

  // --- in A: produce the files card and open the preview through it ---
  // The card click goes through browsePath -> openRequest, which is the state the bug
  // needs (a list click would not arm it).
  await page.goto(`${BASE}/chat/${sidA}`);
  const ta = page.getByPlaceholder(/输入消息/);
  await ta.waitFor();
  await ta.fill("files card test");
  await page.getByRole("button", { name: "发送" }).click();
  await expect(page.getByText(/Report generated/)).toBeVisible();
  const cardRow = page.locator('button[data-tooltip="demo.html"]').filter({ hasText: "点击预览" });
  await cardRow.click();
  await expect(page.frameLocator("iframe").getByText("Session A page")).toBeVisible();

  // --- switch to B via the sidebar (client-side navigation) ---
  const sidebar = page.getByRole("complementary");
  // Wait for A's generated title so "新对话" uniquely identifies B.
  await expect(sidebar.getByText("Configure Tailwind theme").first()).toBeVisible();
  await sidebar.getByText("新对话").first().click();
  await expect(page).toHaveURL(new RegExp(sidB));

  // B manages its own tabs: no dock carried over, no iframe kept or re-created for A's
  // demo.html. B's own workspace then opens on B's (empty) list.
  await expect(page.locator('[data-testid="dock"]')).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);
  const second = page.locator(`[data-workspace-page="chat:${sidB}"]`);
  await second.getByTestId("dock-toggle-right").click();
  await page.getByTestId("dock-pick-workspace").click();
  await expect(page.getByRole("button", { name: "返回列表" })).toHaveCount(0);
  await expect(page.getByText("空目录")).toBeVisible();

  // --- switching back to A restores A's own workspace tab, fresh on A's file list ---
  await sidebar.getByText("Configure Tailwind theme").first().click();
  await expect(page).toHaveURL(new RegExp(sidA));
  await expect(page.getByTestId("dock").locator('[data-tree-path="demo.html"]')).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
});
