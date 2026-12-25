/**
 * Where the focus is once a window has closed. Someone who works with the keyboard goes on from
 * there, and an Enter that lands on another button does something they never asked for:
 *
 * - After Rename from a row's "…" button, opened with a key, the focus is on that button, whether the
 *   window was saved with the mouse or left by a press beside it. The menu has faded with its entries
 *   by then.
 * - Opened with the mouse, the words go on in the message box that had the focus. With none, what is
 *   typed presses nothing: no Space on the button, no letter that archives.
 * - Enter held down as it saves does not open that menu again.
 * - What is typed right after Escape is in the message box, while the window still fades.
 * - So it is after every kind of popup, with Escape and the first key in the same moment: a menu, a
 *   popover, a search window. Escape pressed twice there leaves the page behind it alone.
 * - After deleting a conversation it is on a row of the list, not on a button pressed before; with the
 *   mouse it is on no row, where a Space would open that conversation.
 * - After New group from the second page of an app's menu it is on the app.
 * - Choosing a picture opens the crop window with the focus on its zoom, and Tab stays in it.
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
    await more(page, id).focus();
    await page.keyboard.press("Enter");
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

/** Types on, and says what came of it: nothing may have been asked of the server, or opened. */
async function typesOn(page, words) {
  const asked = [];
  const heard = (request) => {
    if (request.method() !== "GET") asked.push(`${request.method()} ${request.url()}`);
  };
  const at = page.url();
  page.on("request", heard);
  await page.keyboard.type(words, { delay: 30 });
  await page.waitForTimeout(500);
  page.off("request", heard);
  await expect(page.locator('[role="menu"], [role="dialog"], [role="alertdialog"]')).toHaveCount(0);
  expect(page.url()).toBe(at);
  return asked.filter((line) => /archive|DELETE|PATCH/.test(line));
}

test("the words go on in the message box after a row's … button was pressed", async ({ page }) => {
  const [id] = await open(page, "focuswords");
  const message = page.locator('[data-pane] [data-slot="composer"] textarea');
  await message.fill("Hello ");
  // Its first menu, and one after it.
  for (const words of ["is all", " and more"]) {
    const before = await message.inputValue();
    await row(page, id).hover();
    await more(page, id).click();
    await entry(page, "Rename").click();
    await expect(page.getByRole("dialog").getByRole("textbox")).toBeFocused();
    await page.keyboard.press("Escape");
    expect(await typesOn(page, words)).toEqual([]);
    await expect(message).toHaveValue(before + words);
  }
  await row(page, id).hover();
  // The last two have an entry that puts the focus somewhere itself.
  const buttons = [
    more(page, id),
    sidebar(page).getByRole("button", { name: "List options" }),
    page.getByRole("button", { name: "More input options" }),
  ];
  for (const button of buttons) {
    await button.click();
    await expect(page.locator('[role="menu"][data-open]')).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await typesOn(page, " a")).toEqual([]);
  }
  // The same button closes its menu as well.
  await more(page, id).hover();
  await page.mouse.down();
  await page.mouse.up();
  await expect(entry(page, "Rename")).toBeVisible();
  await page.mouse.down();
  await page.mouse.up();
  // A press closes it a frame later, unlike Escape.
  await expect(page.locator('[role="menu"][data-open]')).toHaveCount(0);
  expect(await typesOn(page, " a")).toEqual([]);
  await expect(message).toHaveValue("Hello is all and more a a a a");
  await expect(row(page, id)).toBeVisible();
});

test("the words go on in the message box after a window or list opened with the mouse", async ({
  page,
}) => {
  await open(page, "focuswindows");
  const composer = page.locator('[data-pane] [data-slot="composer"]');
  const message = composer.locator("textarea");
  const popup = page.locator('[role="dialog"][data-open]');
  const escape = () => page.keyboard.press("Escape");
  const workspace = sidebar(page).getByRole("button", { name: "New workspace" });
  const ways = [
    [workspace, escape],
    [workspace, () => popup.getByRole("button", { name: "Cancel" }).click()],
    [page.locator('[data-slot="window-nav"]').getByRole("button", { name: /^Search/ }), escape],
    [page.locator("[data-pane]").getByRole("button", { name: /claude-4-8/ }), escape],
  ];
  await message.fill("Hello");
  for (const [button, close] of ways) {
    const before = await message.inputValue();
    await button.click();
    await expect(popup).toBeVisible();
    await expect(message).not.toBeFocused();
    await close();
    await expect(popup).toHaveCount(0);
    expect(await typesOn(page, " a")).toEqual([]);
    await expect(message).toHaveValue(before + " a");
  }
  // Opened by a key, its button has the focus again, and a Space there opens it.
  await workspace.focus();
  await page.keyboard.press("Enter");
  await expect(popup).toBeVisible();
  await escape();
  await expect(workspace).toBeFocused();
});

test("what is typed after a row's … button presses nothing without a field", async ({ page }) => {
  const [id] = await open(page, "focusnofield");
  await page.goto(`${BASE}/agents`);
  await expect(row(page, id)).toBeVisible();
  await page.evaluate(() => document.activeElement?.blur());
  for (const leave of ["the menu", "Rename", "Delete"]) {
    await row(page, id).hover();
    await more(page, id).click();
    await expect(entry(page, "Rename")).toBeVisible();
    if (leave !== "the menu") {
      await entry(page, leave).click();
      const asked = () => document.activeElement.closest('[role="dialog"], [role="alertdialog"]');
      await page.waitForFunction(asked);
    }
    await page.keyboard.press("Escape");
    expect(await typesOn(page, " a d"), leave).toEqual([]);
    await expect(row(page, id)).toBeVisible();
  }
  await sidebar(page).getByRole("button", { name: "List options" }).click();
  await expect(page.locator('[role="menu"][data-open]')).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await typesOn(page, " a d")).toEqual([]);
});

