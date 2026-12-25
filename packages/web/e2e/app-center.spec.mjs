/**
 * End-to-end tests for the App Center (/apps), against the real server (locale en).
 *
 * - The admin's default Project lists the shipped Support workbench as a tile with its own icon,
 *   served by the icon route. A click opens it windowed over the grid; Back returns to the grid
 *   with the tile marked running, and the tile brings back the same frame;
 *   the window's close returns to the grid; "Open full screen" in the tile's menu opens the full
 *   page, whose exit comes back to the App Center. Manage apps opens the Plugin Market. Workbench settings can open a hidden workbench.
 * - With three workbenches of a fresh account's Agent: a real pointer drag of one tile onto the
 *   middle of another rings the target while it hovers and makes a folder on release, which
 *   opens as a panel over the grid; the menu moves a tile backward; the arrangement outlives a
 *   reload; restoring the default order asks first and then clears it. After several pages of
 *   navigation inside a grouped app, its close button still returns directly to its tile.
 * - With long Apps and Workspaces lists, the desktop wheel and phone swipe scroll both groups
 *   from end to end. Keyboard navigation, search, folding and workspace paging stay reachable.
 * - The header's New group makes a folder of the apps checked in its dialog, under the name
 *   typed there, at the first checked app's place.
 * - An old folder containing the built-in Files tile still opens a separately installed Files app.
 * - An app opened from a group stays open, with the mouse and with Enter: the group's panel goes
 *   with its page and leaves the address alone. Back finds the group open, App Center's own row
 *   finds none, and Escape or a press beside the panel takes the group out of the address.
 * - Closed, or left with Back, an app opened from a group gives way to that group, with the focus on
 *   its card: a system app's page as an app's window, and also while another app is open.
 * - A system app's tile opens its own page, where the nav keeps the App Center lit.
 */
import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin, userFor } from "./auth.mjs";
import { shortcutsButton } from "./shortcuts.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { zip } from "./workbench-zip.mjs";

const BASE = process.env.BASE_URL;
const SUPPORT = "/agents/penguin_support?tab=workbenches";

/** The Workbenches sub-page of Support's Agent, which lists the workbench's row. */
async function openSupportRow(page) {
  await page.goto(`${BASE}${SUPPORT}`);
}

test("the App Center opens Support windowed or full screen, and a hidden workbench remains accessible from settings", async ({
  page,
}) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });

  await page.goto(`${BASE}/apps`);
  const grid = page.getByRole("list", { name: "App Center" });
  const tile = grid.getByRole("button", { name: /^Support/ });
  await expect(tile).toBeVisible();
  await expect(tile).not.toHaveAttribute("aria-disabled", "true", { timeout: 30_000 });
  // Its card with its own artwork.
  await expect(tile.locator(".pk-app-icon")).toBeVisible();

  await tile.click();
  await expect(page).toHaveURL(/\/apps\?app=penguin_support%2Fsupport$/);
  const appWindow = page.getByRole("region", { name: "Support" });
  await expect(appWindow.locator("iframe")).toBeVisible();
  // Left for the grid, the app keeps running: the frame it comes back with is the same element.
  await appWindow.locator("iframe").evaluate((frame) => {
    frame.dataset.e2eKept = "yes";
  });
  await page.goBack();
  await expect(page).toHaveURL(`${BASE}/apps`);
  await expect(grid.getByRole("button", { name: /^Support, .+, Running$/ })).toBeVisible();
  await tile.click();
  await expect(appWindow.locator('iframe[data-e2e-kept="yes"]')).toBeVisible();
  await page
    .getByRole("navigation", { name: "Apps", exact: true })
    .getByRole("listitem")
    .filter({ has: page.locator('[data-app-row="penguin_support/support"]') })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(page).toHaveURL(`${BASE}/apps`);
  await expect(grid.getByRole("button", { name: /^Support, .+, Running$/ })).toHaveCount(0);

  await tile.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open full screen" }).click();
  await expect(page).toHaveURL(/\/app\/default_project\/penguin_support\/support$/);
  await page.getByRole("button", { name: "Exit full screen" }).click();
  // Out of full screen the app is there, in its window, and the grid is one step back.
  await expect(page).toHaveURL(/\/apps\?app=penguin_support%2Fsupport$/);
  await expect(appWindow.locator("iframe")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(`${BASE}/apps`);

  await tile.click();
  const apps = page.getByRole("navigation", { name: "Apps", exact: true });
  await apps.getByRole("button", { name: "Manage apps" }).click();
  await expect(page).toHaveURL(`${BASE}/plugins`);
  await page.goto(`${BASE}/apps`);
  await tile.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Hide from the App Center" }).click();
  await expect(tile).toHaveCount(0);
  let restored = false;
  try {
    await openSupportRow(page);
    const row = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: "Open workbench Support", exact: true }) });
    await expect(row.getByRole("switch")).toBeVisible();
    const title = row.getByRole("button", { name: /^Support(?: |$)/ });
    await title.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("dialog", { name: "Support" }).getByRole("button", { name: "More Support" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await row.getByRole("button", { name: "Open workbench Support" }).click();
    await expect(appWindow.locator("iframe")).toBeVisible();
    await page.goto(`${BASE}/apps`);
    await page.getByRole("main").getByRole("button", { name: "More actions", exact: true }).click();
    await page
      .getByRole("dialog", { name: "More actions" })
      .getByRole("button", { name: "Hidden apps", exact: true })
      .click();
    const hidden = page.getByRole("dialog", { name: "Hidden apps" });
    const support = hidden.getByRole("listitem").filter({ hasText: "Support" });
    await support.getByRole("button", { name: "Show in App Center" }).click();
    await expect(support).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(tile).toBeVisible();
    restored = true;
  } finally {
    if (!restored) {
      const restore = await page.request.patch(
        `${BASE}/api/projects/default_project/agents/penguin_support/workbenches/support/app-center`,
        { data: { show: true } },
      );
      expect(restore.ok()).toBe(true);
    }
  }
});

// ------------------------------------------------------------------ three apps of one Agent

const U = "appcenteruser";
const P = "password123";
const APPS = ["Alpha", "Beta", "Gamma"];

