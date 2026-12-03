/**
 * Given a live Session with CodeMode on, the browser shows a removal and creation together.
 * The user's approval is the first point at which the Session changes either file.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

test("reviews a complete CodeMode diff before applying file changes", async ({ page }) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-file-plan-e2e-"));
  try {
    const target = path.join(root, "existing.txt");
    const created = path.join(root, "created.txt");
    await fs.writeFile(target, "keep this\npending deletion\n");
    await provisionAndLogin(page.request, "codemodeplan", "password123");
    const { projects } = await (await page.request.get("/api/projects")).json();
    const project = `/api/projects/${projects[0].projectId}`;
    const agent = `${project}/agents/default_agent`;
    expect(
      (
        await page.request.put(`${project}/models`, {
          data: {
            defaultModel: { provider: "custom", modelId: "claude-4-8" },
            models: [
              {
                provider: "custom",
                modelId: "claude-4-8",
                apiKey: "sk-mock",
                baseUrl: process.env.MOCK_URL,
                contextWindow: 200000,
              },
            ],
          },
        })
      ).ok(),
    ).toBeTruthy();
    expect(
      (
        await page.request.put(`${agent}/config`, {
          data: { config: { codemode: { mode: "on" } } },
        })
      ).ok(),
    ).toBeTruthy();
    const response = await page.request.post(`${agent}/sessions`, {
      data: {
        provider: "custom",
        modelId: "claude-4-8",
        approvalMode: "allow-all",
      },
    });
    expect(response.ok()).toBeTruthy();
    const { session } = await response.json();
    await page.goto(`/chat/${session.sessionId}`);
    const input = Buffer.from(JSON.stringify({ target, created })).toString("base64url");
    await page.getByPlaceholder(/输入消息/).fill(`codemode file plan fixture ${input}`);
    await page.getByRole("button", { name: "发送" }).click();

    const apply = page.getByRole("button", { name: "批准并执行" });
    await expect(apply).toHaveCount(1);
    await expect(page.locator("del").filter({ hasText: /^pending deletion$/ })).toBeVisible();
    await expect(page.locator("ins").filter({ hasText: /^plan applied$/ })).toBeVisible();
    expect(await fs.readFile(target, "utf8")).toBe("keep this\npending deletion\n");
    await expect(fs.stat(created)).rejects.toMatchObject({ code: "ENOENT" });

    await apply.click();
    await expect(apply).toHaveCount(0);
    await expect(
      page.getByText("Command finished; the result looks as expected.").first(),
    ).toBeVisible();
    expect(await fs.readFile(target, "utf8")).toBe("keep this\n");
    expect(await fs.readFile(created, "utf8")).toBe("plan applied\n");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
