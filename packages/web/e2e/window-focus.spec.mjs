/**
 * Where the focus is once a window has closed. Someone who works with the keyboard goes on from
 * there, and an Enter that lands on another button does something they never asked for:
 *
 * - After Rename from a row's "…" button the focus is on that button, whether the window was saved
 *   with the mouse or left by a press beside it. The menu has faded with its entries by then.
 * - Enter held down as it saves does not open that menu again.
 * - What is typed right after Escape is in the message box, while the window still fades.
 * - After deleting a conversation it is on a row of the list, not on a button pressed before.
 * - After New group from the second page of an app's menu it is on the app.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;

const sidebar = (page) => page.locator("aside").first();
const row = (page, id) => sidebar(page).locator(`[data-session-id="${id}"]`);
const more = (page, id) =>
  sidebar(page)
    .locator("li", { has: page.locator(`[data-session-id="${id}"]`) })
    .last()
    .getByRole("button", { name: "More actions", includeHidden: true });
const entry = (page, name) =>
  page.locator('[role="menu"][data-open]').getByRole("menuitem", { name });

/** Two titled conversations; the ids, the last one first in the list. */
async function open(page, user) {
  await provisionAndLogin(page.request, user, "password123");
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [{ provider: "custom", modelId: "claude-4-8", apiKey: "sk-mock", baseUrl: MOCK }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const ids = [];
  for (const title of ["Tides", "Lanterns"]) {
    const made = await page.request.post(`${project}/agents/default_agent/sessions`, { data: {} });
    expect(made.ok(), await made.text()).toBeTruthy();
    const { sessionId } = (await made.json()).session;
    await page.request.patch(`${BASE}/api/sessions/${sessionId}`, { data: { title } });
    ids.unshift(sessionId);
  }
  await page.goto(`${BASE}/chat/new`);
  await expect(row(page, ids[1])).toBeVisible();
  return ids;
}

test("after Rename from a row's … button, the focus is on that button", async ({ page }) => {
  const [id] = await open(page, "focusrename");
  const dialog = page.getByRole("dialog");
  const rename = async () => {
    await row(page, id).hover();
    await more(page, id).click();
    await entry(page, "Rename").click();
    await expect(dialog.getByRole("textbox")).toBeFocused();
  };
  await rename();
  await page.keyboard.type("Lamps");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(page, id)).toContainText("Lamps");
  await expect(more(page, id)).toBeFocused();

  await rename();
  await page.mouse.click(8, 400);
  await expect(dialog).toHaveCount(0);
  await expect(more(page, id)).toBeFocused();
});

test("Enter held down as it saves a name does not open the menu again", async ({ page }) => {
  const [id] = await open(page, "focusheld");
  await more(page, id).focus();
  await page.keyboard.press("Enter");
  await entry(page, "Rename").press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox")).toBeFocused();
  await page.keyboard.type("Lamps");
  // Pressed once and held: each further press of a key that is down is a repeat.
  await page.keyboard.down("Enter");
  const until = Date.now() + 1500;
  while (Date.now() < until) {
    await page.keyboard.down("Enter");
    await page.waitForTimeout(30);
  }
  await expect(dialog).toHaveCount(0);
  await expect(more(page, id)).toBeFocused();
  await expect(page.locator('[role="menu"]')).toHaveCount(0);
  await page.keyboard.up("Enter");
  // The next press is a press.
  await page.keyboard.press("Enter");
  await expect(entry(page, "Rename")).toBeVisible();
});

test("what is typed right after Escape is in the message box", async ({ page }) => {
  const [id] = await open(page, "focustype");
  const message = page.locator('[data-pane] [data-slot="composer"] textarea');
  await message.fill("See ");
  await row(page, id).click({ button: "right" });
  await entry(page, "Rename").click();
  await expect(page.getByRole("dialog").getByRole("textbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.type("you there");
  await expect(message).toHaveValue("See you there");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(message).toBeFocused();
});

test("after deleting a conversation the focus is on the next row", async ({ page }) => {
  const [id, other] = await open(page, "focusdelete");
  // A button pressed before: the focus must not come back to it.
  await sidebar(page).getByRole("button", { name: "List options" }).click();
  await page.keyboard.press("Escape");
  await row(page, id).hover();
  await more(page, id).click();
  await entry(page, "Delete").click();
  const ask = page.getByRole("alertdialog");
  await ask.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(ask).toHaveCount(0);
  await expect(row(page, id)).toHaveCount(0);
  await expect(row(page, other)).toBeFocused();
});

test("after New group from an app's menu the focus is on the app", async ({ page }) => {
  await open(page, "focusapps");
  await page.goto(`${BASE}/apps`);
  const app = page.locator("main li[data-app] button").first();
  await app.focus();
  await page.keyboard.press("Shift+F10");
  await entry(page, "Move to…").click();
  await entry(page, "New group…").click();
  await expect(page.getByRole("dialog").getByRole("textbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(app).toBeFocused();
});

test("after an app is put into a new group the focus is on the group", async ({ page }) => {
  await open(page, "focusgroup");
  await page.goto(`${BASE}/apps`);
  await page.locator("main li[data-app] button").first().focus();
  await page.keyboard.press("Shift+F10");
  await entry(page, "Move to…").click();
  await entry(page, "New group…").click();
  const form = page.getByRole("dialog");
  await form.getByRole("textbox").fill("Notebooks");
  await form.getByRole("checkbox", { checked: false }).first().check();
  await form.getByRole("button", { name: "Create", exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator("main li[data-folder] button").first()).toBeFocused();
});