/** Every test on this account starts from the default order, also after one that stopped halfway. */
async function defaultOrder(request) {
  const { projects } = await (await request.get(`${BASE}/api/projects`)).json();
  const reset = await request.put(
    `${BASE}/api/projects/${projects[0].projectId}/app-center/layout`,
    { data: { layout: null } },
  );
  expect(reset.ok(), await reset.text()).toBeTruthy();
}

const manifest = (title) => ({
  name: title.toLowerCase(),
  version: "1.0.0",
  type: "module",
  penguin: {
    appCenter: { show: true },
    modules: [
      {
        name: "Workbench",
        requires: { host: { iface: "penguin#WorkbenchHost", from: "Host" } },
        provides: { main: "penguin#WorkbenchMain" },
        contributes: {
          "WebModule.sessionTabs": [
            {
              id: `${title.toLowerCase()}.main`,
              key: "main",
              title,
              renderer: { iframe: { src: "ui/index.html" } },
            },
          ],
        },
      },
    ],
  },
});
const INDEX = `/// <reference no-default-lib="true" />
/// <reference lib="es2022" />
import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";
export default {
  modules: { Workbench: { create() { return { api: { main: { async handle() { return { body: null }; } } } }; } } },
} satisfies WorkbenchPackage;
`;

async function importApp(request, base, title, id = title.toLowerCase()) {
  const imported = await request.post(`${base}/archive`, {
    data: {
      overwrite: true,
      dataBase64: zip({
        [`${id}/package.json`]: JSON.stringify(manifest(title)),
        [`${id}/index.ts`]: INDEX,
        [`${id}/ui/index.html`]: `<!doctype html><html><body><h1>${title}</h1>
            <a href="#read">Read</a><a href="#review">Review</a><a href="#saved">Saved</a>
            </body></html>`,
      }).toString("base64"),
    },
  });
  expect(imported.ok(), await imported.text()).toBeTruthy();
}

test.beforeAll(async ({ browser }) => {
  // One request per app that is hidden: on a busy machine more than the usual minute and a half.
  test.setTimeout(240_000);
  const seed = await browser.newPage();
  await provisionAndLogin(seed.request, U, P);
  const projectId = (await (await seed.request.get(`${BASE}/api/projects`)).json()).projects[0]
    .projectId;
  const project = `${BASE}/api/projects/${projectId}`;
  const { shortcuts } = await (await seed.request.get(`${project}/app-center`)).json();
  // This fixture tests the exact order of three apps. Fresh Projects can also ship workbenches.
  for (const { agentId, workbenchId } of shortcuts) {
    if (agentId === "default_agent" && APPS.some((title) => title.toLowerCase() === workbenchId))
      continue;
    const hidden = await seed.request.patch(
      `${project}/agents/${agentId}/workbenches/${workbenchId}/app-center`,
      {
        data: { show: false },
      },
    );
    expect(hidden.ok(), await hidden.text()).toBeTruthy();
  }
  const base = `${project}/agents/default_agent/workbenches`;
  for (const title of APPS) await importApp(seed.request, base, title);
  await seed.close();
});

test("an installed Files app takes its old folder’s slot when the retired built-in tile was its other member", async ({
  page,
}) => {
  await provisionAndLogin(page.request, userFor("filescatalog"), P);
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get("/api/projects")).json();
  const base = "/api/projects/" + projects[0].projectId;
  const builtin = "system_agent/session-tools-workspace";
  const installed = "default_agent/session-tools-workspace";
  await importApp(
    page.request,
    base + "/agents/default_agent/workbenches",
    "Files",
    "session-tools-workspace",
  );
  const layout = {
    v: 1,
    items: [{ type: "folder", id: "tools", name: "Tools", apps: [builtin, installed] }],
  };
  await expect(await page.request.put(base + "/app-center/layout", { data: { layout } })).toBeOK();
  await page.goto("/apps");
  await expect(page.locator('[data-folder="tools"]')).toHaveCount(0);
  const tile = page.locator(`li[data-app="${installed}"] > button`).first();
  await expect(tile).toBeVisible();
  await expect(page.locator(`li[data-app="${builtin}"]`)).toHaveCount(0);
  await tile.click();
  await expect(page.locator(`[data-workspace-page="app:${installed}"] iframe`)).toBeVisible();
  await expect
    .poll(async () => (await (await page.request.get(base + "/app-center")).json()).layout)
    .toEqual({ v: 1, items: [{ type: "app", app: installed }] });
  await page.goto("/session-tools/workspace");
  await expect(
    page.getByRole("region", { name: "Files", exact: true }).getByRole("searchbox"),
  ).toBeVisible();
});

test("an installed game's canvas captures the mouse on click only when its tab opts in", async ({
  playwright,
}) => {
  // Chromium's headless window has no native pointer to capture. On display-less Linux
  // this case can be run under xvfb-run.
  test.skip(
    process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY,
    "Native pointer capture requires a window",
  );
  const browser = await playwright.chromium.launch({ headless: false });
  try {
    const page = await browser.newPage();
    await provisionAndLogin(page.request, userFor("pointergame"), P);
    await setAccountPrefs(page.request, { lang: "en" });
    const projectId = (await (await page.request.get(`${BASE}/api/projects`)).json()).projects[0]
      .projectId;
    const base = `${BASE}/api/projects/${projectId}/agents/default_agent/workbenches`;
    const gameHtml = `<!doctype html><canvas tabindex="0" width="400" height="200" aria-label="Game"></canvas>
    <script>
      const canvas = document.querySelector("canvas");
      canvas.onclick = async () => {
        try {
          await canvas.requestPointerLock();
          canvas.dataset.result = document.pointerLockElement === canvas ? "captured" : "released";
        } catch (error) { canvas.dataset.result = error.name; canvas.title = error.message; }
      };
    </script>`;
    for (const [name, optIn] of [
      ["Board", false],
      ["Game", true],
    ]) {
      const pkg = manifest(name);
      const renderer = pkg.penguin.modules[0].contributes["WebModule.sessionTabs"][0].renderer;
      if (optIn) renderer.iframe.pointerLock = true;
      const id = pkg.name;
      const imported = await page.request.post(`${base}/archive`, {
        data: {
          dataBase64: zip({
            [`${id}/package.json`]: JSON.stringify(pkg),
            [`${id}/index.ts`]: INDEX,
            [`${id}/ui/index.html`]: gameHtml,
          }).toString("base64"),
          overwrite: true,
        },
      });
      expect(imported.ok(), await imported.text()).toBeTruthy();
      await page.goto(`${BASE}/apps`);
      await page.getByRole("button", { name: new RegExp(`^${name},`) }).click();
      const frame = page.getByRole("region", { name }).frameLocator("iframe");
      const canvas = frame.locator("canvas");
      expect(await canvas.evaluate(() => document.pointerLockElement)).toBeNull();
      await page.bringToFront();
      await canvas.focus();
      await canvas.click();
      await expect(canvas).toHaveAttribute("data-result", optIn ? "captured" : "SecurityError");
      if (optIn) {
        await canvas.evaluate(() => document.exitPointerLock());
        await expect.poll(() => canvas.evaluate(() => document.pointerLockElement)).toBeNull();
      }
    }
  } finally {
    await browser.close();
  }
});

