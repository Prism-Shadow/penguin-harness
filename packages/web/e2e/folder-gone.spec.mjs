/**
 * A conversation whose folder was deleted says so over its message box, and leads on
 * (chat/body/folder-gone-line.tsx).
 *
 * - Given the folder went while Files stood beside the conversation, a line over the message box
 *   names it as soon as the person is back at the window, and still does after a reload, each time
 *   with the button that leads on.
 * - Given that button and another folder, a new chat opens with what was in the box, its file
 *   included, after a reload too, and nothing was sent; nothing of it is left behind.
 * - Given a file that waits in New chat, with words or without, it is in a draft of its own once a
 *   chat has handed its box over, though the page was loaded again since it was attached.
 * - Given the folder is back, the line goes by itself.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { composer, mockProject, sentMessages } from "./home-send.mjs";

/** Into the message box: Files, where it is open, has inputs of its own after it. */
const attach = (page, name) =>
  page
    .locator('[data-pane] input[type="file"]:not([accept])')
    .first()
    .setInputFiles([{ name, mimeType: "text/plain", buffer: Buffer.from("a plan") }]);
const attached = (page, name) =>
  page.locator("[data-pane]").getByText(name).filter({ visible: true });
const box = (page) => composer(page).filter({ visible: true });

test("a conversation whose folder was deleted says so and leads on", async ({ page }) => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "folder-gone-"));
  const folder = path.join(parent, "site");
  await fs.mkdir(folder);
  try {
    const project = await mockProject(page, "foldergone");
    const created = await page.request.post(`${project}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8", workspace: folder },
    });
    const { session } = await created.json();
    await page.goto(`/chat/${session.sessionId}`);
    await expect(box(page)).toBeFocused();
    const line = page.locator("[data-pane] [data-folder-gone]").filter({ visible: true });
    const move = line.getByRole("button", { name: "在其他文件夹新建对话" });
    await expect(line).toHaveCount(0);
    await page.getByTestId("dock-toggle-right").click();
    await page.getByText("文件浏览", { exact: true }).last().click();
    await expect(page).toHaveURL(/session-tools/);

    await fs.rename(folder, `${folder} moved`);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(line).toHaveText(/“site”已不存在/);
    await expect(move).toBeVisible();
    const [over, under] = [await line.boundingBox(), await box(page).boundingBox()];
    expect(over.y + over.height).toBeLessThanOrEqual(under.y);
    await page.reload();
    await expect(move).toBeVisible();

    await box(page).fill("carry this on");
    await attach(page, "plan.txt");
    const file = attached(page, "plan.txt");
    await expect(file).toHaveCount(1);
    await move.click();
    await page.getByRole("button", { name: "从临时工作区开始" }).click();
    await page.waitForURL(/\/chat\/new/);
    await expect(box(page)).toHaveValue("carry this on");
    await expect(sentMessages(page).filter({ visible: true })).toHaveCount(0);
    await expect(file).toHaveCount(1);
    await page.waitForTimeout(500); // the draft is written after a pause in typing
    await page.reload();
    await expect(box(page)).toHaveValue("carry this on");
    await expect(file).toHaveCount(1);

    await page.goto(`/chat/${session.sessionId}`);
    await expect(line).toBeVisible();
    await expect(box(page)).toHaveValue("");
    await expect(file).toHaveCount(0);
    await fs.rename(`${folder} moved`, folder);
    await expect(line).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await fs.rm(parent, { recursive: true, force: true });
  }
});

for (const words of ["", "words that waited"]) {
  test(`a file waiting in New chat ${words === "" ? "without" : "with"} words is parked, not lost`, async ({
    page,
  }) => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), "folder-gone-"));
    const project = await mockProject(page, words === "" ? "waitingfile" : "waitingwords");
    const created = await page.request.post(`${project}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8", workspace: folder },
    });
    const { session } = await created.json();
    await fs.rmdir(folder);
    await page.goto("/chat/new");
    await expect(box(page)).toBeVisible();
    await box(page).fill(words);
    await attach(page, "waiting.txt");
    await expect(attached(page, "waiting.txt")).toHaveCount(1);
    await page.waitForTimeout(500); // the draft and its file are written after a pause

    // Loads the page: New chat has not been open on it.
    await page.goto(`/chat/${session.sessionId}`);
    await attach(page, "plan.txt");
    await expect(attached(page, "plan.txt")).toHaveCount(1);
    await page.getByRole("button", { name: "在其他文件夹新建对话" }).click();
    await page.getByRole("button", { name: "从临时工作区开始" }).click();
    await page.waitForURL(/\/chat\/new/);
    await expect(attached(page, "plan.txt")).toHaveCount(1);
    await expect(attached(page, "waiting.txt")).toHaveCount(0);

    const parked = page.getByRole("listitem").filter({ hasText: words || "草稿" });
    await parked.getByRole("button").first().click();
    await expect(page).toHaveURL(/\/chat\/draft-/);
    await expect(box(page)).toHaveValue(words);
    await expect(attached(page, "waiting.txt")).toHaveCount(1);
    await expect(attached(page, "plan.txt")).toHaveCount(0);
  });
}
