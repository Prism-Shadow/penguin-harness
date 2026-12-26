/**
 * The menus of the window itself (the sidebar's and its top row's) close as the page changes.
 *
 * - Given a row's menu, opened with the mouse, by its "…" or with a key, when Back is pressed, then no
 *   menu is over the page that comes, a letter runs none of its entries, and what is typed is in that
 *   page's message box.
 * - Given the Project menu, when Back is pressed, then it is gone too.
 * - Given a dialog opened from the sidebar (Delete, Rename with the old name, New workspace), when Back
 *   is pressed, then it is gone, nothing was done, and what is typed is in the page's message box.
 * - Given Rename with a new name typed, when Back is pressed, then the person is asked first; Discard
 *   goes back without the dialog.
 */
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MENU = '[role="menu"], [data-slot="popover-content"]';

let id;
test.beforeEach(async ({ page }) => {
  const user = `windowmenu_${randomUUID().slice(0, 8)}`;
  await provisionAndLogin(page.request, user, "password123");
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true, lang: "en" });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const model = { provider: "custom", modelId: "claude-4-8" };
  const at = { baseUrl: process.env.MOCK_URL, contextWindow: 200000, apiKey: "sk-mock" };
  await page.request.put(`${project}/models`, {
    data: { defaultModel: model, models: [{ ...model, ...at }] },
  });
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, { data: model });
  id = (await made.json()).session.sessionId;
});

const sidebar = (page) => page.locator("aside").first();
const row = (page) => sidebar(page).locator(`[data-session-id="${id}"]`);
const more = (page) =>
  sidebar(page)
    .locator("li", { has: page.locator(`[data-session-id="${id}"]`) })
    .last()
    .locator('[data-sidebar="menu-action"]')
    .first();
const pane = (page, of) => page.locator(`[data-workspace-page="${of}"][data-pane]`);

/** On App Center, come to from the conversation. */
async function apps(page) {
  await page.goto(`${BASE}/chat/${id}`);
  await expect(pane(page, `chat:${id}`)).toBeVisible();
  await sidebar(page).getByText("App Center", { exact: true }).click();
  await expect(pane(page, "catalog")).toBeVisible();
}

const WAYS = {
  "a right-click": (page) => row(page).click({ button: "right" }),
  "its … button": async (page) => {
    await row(page).hover();
    await more(page).click();
  },
  "a key": (page) => more(page).press("Enter"),
};
for (const [way, open] of Object.entries(WAYS))
  test(`a row's menu, opened with ${way}, closes on Back and runs nothing`, async ({ page }) => {
    await apps(page);
    await open(page);
    await expect(page.locator('[role="menu"][data-open]').first()).toBeVisible();
    const asked = [];
    page.on("request", (r) => r.method() !== "GET" && asked.push(`${r.method()} ${r.url()}`));

    await page.goBack();
    await expect(pane(page, `chat:${id}`)).toBeVisible();
    await expect(page.locator(MENU)).toHaveCount(0);
    await page.keyboard.type("a word");
    await expect(page.locator('[data-pane] [data-slot="composer"] textarea')).toHaveValue("a word");
    expect(asked.filter((line) => /archive|DELETE|PATCH .*\/sessions\//.test(line))).toEqual([]);
    await expect(row(page)).toBeVisible();
  });

test("the Project menu closes on Back", async ({ page }) => {
  await apps(page);
  await sidebar(page).locator('[aria-haspopup="menu"], [aria-haspopup="dialog"]').first().click();
  await expect(page.locator(MENU).first()).toBeVisible();
  await page.goBack();
  await expect(pane(page, `chat:${id}`)).toBeVisible();
  await expect(page.locator(MENU)).toHaveCount(0);
});

const rowEntry = (name) => async (page) => {
  await row(page).click({ button: "right" });
  await page.getByRole("menuitem", { name }).click();
};
const DIALOGS = {
  Delete: rowEntry(/^Delete/),
  Rename: rowEntry(/^Rename/),
  "New workspace": (page) => sidebar(page).getByRole("button", { name: "New workspace" }).click(),
};
const DIALOG = '[role="dialog"], [role="alertdialog"]';
DIALOGS["Delete, by keys,"] = async (page) => {
  await more(page).press("Enter");
  await page.getByRole("menuitem", { name: /^Delete/ }).press("Enter");
};
DIALOGS["New workspace, by a key,"] = (page) =>
  sidebar(page).getByRole("button", { name: "New workspace" }).press("Enter");
for (const [name, open] of Object.entries(DIALOGS))
  test(`${name} opened from the sidebar closes on Back and does nothing`, async ({ page }) => {
    await apps(page);
    await open(page);
    await expect(page.locator(DIALOG)).toBeVisible();
    await page.goBack();
    await expect(pane(page, `chat:${id}`)).toBeVisible();
    await expect(page.locator(DIALOG)).toHaveCount(0);
    await expect(row(page)).toBeVisible();
    await page.keyboard.type("on we go");
    await expect(
      pane(page, `chat:${id}`).getByRole("textbox", { name: "Message" }).first(),
    ).toHaveValue("on we go");
  });

test("a new name typed in the sidebar's Rename is asked about on Back", async ({ page }) => {
  await apps(page);
  await DIALOGS.Rename(page);
  await page.locator("#rename-session").fill("Harbour");
  await page.goBack();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(page.locator("#rename-session")).toHaveValue("Harbour");
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: /discard/i })
    .click();
  await expect(pane(page, `chat:${id}`)).toBeVisible();
  await expect(page.locator(DIALOG)).toHaveCount(0);
});
