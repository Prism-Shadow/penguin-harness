/**
 * Company mode: a chat closed in the sidebar's Temporary group stays closed when the page is
 * reloaded with that chat open. Opened again from elsewhere, it is listed again.
 *
 * Standalone spec: shares one server with the other specs, so it registers its own user.
 */
import { test, expect, request } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const ORG = "harbour";

test("a chat closed in the Temporary group stays closed after a reload", async ({ page }) => {
  const admin = await request.newContext();
  await login(admin, ADMIN_ID, ADMIN_PASSWORD);
  const on = await admin.put(`${BASE}/api/admin/settings`, { data: { companyMode: true } });
  expect(on.ok(), "enable company mode").toBeTruthy();
  await admin.dispose();

  await provisionAndLogin(page.request, `closedchat_${Date.now().toString(36)}`, "password123");
  await setAccountPrefs(page.request, { lang: "en", workMode: "company" });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const { projectId } = projects[0];
  const api = `${BASE}/api/projects/${projectId}`;
  const model = { provider: "custom", modelId: "claude-4-8" };
  const put = await page.request.put(`${api}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const post = async (path, data) => {
    const res = await page.request.post(`${api}/organizations${path}`, { data });
    expect(res.ok(), `${path}: ${await res.text()}`).toBeTruthy();
    return res.json();
  };
  await post("", { orgId: ORG, name: "Harbour", mission: "Tide tables for small boats." });
  const { ticketId } = await post(`/${ORG}/tickets`, {
    title: "Print the tables",
    goal: "A page for each month.",
    owner: `agent:${ORG}_ceo`,
  });
  const { sessionId } = await post(`/${ORG}/tickets/${ticketId}/start`, { message: "Start." });

  const group = page.getByRole("complementary").getByRole("button", { name: /^Temporary/ });
  const conversation = page.getByPlaceholder(/Type a message/);
  // The organization's own page first: the sidebar shows the one last opened.
  await page.goto(`${BASE}/org/${projectId}/${ORG}`);
  await expect(
    page.getByRole("complementary").getByRole("link", { name: "Tickets" }),
  ).toBeVisible();
  await page.goto(`${BASE}/chat/${sessionId}`);
  await expect(group).toBeVisible();

  await page
    .getByRole("complementary")
    .getByRole("button", { name: "Close all", exact: true })
    .click();
  await expect(group).toHaveCount(0);
  await page.reload();
  await expect(conversation).toBeVisible();
  await expect(group).toHaveCount(0);

  // Another page and back is a visit of its own.
  await page.goto(`${BASE}/settings`);
  await page.goto(`${BASE}/chat/${sessionId}`);
  await expect(group).toBeVisible();
});
