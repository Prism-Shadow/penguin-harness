/**
 * Company mode: a chat closed in the sidebar's Temporary group stays closed when the page is
 * reloaded with that chat open. It is listed again once the reader comes to it again: opened from
 * its ticket, gone back to, or opened in a new tab, there also when that tab is reloaded before
 * the chat has loaded. All but the new tab goes on inside the app, whose left pages stay mounted.
 *
 * Standalone spec: shares one server with the other specs, so it registers its own user.
 */
import { test, expect, request } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const ORG = "harbour";
const TITLE = "Print the tables";

test("a chat closed in the Temporary group is listed again only by coming to it", async ({
  page,
}) => {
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
    title: TITLE,
    goal: "A page for each month.",
    owner: `agent:${ORG}_ceo`,
  });
  const { sessionId } = await post(`/${ORG}/tickets/${ticketId}/start`, { message: "Start." });

  const sidebar = page.getByRole("complementary");
  const group = sidebar.getByRole("button", { name: /^Temporary/ });
  const conversation = page.getByPlaceholder(/Type a message/).filter({ visible: true });
  const closeAll = async () => {
    await sidebar.getByRole("button", { name: "Close all", exact: true }).click();
    await expect(group).toHaveCount(0);
  };
  const toTickets = async () => {
    await sidebar.getByRole("link", { name: "Tickets", exact: true }).click();
    await expect(page.locator("[data-ticket-card]").filter({ visible: true })).toHaveCount(1);
    await expect(conversation).toHaveCount(0);
  };
  const openFromTicket = async () => {
    await toTickets();
    await page.locator("[data-ticket-card]").click();
    const dialog = page.getByRole("dialog", { name: TITLE });
    const sessions = dialog.getByRole("button", { name: /^Ticket sessions/ });
    if ((await sessions.getAttribute("aria-expanded")) !== "true") await sessions.click();
    await dialog.getByRole("button", { name: `${TITLE} #1`, exact: true }).click();
    await expect(page).toHaveURL(`${BASE}/chat/${sessionId}`);
    await expect(conversation).toBeVisible();
  };

  await page.goto(`${BASE}/org/${projectId}/${ORG}`);
  await openFromTicket();
  await expect(group).toBeVisible();

  // Closed while it is open, it stays closed over reloads.
  await closeAll();
  for (let reload = 0; reload < 2; reload++) {
    await page.reload();
    await expect(conversation).toBeVisible();
    await expect(group).toHaveCount(0);
  }

  await openFromTicket();
  await expect(group).toBeVisible();

  await closeAll();
  await toTickets();
  await page.goBack();
  await expect(conversation).toBeVisible();
  await expect(group).toBeVisible();

  await closeAll();
  const tab = await page.context().newPage();
  await tab.goto(`${BASE}/chat/${sessionId}`, { waitUntil: "commit" });
  await tab.reload();
  await expect(
    tab.getByRole("complementary").getByRole("button", { name: /^Temporary/ }),
  ).toBeVisible();
});
