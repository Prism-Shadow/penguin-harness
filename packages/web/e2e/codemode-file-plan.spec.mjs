/**
 * Given a live Session with CodeMode on, the browser shows a removal and creation together.
 * The user's approval is the first point at which the Session changes either file.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

for (const entrypoint of ["tool", "cli"]) {
  test(`reviews a complete CodeMode diff from the ${entrypoint} before applying file changes`, async ({
    page,
  }) => {
    test.skip(
      entrypoint === "cli" && !process.env.PENGUIN_TEST_CODEMODE_CLI,
      "Requires a built CLI",
    );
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
      const command =
        entrypoint === "cli" ? await writeCliFixture(root, { target, created }) : undefined;
      const input = Buffer.from(JSON.stringify({ target, created, command })).toString("base64url");
      await page.getByPlaceholder(/输入消息/).fill(`codemode file plan fixture ${input}`);
      await page.getByRole("button", { name: "发送" }).click();

      const apply = page.getByRole("button", { name: "批准并执行" });
      try {
        await expect(apply).toHaveCount(1);
      } catch (error) {
        for (const route of ["approvals", "history"]) {
          const response = await page.request.get(`/api/sessions/${session.sessionId}/${route}`);
          await test.info().attach(route, {
            body: await response.text(),
            contentType: "application/json",
          });
        }
        throw error;
      }
      await expect(page.locator("del").filter({ hasText: /^pending deletion$/ })).toBeVisible();
      await expect(page.locator("ins").filter({ hasText: /^plan applied$/ })).toBeVisible();
      expect(await fs.readFile(target, "utf8")).toBe("keep this\npending deletion\n");
      await expect(fs.stat(created)).rejects.toMatchObject({ code: "ENOENT" });

      await apply.click();
      await expect(apply).toHaveCount(0);
      await expect(page.getByText("The plan is complete.").first()).toBeVisible();
      expect(await fs.readFile(target, "utf8")).toBe("keep this\n");
      expect(await fs.readFile(created, "utf8")).toBe("plan applied\n");
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
}

async function writeCliFixture(root, input) {
  const script = path.join(root, "plan.js");
  const inputPath = path.join(root, "input.json");
  await fs.writeFile(
    script,
    `await tools.edit_file({ file_path: input.target, old_string: "pending deletion\\n", new_string: "" });
await tools.write_file({ file_path: input.created, content: "plan applied\\n" });
return "Prepared file changes";`,
  );
  await fs.writeFile(inputPath, JSON.stringify(input));
  const quote = (value) => `"${value.replaceAll("\\", "/")}"`;
  return `node ${quote(process.env.PENGUIN_TEST_CODEMODE_CLI)} codemode --file ${quote(script)} --input-file ${quote(inputPath)} --json`;
}