test("the first letter typed as Rename is pressed is the new name's", async ({ page }) => {
  const [id] = await open(page, "focusfirst");
  const message = page.locator('[data-pane] [data-slot="composer"] textarea');
  await message.fill("Hello ");
  await row(page, id).hover();
  await more(page, id).click();
  await entry(page, "Rename").hover();
  // One after the other without a pause: a frame lies between the press and the first letter at most.
  await Promise.all([page.mouse.down(), page.mouse.up(), page.keyboard.type("Lamps")]);
  await expect(page.getByRole("dialog").getByRole("textbox")).toHaveValue("Lamps");
  await expect(message).toHaveValue("Hello ");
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

test("Escape and the first key in one moment: no key is lost, whatever was open", async ({
  page,
}) => {
  await open(page, "focusatonce");
  const pane = page.locator("[data-pane]");
  const message = pane.locator('[data-slot="composer"] textarea');
  const popup = page.locator(
    '[data-base-ui-portal] :is([role="dialog"], [role="menu"])[data-open]',
  );
  const buttons = [
    pane.getByRole("button", { name: /claude-4-8/ }),
    page.getByRole("button", { name: "More input options" }),
    page.locator('[data-slot="window-nav"]').getByRole("button", { name: /^Search/ }),
    sidebar(page).getByRole("button", { name: "New workspace" }),
    sidebar(page).getByRole("button", { name: "List options" }),
  ];
  await message.fill("Hello");
  for (const button of buttons) {
    // More than once: which frame of the fade a key meets is chance.
    for (let round = 0; round < 3; round++) {
      const before = await message.inputValue();
      await button.click();
      await expect(popup).toBeVisible();
      await expect(message).not.toBeFocused();
      await Promise.all([page.keyboard.press("Escape"), page.keyboard.type(" a")]);
      await expect(message).toHaveValue(before + " a");
      await expect(popup).toHaveCount(0);
    }
  }
});

test("Escape pressed twice closes a list in Settings, and not Settings", async ({ page }) => {
  await open(page, "focustwice");
  await page.goto(`${BASE}/settings/general`);
  const list = page.locator('[data-slot="select-content"][data-open]');
  const control = page.locator('main [data-slot="select-trigger"]').first();
  for (let round = 0; round < 3; round++) {
    await control.click();
    await expect(list).toBeVisible();
    await Promise.all([page.keyboard.press("Escape"), page.keyboard.press("Escape")]);
    await expect(control).toBeFocused();
    await expect(page).toHaveURL(/\/settings\/general/);
    await expect(page.locator('[data-slot="select-content"]')).toBeHidden();
  }
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/\/settings/);
});

test("after deleting a conversation the focus is on the next row", async ({ page }) => {
  const [id, other] = await open(page, "focusdelete");
  // A button pressed before: the focus must not come back to it.
  await sidebar(page).getByRole("button", { name: "List options" }).click();
  const menu = page.locator('[role="menu"][data-open]');
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await more(page, id).focus();
  await page.keyboard.press("Enter");
  await entry(page, "Delete").press("Enter");
  const ask = page.getByRole("alertdialog");
  await ask.getByRole("button", { name: "Delete", exact: true }).press("Enter");
  await expect(ask).toHaveCount(0);
  await expect(row(page, id)).toHaveCount(0);
  await expect(row(page, other)).toBeFocused();
});

test("after deleting one with the mouse a Space opens no other", async ({ page }) => {
  const [id, other] = await open(page, "focusdeletemouse");
  await page.goto(`${BASE}/agents`);
  await row(page, id).hover();
  await more(page, id).click();
  await entry(page, "Delete").click();
  const ask = page.getByRole("alertdialog");
  await ask.getByRole("button", { name: "Delete", exact: true }).click();
  // At once, as the question fades and the row leaves: the letters before the Space count as well.
  const others = (lines) => lines.filter((line) => !line.includes(id));
  expect(others(await typesOn(page, "so a b"))).toEqual([]);
  await expect(ask).toHaveCount(0);
  await expect(row(page, id)).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await typesOn(page, " a")).toEqual([]);
  await expect(row(page, other)).toBeVisible();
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
  await form.getByRole("button", { name: "Create", exact: true }).press("Enter");
  await expect(form).toHaveCount(0);
  await expect(page.locator("main li[data-folder] button").first()).toBeFocused();
});

test("the window that crops a chosen picture has the focus, and Tab stays in it", async ({
  page,
}) => {
  await open(page, "focuscrop");
  // Asked for long before the press: one that opens just after the asking is not handed over.
  const chooser = page.waitForEvent("filechooser");
  await page.goto(`${BASE}/settings/account`);
  const change = page.getByRole("button", { name: "Change avatar" });
  await change.focus();
  await page.keyboard.press("Enter");
  const picture = await change.screenshot();
  await (await chooser).setFiles({ name: "me.png", mimeType: "image/png", buffer: picture });
  const crop = page.getByRole("dialog", { name: "Crop avatar" });
  await expect(crop.getByRole("slider", { name: "Zoom", exact: true })).toBeFocused();
  for (const name of ["Cancel", "Use this", "Close"]) {
    await page.keyboard.press("Tab");
    await expect(crop.getByRole("button", { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(crop.getByRole("slider")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(crop).toHaveCount(0);
  await expect(change).toBeFocused();
});