test("tiles drag into a folder, step through the menu, keep their order, and restore after asking", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  await defaultOrder(page.request);
  await setAccountPrefs(page.request, { lang: "en", themeId: "doodle" });
  await page.goto(`${BASE}/apps`);
  const grid = page.getByRole("list", { name: "App Center" });
  const tile = (name) => grid.getByRole("button", { name: new RegExp(`^${name},`) });
  const names = () =>
    grid
      // The workbenches' tiles and folders: the system apps lead the grid untouched.
      .locator(':scope > li:not([data-app^="system_agent/"])')
      .evaluateAll((items) =>
        items.map((li) => li.querySelector(".pk-destination-card-title")?.textContent ?? ""),
      );
  for (const name of APPS) {
    await expect(tile(name)).not.toHaveAttribute("aria-disabled", "true", { timeout: 30_000 });
  }
  expect(await names()).toEqual(APPS);

  // Gamma dragged by the pointer onto the middle of Alpha: while it hovers, Alpha wears the ring
  // of a drop into it; on release, a folder of the two, in Alpha's place.
  const item = (id) => grid.locator(`li[data-app="default_agent/${id}"]`);
  const from = await item("gamma").boundingBox();
  const to = await item("alpha").boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await expect(item("alpha")).toHaveAttribute("data-drop", "into");
  await page.mouse.up();
  await expect.poll(names).toEqual(["New group", "Beta"]);

  const folder = grid.getByRole("button", { name: /^New group, group, 2 apps/ });
  await folder.click();
  const panel = page.getByRole("dialog", { name: "New group", exact: true });
  await expect(panel.getByRole("button", { name: /^Alpha,/ })).toBeVisible();
  await expect(panel.getByRole("button", { name: /^Gamma,/ })).toBeVisible();
  await panel.getByRole("button", { name: /^Gamma,/ }).click();
  const window = page.getByRole("region", { name: "Gamma" });
  const inside = window.frameLocator("iframe");
  await expect(inside.getByRole("heading", { name: "Gamma" })).toBeVisible();
  for (const name of ["Read", "Review", "Saved"]) await inside.getByRole("link", { name }).click();
  // Browser Back navigates the app's pages. The host's close leaves the whole app in one step.
  await page.evaluate(() => history.back());
  await expect.poll(() => inside.locator("body").evaluate(() => location.hash)).toBe("#review");
  await page
    .getByRole("navigation", { name: "Apps", exact: true })
    .getByRole("listitem")
    .filter({ has: page.locator('[data-app-row="default_agent/gamma"]') })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(panel.getByRole("button", { name: /^Gamma,/ })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(folder).toBeFocused();
  await folder.press("Enter");
  await page.goBack();
  await expect(folder).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toBeHidden();

  // The folder moves one step backward from its menu.
  await folder.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move backward" }).click();
  await expect.poll(names).toEqual(["Beta", "New group"]);

  // The arrangement is the account's: it is there after a reload.
  await page.reload();
  await expect.poll(names).toEqual(["Beta", "New group"]);

  // Restoring asks first; the confirmation brings the server's order back.
  // The grid's empty space: the area under the tiles.
  const space = grid.locator("xpath=..");
  const spaceBox = await space.boundingBox();
  await space.click({ button: "right", position: { x: 4, y: spaceBox.height - 4 } });
  await page.getByRole("menuitem", { name: "Restore default order" }).click();
  await expect(page.getByText(/your order and groups are cleared/)).toBeVisible();
  await page.getByRole("button", { name: "Restore default", exact: true }).click();
  await expect.poll(names).toEqual(APPS);

  // A tile opens windowed: the app's page is in the window over the grid.
  await tile("Beta").click();
  await expect(
    page.getByRole("region", { name: "Beta" }).frameLocator("iframe").getByRole("heading", {
      name: "Beta",
    }),
  ).toBeVisible({ timeout: 30_000 });
});

