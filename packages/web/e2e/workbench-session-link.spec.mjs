import { expect, test } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

async function setup(request, name) {
  await provisionAndLogin(request, name + process.pid, "password123");
  await setAccountPrefs(request, { lang: "en", currency: "USD" });
  const { projects } = await (await request.get("/api/projects")).json();
  const project = projects[0].projectId;
  const base = "/api/projects/" + project;
  const model = { provider: "custom", modelId: "claude-bento-first" };
  const pricing = { cacheRead: 5, cacheWrite: 10, output: 100 };
  await expect(
    await request.put(base + "/models", {
      data: {
        defaultModel: model,
        models: [{ ...model, apiKey: "sk-test", baseUrl: process.env.MOCK_URL, pricing }],
      },
    }),
  ).toBeOK();
  return { project, base };
}

// App Center opens the selected ticket's conversation in place. A standalone Slides page
// opens its own conversation in another tab without losing the text the user is writing.
test("Support reopens the selected question's conversation and cost", async ({ page }) => {
  const { request } = page;
  const { base } = await setup(request, "supportlink");
  await expect(
    await request.post(base + "/agents/default_agent/plugins", {
      data: { names: ["penguin-support"] },
    }),
  ).toBeOK();
  await page.goto("/apps");
  await page.locator('li[data-app="default_agent/support"] > button').first().click();
  const app = page.frameLocator("iframe[src*='/workbenches/support/ui/']:visible");
  const ask = async (text) => {
    await app.locator("#new").click();
    await app.locator("#create textarea").fill(text);
    await app.locator("#submit").click();
    await expect(app.locator("#messages")).toContainText("Served by");
    await app.locator("#close").click();
  };
  await ask("How do I resume a chat?");
  await ask("Where are my files?");
  const url = base + "/agents/default_agent/workbenches/support/api/tickets";
  const { tickets } = await (await request.get(url)).json();
  const { id, sessionId } = tickets[1];
  await app.locator('[data-ticket="' + id + '"]').click();
  const link = app.locator("#session");
  const cost = async () =>
    (await (await request.get(base + "/usage/sessions/" + sessionId)).json()).usage.cost;
  const first = await cost();
  await expect(link).toContainText("$" + first.toFixed(3));
  // Continue the Session outside Support: the ticket itself does not change.
  await expect(
    await request.post("/api/sessions/" + sessionId + "/tasks", {
      data: { input: [{ type: "text", text: "Continue in chat" }] },
    }),
  ).toBeOK();
  await expect.poll(cost).toBeGreaterThan(first);
  await expect(link).toContainText("$" + (await cost()).toFixed(3));
  await expect(link).toContainText("Archived conversation");
  await link.click();
  await expect(page).toHaveURL((url) => url.pathname === "/chat/" + sessionId);
  // It is still archived. Only an explicit unarchive should put it in the sidebar.
  await page.getByRole("button", { name: "Unarchive", exact: true }).click();
  await expect(page.locator("[data-pane]")).toContainText("How do I resume a chat?");
});

test("Slides links the deck's conversation only on its own Agent", async ({ page }) => {
  const { request } = page;
  const { project, base } = await setup(request, "slideslink");
  await expect(
    await request.post(base + "/agents", { data: { agentId: "editor", name: "Editor" } }),
  ).toBeOK();
  const app = page.frameLocator("iframe[src*='/workbenches/slides/ui/']:visible");
  const link = app.locator("#session");
  const start = async (agent) => {
    const api = base + "/agents/" + agent;
    await expect(
      await request.post(api + "/plugins", { data: { names: ["use-bento-slides"] } }),
    ).toBeOK();
    await page.goto("/app/" + project + "/" + agent + "/slides/main");
    await app.locator("#start-sample").click();
    await app.locator("#prompt").fill("Check the cover");
    await app.locator("#send").click();
    await expect(app.locator("#talk .turn-state")).toHaveText("Completed");
    const wb = api + "/workbenches/slides/api";
    const { decks } = await (await request.get(wb + "/decks")).json();
    const { sessionId } = await (await request.get(wb + "/ask?deck=" + decks[0].id)).json();
    const { usage } = await (await request.get(base + "/usage/sessions/" + sessionId)).json();
    await expect(link).toContainText("$" + usage.cost.toFixed(3));
    await expect(link).toHaveJSProperty("pathname", "/chat/" + sessionId);
    return sessionId;
  };
  const first = await start("default_agent");
  const second = await start("editor");
  expect(second).not.toBe(first);

  // The last Project in the shell differs from the one the deck belongs to.
  const other = project + "_other";
  await expect(await request.post("/api/projects", { data: { projectId: other } })).toBeOK();
  await page.evaluate((id) => localStorage.setItem("penguin.lastProjectId", id), other);
  await app.locator("#prompt").fill("Keep this unfinished thought");
  const [chat] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
  await expect(chat).toHaveURL((url) => url.pathname === "/chat/" + second);
  await expect(chat.getByRole("button", { name: "Unarchive", exact: true })).toBeVisible();
  await chat.close();
  await expect(app.locator("#prompt")).toHaveValue("Keep this unfinished thought");
  expect(await page.evaluate(() => localStorage.getItem("penguin.lastProjectId"))).toBe(other);

  await app.locator("#rail-reset").click();
  await expect(link).toBeHidden();
  // The two sample files have the same name. Even a stale selection from the other
  // page must not bring back its link or amount.
  const stale = await app.locator("#rail-title").evaluate(async (_, id) => {
    const sdk = await import("../sdk/workbench.js");
    return new Promise((resolve) => {
      const close = sdk.followSessionLink(id, (value) => {
        close();
        resolve(value);
      });
    });
  }, first);
  expect(stale).toBeNull();
});
