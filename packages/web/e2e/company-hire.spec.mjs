/**
 * Hiring takes only a name (library/organization/src/web/company/employee-dialogs.tsx), end to end:
 *
 * 1. An organization with its CEO alone: its chart leads to the first hire.
 * 2. A name and Hire: the newcomer stands on the chart under the CEO, with an id made from the
 *    name that nobody was asked for.
 * 3. A second one of the same name is hired too, with a number behind its id.
 */
import { test, expect, request } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
// Unique per run: the organization and the persisted work mode belong to the user.
const U = `hire_${Date.now().toString(36)}`;
const ORG = "co_harbour";

test("a new employee takes only a name", async ({ page }) => {
  const admin = await request.newContext();
  await login(admin, ADMIN_ID, ADMIN_PASSWORD);
  const mode = await admin.put(`${BASE}/api/admin/settings`, { data: { companyMode: true } });
  expect(mode.ok(), "enable company mode").toBeTruthy();
  await admin.dispose();

  await provisionAndLogin(page.request, U, "password123");
  const [{ projectId }] = (await (await page.request.get(`${BASE}/api/projects`)).json()).projects;
  const api = (path) => `${BASE}/api/projects/${projectId}${path}`;
  const models = {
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
  };
  expect((await page.request.put(api("/models"), { data: models })).ok(), "models").toBeTruthy();
  const made = await page.request.post(api("/organizations"), {
    data: { orgId: ORG, name: "Harbour", mission: "Keep the tide table right.", timezone: "UTC" },
  });
  expect(made.status(), await made.text()).toBe(201);

  await page.goto(`/org/${projectId}/${ORG}/chart`);
  await page.getByRole("button", { name: "招募第一位员工" }).click();
  const dialog = page.getByRole("dialog");
  const name = dialog.getByRole("textbox", { name: "名字" });
  const hire = dialog.getByRole("button", { name: /^招募/ });
  await expect(name).toBeFocused();
  await expect(dialog.getByLabel("Agent id")).toHaveCount(0);
  await hire.click();
  await expect(dialog.getByText("请给新员工起个名字。")).toBeVisible();

  await name.fill("Wren Writer");
  await hire.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-org-person="wren_writer"]')).toContainText("Wren Writer");
  const chart = await (await page.request.get(api(`/organizations/${ORG}/chart`))).json();
  expect(chart.employees.find((e) => e.agentId === "wren_writer")).toMatchObject({
    name: "Wren Writer",
    title: "员工",
    reportsTo: `${ORG}_ceo`,
  });

  await page.getByRole("button", { name: "招募员工" }).click();
  await name.fill("Wren Writer");
  await hire.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-org-person="wren_writer_2"]')).toBeVisible();
});