test("the header's New group makes a folder of the checked apps at the first one's place", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  await defaultOrder(page.request);
  await setAccountPrefs(page.request, { lang: "en" });
  await page.goto(`${BASE}/apps`);
  const grid = page.getByRole("list", { name: "App Center" });
  const names = () =>
    grid
      // The workbenches' tiles and folders: the system apps lead the grid untouched.
      .locator(':scope > li:not([data-app^="system_agent/"])')
      .evaluateAll((items) =>
        items.map((li) => li.querySelector(".pk-destination-card-title")?.textContent ?? ""),
      );
  await expect.poll(names).toEqual(APPS);

  await page.getByRole("button", { name: "New group", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New group", exact: true });
  const create = dialog.getByRole("button", { name: "Create" });
  // The starting name is selected: typing replaces it.
  await page.keyboard.type("Pair");
  await expect(dialog.getByRole("textbox", { name: "Group name" })).toHaveValue("Pair");
  await create.click();
  await expect(dialog.getByText("Pick at least two apps to put in the group.")).toBeVisible();
  await dialog.getByRole("checkbox", { name: /^Gamma/ }).check();
  await dialog.getByRole("checkbox", { name: /^Beta/ }).check();
  await create.click();
  await expect.poll(names).toEqual(["Alpha", "Pair"]);

  // Kept with the account.
  await page.reload();
  await expect.poll(names).toEqual(["Alpha", "Pair"]);
});

for (const width of [1280, 375]) {
  test(`an App Center folder promotes its last app in place at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await provisionAndLogin(page.request, U, P);
    await setAccountPrefs(page.request, { lang: "en" });
    const projectId = (await (await page.request.get("/api/projects")).json()).projects[0]
      .projectId;
    const base = "/api/projects/" + projectId + "/app-center";
    const keys = APPS.map((name) => "default_agent/" + name.toLowerCase());
    const items = [{ type: "folder", id: "tasks", name: "Tasks", apps: keys }];
    await expect(
      await page.request.put(base + "/layout", { data: { layout: { v: 1, items } } }),
    ).toBeOK();
    await page.goto("/apps");
    const folder = page.locator('[data-folder="tasks"] > button').first();
    const tile = (id) => page.locator('li[data-app="' + id + '"] > button').first();
    await folder.click();
    await tile(keys[2]).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Remove from group", exact: true }).click();
    await expect(folder).toHaveAttribute("aria-label", /2 apps/);
    if ((await folder.getAttribute("aria-expanded")) !== "true") await folder.click();
    await tile(keys[1]).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Remove from group", exact: true }).click();
    await expect(folder).toHaveCount(0);
    await expect(tile(keys[0])).toBeVisible();
    await page.reload();
    await expect(tile(keys[0])).toBeVisible();
    const retained = (await (await page.request.get(base)).json()).layout;
    expect(retained.items.slice(0, 3)).toEqual(keys.map((app) => ({ type: "app", app })));
    await tile(keys[0]).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to…", exact: true }).click();
    // The menu that opens beside the first one: no other folder is left to move it into.
    const menu = page.getByRole("menu").last();
    await expect(menu.getByRole("menuitem")).toHaveCount(1);
    expect(await menu.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    await menu.getByRole("menuitem", { name: "New group…", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New group", exact: true });
    // Started from Alpha, it has Alpha picked: one more app is enough.
    await dialog.getByRole("checkbox", { name: /Beta/ }).check();
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: /^New group, group, 2 apps/ })).toBeVisible();
  });
}

for (const by of ["the mouse", "Enter"]) {
  test(`an app opened from a group with ${by} stays open, and Back finds the group open`, async ({
    page,
  }) => {
    await provisionAndLogin(page.request, U, P);
    await setAccountPrefs(page.request, { lang: "en" });
    const { projects } = await (await page.request.get("/api/projects")).json();
    const apps = APPS.map((name) => "default_agent/" + name.toLowerCase());
    const items = [{ type: "folder", id: "tasks", name: "Tasks", apps }];
    await expect(
      await page.request.put("/api/projects/" + projects[0].projectId + "/app-center/layout", {
        data: { layout: { v: 1, items } },
      }),
    ).toBeOK();
    await page.goto("/apps");
    const center = page.getByRole("link", { name: /^App Center(?: ·|$)/ });
    const folder = page.locator('[data-folder="tasks"] > button').first();
    const panel = page.getByRole("dialog", { name: "Tasks", exact: true });
    const beta = panel.getByRole("button", { name: /^Beta,/ });
    const press = (button) => (by === "Enter" ? button.press("Enter") : button.click());
    const heading = page
      .getByRole("region", { name: "Beta" })
      .frameLocator("iframe")
      .getByRole("heading", { name: "Beta" });
    await press(folder);
    await expect(beta).toBeEnabled({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/apps\?folder=tasks$/);
    await press(beta);
    await expect(heading).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/folder=tasks&app=default_agent%2Fbeta$/);
    // The panel goes with its page, and that changes no address, also not a moment later.
    await expect(panel).toBeHidden();
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/folder=tasks&app=default_agent%2Fbeta$/);
    await expect(heading).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/apps\?folder=tasks$/);
    await expect(panel).toBeVisible();
    await expect(beta).toBeVisible();

    // Opened again and left at once for App Center itself: no folder is open there.
    await press(beta);
    await expect(heading).toBeVisible();
    await center.click();
    await expect(page).toHaveURL(/\/apps$/);
    await expect(panel).toHaveCount(0);
    await expect(folder).toHaveAttribute("aria-expanded", "false");

    // Closed by the person, the folder leaves the address.
    await press(folder);
    await expect(page).toHaveURL(/\/apps\?folder=tasks$/);
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/apps$/);
    await expect(panel).toHaveCount(0);
    await press(folder);
    await expect(panel).toBeVisible();
    await page.getByRole("heading", { name: "App Center", exact: true }).click();
    await expect(page).toHaveURL(/\/apps$/);
    await expect(panel).toHaveCount(0);
  });
}

for (const [by, lang, name] of [
  ["the mouse", "en", "Close"],
  ["Enter", "zh", "关闭"],
]) {
  test(`an app opened from a group with ${by} goes back to its card there (${lang})`, async ({
    page,
  }) => {
    await provisionAndLogin(page.request, U, P);
    await setAccountPrefs(page.request, { lang });
    const { projects } = await (await page.request.get("/api/projects")).json();
    const apps = ["system_agent/plugins", "system_agent/models", "default_agent/beta"];
    const items = [{ type: "folder", id: "mixed", name: "Mixed", apps }];
    await expect(
      await page.request.put("/api/projects/" + projects[0].projectId + "/app-center/layout", {
        data: { layout: { v: 1, items } },
      }),
    ).toBeOK();
    await page.goto("/apps");
    const folder = page.locator('[data-folder="mixed"] > button').first();
    const panel = page.getByRole("dialog", { name: "Mixed", exact: true });
    const card = (app) => panel.locator(`[data-app="${app}"] > button`);
    const press = (button) => (by === "Enter" ? button.press("Enter") : button.click());
    const close = async (app) => {
      const row = page.locator(`[data-app-row="${app}"]`);
      // Its page is there: before that the press would still be the group's.
      await expect(row).toHaveAttribute("aria-current", "page");
      await press(
        page.getByRole("listitem").filter({ has: row }).getByRole("button", { name, exact: true }),
      );
    };
    const [, models, beta] = apps;
    const backAt = async (app) => {
      await expect(page).toHaveURL(/\/apps\?folder=mixed$/);
      await expect(card(app)).toBeFocused();
      // It stays there once everything has come to rest.
      await page.waitForTimeout(400);
      await expect(card(app)).toBeFocused();
    };

    await press(folder);
    await press(card(models));
    await expect(page).toHaveURL(/\/models$/);
    await close(models);
    await backAt(models);

    await press(card(models));
    await expect(page).toHaveURL(/\/models$/);
    await page.goBack();
    await backAt(models);
    await page.goForward();
    await expect(page).toHaveURL(/\/models$/);
    await page.goBack();
    await backAt(models);

    // With an app's window open as well, each of the two goes back to the group.
    await expect(card(beta)).toBeEnabled({ timeout: 30_000 });
    await press(card(beta));
    await expect(page).toHaveURL(/folder=mixed&app=default_agent%2Fbeta$/);
    await page.goBack();
    await backAt(beta);
    await press(card(models));
    await expect(page).toHaveURL(/\/models$/);
    await close(models);
    await backAt(models);
    await press(card(beta));
    await expect(page).toHaveURL(/folder=mixed&app=default_agent%2Fbeta$/);
    await close(beta);
    await backAt(beta);

    // Closed and opened again, the group starts at its first app.
    await page.keyboard.press("Escape");
    await expect(folder).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(card(apps[0])).toBeFocused();
  });
}

test("disabling an app keeps its folder until the app is uninstalled", async ({ page }) => {
  await provisionAndLogin(page.request, userFor("folderavailability"), P);
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get("/api/projects")).json();
  const base = "/api/projects/" + projects[0].projectId;
  const workbenches = base + "/agents/default_agent/workbenches";
  await importApp(page.request, workbenches, "Reader");
  await importApp(page.request, workbenches, "Planner");
  const apps = ["default_agent/reader", "default_agent/planner"];
  const layout = { v: 1, items: [{ type: "folder", id: "desk", name: "Desk", apps }] };
  await expect(await page.request.put(base + "/app-center/layout", { data: { layout } })).toBeOK();
  await expect(
    await page.request.put(workbenches + "/planner/enabled", { data: { enabled: false } }),
  ).toBeOK();
  await page.goto("/apps");
  const folder = page.locator('[data-folder="desk"] > button').first();
  await folder.click();
  await expect(page.locator('li[data-app="default_agent/reader"]')).toBeVisible();
  await expect(page.locator('li[data-app="default_agent/planner"]')).toHaveCount(0);
  const readLayout = async () =>
    (await (await page.request.get(base + "/app-center")).json()).layout;
  expect(await readLayout()).toEqual(layout);
  await expect(
    await page.request.put(workbenches + "/planner/enabled", { data: { enabled: true } }),
  ).toBeOK();
  await page.reload();
  if ((await folder.getAttribute("aria-expanded")) !== "true") await folder.click();
  await expect(page.locator('li[data-app="default_agent/planner"]')).toBeVisible();
  await expect(await page.request.delete(workbenches + "/planner")).toBeOK();
  await page.reload();
  await expect(folder).toHaveCount(0);
  await expect(page.locator('li[data-app="default_agent/reader"]')).toBeVisible();
  await expect.poll(readLayout).toEqual({ v: 1, items: [{ type: "app", app: apps[0] }] });
});

test("a system app's tile opens its page: its own row is lit, also in the folded sidebar", async ({
  page,
}) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  await page.goto(`${BASE}/apps`);
  const grid = page.getByRole("list", { name: "App Center" });
  await grid.getByRole("button", { name: "Cost Center, system app" }).click();
  await expect(page).toHaveURL(/\/usage(?:\?|$)/);
  const sidebar = page.locator('[data-slot="sidebar-container"]');
  const appCenter = sidebar.getByRole("link", { name: "App Center" });
  const app = sidebar.locator("[data-app-row]", { hasText: "Cost Center" });
  const lit = async () => {
    await expect(app.locator("svg, img").first()).toBeInViewport({ ratio: 1 });
    await expect(app).toHaveAttribute("data-active");
    await expect(app).toHaveAttribute("aria-current", "page");
    await expect(appCenter).not.toHaveAttribute("data-active");
    await expect(appCenter).not.toHaveAttribute("aria-current");
  };
  await lit();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.locator('.ui-shell[data-sidebar="collapsed"]')).toBeVisible();
  await lit();
});

test("searching, sorting and folding the sidebar's apps keeps the open page and its draft", async ({
  page,
}) => {
  await provisionAndLogin(page.request, userFor("sidebarsearch"), P);
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get("/api/projects")).json();
  const base = `/api/projects/${projects[0].projectId}/agents/default_agent/workbenches`;
  for (const title of ["Gamma", "Alpha"]) await importApp(page.request, base, title);
  const model = { provider: "custom", modelId: "sidebar-test" };
  const configured = await page.request.put(`/api/projects/${projects[0].projectId}/models`, {
    data: {
      defaultModel: model,
      models: [
        { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
      ],
    },
  });
  expect(configured.ok(), await configured.text()).toBeTruthy();
  await page.goto("/chat/new");
  const side = page.getByRole("complementary");
  const apps = side.getByRole("list", { name: "Apps", exact: true });
  const rows = apps.getByRole("listitem");
  await expect(rows).toHaveCount(0);
  const editor = page.getByRole("main").locator("textarea").first();
  await editor.fill("Keep this draft while looking for an app");
  const catalog = side.getByRole("link", { name: /^App Center(?: ·|$)/ });
  for (const title of ["Gamma", "Alpha"]) {
    await catalog.click();
    const tile = page
      .getByRole("list", { name: "App Center", exact: true })
      .locator(`li[data-app="default_agent/${title.toLowerCase()}"] > button`)
      .first();
    await tile.click();
    await expect(
      apps.locator(`[data-app-row="default_agent/${title.toLowerCase()}"]`),
    ).toBeVisible();
  }
  const newChat = side.getByRole("button", { name: "New chat", exact: true });
  await newChat.click();
  await expect(rows).toHaveCount(2);
  const count = await rows.count();
  // The heading has no search of its own: the window's one Search finds the apps too.
  await expect(side.getByRole("button", { name: "Search apps", exact: true })).toHaveCount(0);
  await page
    .locator('[data-slot="window-nav"]')
    .getByRole("button", { name: /^Search/ })
    .click();
  const palette = page.getByRole("dialog").getByRole("combobox");
  await palette.fill("gamma");
  await expect(page.getByRole("option", { name: /^Gamma/ })).toBeVisible();
  await palette.press("Escape");
  await palette.press("Escape");
  await expect(palette).toHaveCount(0);
  // As they were opened, so that the choice of Name has something to change.
  await expect(rows.locator("[data-app-row]")).toHaveText(["Gamma", "Alpha"]);
  await side.getByRole("button", { name: "Sort apps", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Name", exact: true }).click();
  await expect(rows.locator("[data-app-row]")).toHaveText(["Alpha", "Gamma"]);

  await side.getByRole("button", { name: "Sort apps", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Recently used" }).click();
  await expect(rows.first()).toContainText("Alpha");
  await apps.locator('[data-app-row="default_agent/gamma"]').click();
  await expect(rows.first()).toContainText("Gamma");
  await expect(rows.last()).toContainText("Alpha");
  await newChat.click();

  const foldApps = side.getByRole("button", { name: "Apps", exact: true });
  await foldApps.click();
  await expect(rows).toHaveCount(0);
  await expect(side.getByRole("heading", { name: "Workspaces", exact: true })).toBeVisible();
  await foldApps.click();
  await expect(rows.first()).toBeVisible();
  await expect(rows).toHaveCount(count);
  await expect(editor).toHaveValue("Keep this draft while looking for an app");
  await expect(page).toHaveURL(/\/chat\/new$/);
});

test("Apps and Workspaces share the desktop and phone sidebar scroll area", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const user = userFor("sidebarlonglist");
  await provisionAndLogin(page.request, user, P);
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get("/api/projects")).json();
  const project = `/api/projects/${projects[0].projectId}`;
  const agent = project + "/agents/default_agent";
  const model = { provider: "custom", modelId: "claude-4-8" };
  await expect(
    await page.request.put(project + "/models", {
      data: {
        defaultModel: model,
        models: [
          { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
        ],
      },
    }),
  ).toBeOK();
  async function addWorkspace(index) {
    const workspace = test.info().outputPath("workspace-" + index);
    await mkdir(workspace, { recursive: true });
    await expect(await page.request.post(agent + "/sessions", { data: { workspace } })).toBeOK();
  }
  const region = page.locator('[data-find-region="sessions"]').filter({ visible: true });
  const group = page.getByRole("navigation", { name: "Apps", exact: true });
  const list = group.getByRole("list", { name: "Apps", exact: true });
  const offset = () => region.evaluate((el) => el.scrollTop);
  const maxOffset = () => region.evaluate((el) => el.scrollHeight - el.clientHeight);
  await addWorkspace(1);
  await page.goto("/apps");
  await expect(region.getByText("workspace-1", { exact: true })).toBeInViewport();
  await expect(group).toHaveCount(0);
  expect(await maxOffset()).toBe(0);

  for (let i = 2; i <= 12; i++) await addWorkspace(i);
  const titles = Array.from(
    { length: 30 },
    (_, index) => "Notebook-" + String(index + 1).padStart(2, "0"),
  );
  for (const title of titles) await importApp(page.request, agent + "/workbenches", title);
  const catalog = project + "/app-center";
  await page.reload();
  const notebook = page.locator('li[data-app="default_agent/notebook-01"] > button').first();
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await notebook.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to…" }).click();
    const menu = page.getByRole("menu", { name: "Move to…" });
    // No group yet to move to: only the row that makes one.
    await expect(menu.getByRole("menuitem")).toHaveText([/^New group…/]);
    expect(await menu.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    // Escape closes the inner menu, then the outer one.
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const title of titles) {
    await page
      .getByRole("complementary")
      .getByRole("link", { name: /^App Center(?: ·|$)/ })
      .click();
    await page
      .getByRole("list", { name: "App Center", exact: true })
      .locator(`li[data-app="default_agent/${title.toLowerCase()}"] > button`)
      .first()
      .click();
    const row = list.locator(`[data-app-row="default_agent/${title.toLowerCase()}"]`);
    await expect(row).toBeEnabled();
    await expect(row).toHaveAttribute("aria-current", "page");
  }
  const count = await list.getByRole("listitem").count();
  expect(count).toBeGreaterThanOrEqual(30);
  const workspaces = region.getByRole("heading", { name: "Workspaces", exact: true });
  const last = region.getByText(/^workspace-\d+$/).last();
  const first = list.locator("[data-app-row]").first();
  await expect(list.locator('[aria-current="page"]')).toBeInViewport();
  for (const phone of [false, true]) {
    const cdp = phone ? await page.context().newCDPSession(page) : null;
    if (cdp) {
      await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
      await page.setViewportSize({ width: 390, height: 700 });
      const opener = page.getByRole("banner").getByRole("button", { name: /^Chats/ });
      await expect(opener).toBeInViewport();
      const button = await opener.boundingBox();
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: button.x + button.width / 2, y: button.y + button.height / 2 }],
      });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect(group).toBeVisible();
    }
    await region.evaluate((el) => el.scrollTo(0, 0));
    await expect(first).toBeInViewport();
    await expect(last).not.toBeInViewport();
    const box = await region.boundingBox();
    const x = box.x + box.width / 2;
    async function scroll(direction) {
      const distance = direction * box.height * 0.6;
      if (cdp) {
        const y = box.y + box.height / 2 + distance / 2;
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        for (let step = 1; step <= 6; step++) {
          await cdp.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x, y: y - (distance * step) / 6 }],
          });
        }
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await page.mouse.move(x, box.y + box.height / 2);
        await page.mouse.wheel(0, distance);
      }
      return offset();
    }
    // The list is no scroller of its own and shows its last row whole. The rows are measured, since
    // the reach of a phone's row button past its row counts in the list's scrollHeight.
    expect(
      await list.evaluate((el) => {
        const last = el.lastElementChild.getBoundingClientRect();
        return {
          overflow: getComputedStyle(el).overflowY,
          cut: Math.max(0, Math.round(last.bottom - el.getBoundingClientRect().bottom)),
        };
      }),
    ).toEqual({ overflow: "visible", cut: 0 });
    await scroll(1);
    await expect.poll(offset).toBeGreaterThan(0);
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
    await expect
      .poll(
        async () => {
          await scroll(1);
          return region.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
        },
        { intervals: [100] },
      )
      .toBe(0);
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
    await expect(last).toBeInViewport();
    await expect(first).not.toBeInViewport();
    await expect(page.getByRole("link", { name: /^App Center(?: ·|$)/ })).toBeInViewport();
    // Both ends of the column stay: the switcher at its head, the account at its foot.
    for (const name of [`Project · ${user}`, new RegExp(`^${user} · Member`)])
      await expect(page.getByRole("button", { name })).toBeInViewport();
    await expect.poll(() => scroll(-1), { intervals: [100] }).toBe(0);
    if (cdp) await cdp.detach();

    // Tabbing from an offscreen control brings the next one into the shared viewport.
    await region
      .getByRole("button", { name: "New workspace", exact: true })
      .evaluate((el) => el.focus({ preventScroll: true }));
    await page.keyboard.press("Tab");
    await expect(region.getByRole("button", { name: "List options", exact: true })).toBeFocused();
    await expect(workspaces).toBeInViewport();
    await first.focus();
    await expect(first).toBeInViewport();
  }
  await group.getByRole("button", { name: "Apps", exact: true }).click();
  await expect(list).toHaveCount(0);
  await expect(workspaces).toBeInViewport();
  await group.getByRole("button", { name: "Apps", exact: true }).click();
  const kept = {
    v: 1,
    items: [
      {
        type: "folder",
        id: "notes",
        name: "Notebooks",
        apps: ["default_agent/notebook-01", "default_agent/notebook-02"],
      },
    ],
  };
  await expect(await page.request.put(catalog + "/layout", { data: { layout: kept } })).toBeOK();
  // Search finds an app that a folder holds, and leaves the folder, the page and the list alone.
  await page.keyboard.press("ControlOrMeta+k");
  const search = page.getByRole("dialog").getByRole("combobox");
  await search.fill("Notebook-01");
  await expect(page.getByRole("option", { name: /^Notebook-01/ })).toHaveCount(1);
  expect((await (await page.request.get(catalog)).json()).layout).toEqual(kept);
  await expect(page).toHaveURL(/notebook-30/);
  await search.press("Escape");
  await expect(search).toHaveCount(0);
  await expect(list.getByRole("listitem")).toHaveCount(count);
});

test("a multi-page workbench keeps its own selector above the active document", async ({
  page,
}) => {
  await provisionAndLogin(page.request, userFor("atlasreader"), P);
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get("/api/projects")).json();
  const definition = manifest("Atlas");
  definition.penguin.modules[0].contributes["WebModule.sessionTabs"].push({
    id: "atlas.map",
    key: "map",
    title: "Map",
    renderer: { iframe: { src: "ui/map.html" } },
  });
  const archive = zip({
    "atlas/package.json": JSON.stringify(definition),
    "atlas/index.ts": INDEX,
    "atlas/ui/index.html": "<h1>Field notes</h1>",
    "atlas/ui/map.html": "<h1>Relief map</h1>",
  });
  await expect(
    await page.request.post(
      `/api/projects/${projects[0].projectId}/agents/default_agent/workbenches/archive`,
      {
        data: { dataBase64: archive.toString("base64") },
      },
    ),
  ).toBeOK();
  await page.goto("/apps");
  await page
    .getByRole("list", { name: "App Center" })
    .getByRole("button", { name: /^Atlas/ })
    .click();
  const app = page.getByRole("region", { name: "Atlas" });
  const frame = app.frameLocator("iframe");
  await expect(frame.getByRole("heading", { name: "Field notes" })).toBeVisible();
  const map = app.getByRole("tab", { name: "Map", exact: true });
  await map.focus();
  await page.keyboard.press("Enter");
  await expect(map).toHaveAttribute("aria-selected", "true");
  await expect(frame.getByRole("heading", { name: "Relief map" })).toBeVisible();
  const control = await map.boundingBox();
  const document = await app.locator("iframe").boundingBox();
  expect(control.y + control.height).toBeLessThanOrEqual(document.y + 1);
  await expect(app.getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
});

test("only open workbenches appear across the App Center, Session directory and Project changes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await provisionAndLogin(page.request, userFor("directoryreader"), P);
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get("/api/projects")).json();
  const current = projects[0];
  const base = `/api/projects/${current.projectId}`;
  const projectName = "Cabinet collection";
  await expect(await page.request.patch(base, { data: { name: projectName } })).toBeOK();
  const alternate = "other_reader";
  const otherProject = `${userFor("directoryreader")}-empty`;
  await expect(
    await page.request.post(`${base}/agents`, {
      data: { agentId: alternate, name: "Second reader" },
    }),
  ).toBeOK();
  await expect(
    await page.request.post("/api/projects", {
      data: { projectId: otherProject, name: "Empty scope" },
    }),
  ).toBeOK();
  const model = { provider: "custom", modelId: "claude-4-8" };
  for (const projectId of [current.projectId, otherProject]) {
    await expect(
      await page.request.put(`/api/projects/${projectId}/models`, {
        data: {
          defaultModel: model,
          models: [
            { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
          ],
        },
      }),
    ).toBeOK();
  }
  for (let index = 1; index <= 30; index++) {
    await importApp(
      page.request,
      `${base}/agents/default_agent/workbenches`,
      `Cabinet${String(index).padStart(2, "0")}`,
    );
  }
  await importApp(page.request, `${base}/agents/${alternate}/workbenches`, "UnopenedAtlas");
  for (const [agent, title] of [
    ["default_agent", "Directory inspection"],
    [alternate, "Other reader notes"],
  ]) {
    const response = await page.request.post(`${base}/agents/${agent}/sessions`, { data: {} });
    await expect(response).toBeOK();
    const { session } = await response.json();
    await expect(
      await page.request.patch(`/api/sessions/${session.sessionId}`, { data: { title } }),
    ).toBeOK();
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/apps");
  const grid = page.getByRole("list", { name: "App Center" });
  const group = page.getByRole("navigation", { name: "Apps", exact: true });
  const rows = group.getByRole("listitem");
  const row = (id) => group.locator(`[data-app-row="default_agent/${id}"]`);
  async function actOnLastApp(label) {
    const item = rows.filter({ has: page.locator('[data-app-row="default_agent/cabinet30"]') });
    // Restore is the row itself, and Close its always-shown button.
    if (label === "Restore") return item.locator("[data-app-row]").click();
    return item.getByRole("button", { name: "Close", exact: true }).click();
  }
  await expect(grid.getByRole("button", { name: /^Cabinet/ })).toHaveCount(30);
  await expect(group).toHaveCount(0);
  await grid.getByRole("button", { name: /^Cabinet01,/ }).click();
  await expect(row("cabinet01")).toBeVisible();
  await expect(rows).toHaveCount(1);

  await page.getByText("Directory inspection", { exact: true }).first().click();
  await (await shortcutsButton(page)).click();
  await page.getByRole("menuitem", { name: "Open App Center", exact: true }).click();
  const directory = page.getByRole("list", { name: "App Center", exact: true });
  const secondApp = directory.locator('li[data-app="default_agent/cabinet30"] > button').first();
  await expect(secondApp).toBeVisible();
  await expect(rows).toHaveCount(1);
  await secondApp.click();
  await expect(row("cabinet30")).toBeVisible();
  await expect(rows).toHaveCount(2);
  // Left for the conversation it was opened over, the app keeps its row; the row brings it back.
  await page.goBack();
  await expect(rows).toHaveCount(2);
  await actOnLastApp("Restore");
  await actOnLastApp("Close");
  await expect(rows).toHaveCount(1);
  await expect(row("cabinet01")).toBeVisible();

  await page.getByText("Other reader notes", { exact: true }).first().click();
  await expect(rows).toHaveCount(1);
  await expect(group.getByText("UnopenedAtlas", { exact: true })).toHaveCount(0);
  // The switcher at the sidebar's head names the Project it shows, and its menu switches it.
  const switcher = (project) => page.getByRole("button", { name: `Project · ${project}` });
  await switcher(projectName).click();
  await page.getByRole("menuitemradio", { name: /^Empty scope/ }).click();
  await expect(switcher("Empty scope")).toBeVisible();
  await expect(group).toHaveCount(0);
  await switcher("Empty scope").click();
  await page.getByRole("menuitemradio", { name: /^Cabinet collection/ }).click();
  await page.getByRole("link", { name: /^App Center(?: ·|$)/ }).click();
  await expect(grid.getByRole("button", { name: /^Cabinet/ })).toHaveCount(30);
  await expect(group).toHaveCount(0);
});

test("duplicate workbenches show their Agent on desktop, in a folder, and on a phone", async ({
  page,
}) => {
  const { request } = page;
  // An account of its own each time: the Agents it makes are still there for a second run.
  const account = `tileowner${Date.now().toString(36)}`;
  await provisionAndLogin(request, account, P);
  await setAccountPrefs(request, { lang: "en" });
  const { projects } = await (await request.get("/api/projects")).json();
  const base = `/api/projects/${projects[0].projectId}`;
  for (const [agentId, name, id] of [
    ["library_a", "Amber", "first-copy"],
    ["library_b", "Blue", "second-copy"],
  ]) {
    await expect(await request.post(base + "/agents", { data: { agentId, name } })).toBeOK();
    await importApp(request, base + "/agents/" + agentId + "/workbenches", "Notebook", id);
  }
  await importApp(request, base + "/agents/library_a/workbenches", "Calendar");
  const image =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
  await expect(
    await request.put(base + "/agents/library_b/avatar", { data: { avatar: image } }),
  ).toBeOK();
  const tiles = [
    ["library_a/first-copy", "Amber"],
    ["library_b/second-copy", "Blue"],
  ];
  const tile = (id) => page.locator(`[data-app="${id}"]`);
  for (const [width, height] of [
    [1280, 800],
    [375, 750],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(BASE + "/apps");
    await expect(tile("library_a/calendar").locator("[data-workbench-owner]")).toHaveCount(0);
    for (const [id, name] of tiles) {
      await expect(tile(id).getByRole("button")).toHaveAccessibleName(new RegExp(name));
      const badge = tile(id).locator("[data-workbench-owner]");
      if (name === "Blue") {
        const picture = badge.locator("[data-agent-avatar] img");
        await expect(picture).toHaveAttribute("src", /\/agents\/library_b\/avatar\?rev=/);
        await expect.poll(() => picture.evaluate((img) => img.naturalWidth)).toBe(1);
      } else {
        await expect(badge.locator("[data-agent-avatar] svg").first()).toBeAttached();
        await expect(badge).toHaveText("");
      }
      await tile(id).getByRole("button").click();
      await expect(page.locator(`[data-workspace-page="app:${id}"]`)).toBeVisible();
      await page.goto(BASE + "/apps");
    }
  }
  await expect(
    await request.put(base + "/app-center/layout", {
      data: {
        layout: {
          v: 1,
          items: [{ type: "folder", id: "shelf", name: "Shelf", apps: tiles.map(([id]) => id) }],
        },
      },
    }),
  ).toBeOK();
  await page.reload();
  const folder = page.locator('[data-folder="shelf"]');
  await expect(folder.locator("[data-workbench-owner]")).toHaveCount(2);
  await folder.getByRole("button").click();
  await expect(tile(tiles[0][0]).locator("[data-workbench-owner]")).toBeVisible();
});
