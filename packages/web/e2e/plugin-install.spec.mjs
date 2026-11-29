/**
 * Market installs against a running server:
 * - A plugin on the server reads "Add to agent"; its popover, pre-selecting the current agent,
 *   adds it to every agent ticked there in one press. The plugin's agents list manages each
 *   Agent's copy, a member's without uninstall, and the More menu uninstalls it from the server.
 * - A bundled Agent skill can coexist with a service awaiting project activation: Install
 *   enables the module in one press.
 * - In either language the popover says where the install goes, takes focus on its one button,
 *   and Escape closes it and hands focus back.
 * - Namesakes expose their IDs. At phone width the popover is a sheet whose button is in view,
 *   and only the ticked Agent receives the copy.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";
import { zip } from "./workbench-zip.mjs";
import { contentTable } from "../../server/test/plugin-fixtures.ts";

const BASE = process.env.BASE_URL;
const name = "step-notes";
const pkg = "@test/" + name;
const title = "Step Notes";
const api = BASE + "/api/projects/default_project";

test("a plugin on the server is added to two Agents in one press, and each copy is managed on its own", async ({
  page,
  browser,
}) => {
  page.setDefaultTimeout(12_000);
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  const files = {
    "package.json": JSON.stringify({ name: pkg, version: "1.0.0", description: title }),
    "ifaces.json": contentTable(pkg, {
      card: { title, category: "office-productivity" },
      skills: [name],
    }),
    ["skills/" + name + "/SKILL.md"]:
      "---\nname: " +
      name +
      "\ndescription: Record meeting notes.\nversion: 2026.11.22.1\n---\n\nRecord a note.\n",
  };
  const create = await page.request.post(api + "/plugins/installed/archive", {
    data: { dataBase64: zip(files).toString("base64") },
  });
  expect(create.ok(), await create.text()).toBeTruthy();
  const helper = "step_helper";
  const add = await page.request.post(api + "/agents", {
    data: { agentId: helper, name: "Step helper" },
  });
  expect(add.ok(), await add.text()).toBeTruthy();
  const endpoint = BASE + "/api/admin/plugins/holders?package=" + encodeURIComponent(pkg);
  const holders = async () =>
    (await (await page.request.get(endpoint)).json()).agents.map((a) => a.agentId).sort();
  await page.setViewportSize({ width: 375, height: 800 });
  const socket = await watchSocket(page);
  // Exercise the supported HTTP fallback for this read so we can fail it and then retry the actual server.
  socket.answer("GET", new URL(endpoint).pathname + new URL(endpoint).search, {
    status: 421,
    body: {},
  });
  await page.goto("/plugins");
  // All shelves the categories; the search lists the plugin in one grid.
  await page.getByPlaceholder("Search plugins").fill(title);
  const card = page.locator('article[data-plugin="' + name + '"]');
  // On the server and on no Agent: the button adds it, and its popover asks only which Agents.
  await card.getByRole("button", { name: "Add to agent · " + title, exact: true }).click();
  const popover = page.getByRole("dialog", { name: "Add " + title, exact: true });
  await expect(popover.locator('input[value="default_agent"]')).toBeChecked();
  await popover.locator('input[value="' + helper + '"]').check();
  expect(await holders()).toEqual([]);
  await popover.getByRole("button", { name: "Add", exact: true }).click();
  await expect(popover).toBeHidden();
  await expect.poll(holders).toEqual(["default_agent", helper]);
  const visitor = await browser.newContext({
    baseURL: BASE,
    viewport: { width: 375, height: 800 },
  });
  try {
    await provisionAndLogin(visitor.request, "stepmember", "password123");
    const member = await page.request.post(api + "/members", { data: { userId: "stepmember" } });
    expect(member.ok(), await member.text()).toBe(true);
    await setAccountPrefs(visitor.request, { lang: "zh" });
    const tab = await visitor.newPage();
    await tab.addInitScript(() => localStorage.setItem("penguin.lastProjectId", "default_project"));
    await tab.goto("/plugins/" + name);
    await tab.getByRole("button", { name: "2 个 Agent 已装", exact: true }).click();
    const agents = tab.getByRole("dialog").last();
    await expect(agents.getByText("Step helper", { exact: true })).toBeVisible();
    await expect(agents.getByRole("button", { name: /卸载/ })).toHaveCount(0);
    expect(
      (await visitor.request.delete(api + "/agents/" + helper + "/plugins/" + name)).status(),
    ).toBe(403);
    expect(
      (
        await visitor.request.delete(BASE + "/api/admin/plugins?package=" + encodeURIComponent(pkg))
      ).status(),
    ).toBe(403);
    expect(await holders()).toEqual(["default_agent", helper]);
  } finally {
    await visitor.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "List view", exact: true }).click();
  await page.getByPlaceholder("Search plugins").fill(title);
  await card.locator("a").first().click();
  await expect(page).toHaveURL(new RegExp("/plugins/" + name + "$"));
  const head = page.locator("[data-part='product-hero']");
  await head.getByRole("button", { name: "Installed on 2 Agents", exact: true }).click();
  const list = page.getByRole("dialog", { name: "Agents for " + title, exact: true });
  await list.locator('input[type="radio"][value="' + helper + '"]').check();
  await list.getByRole("button", { name: "Uninstall " + helper, exact: true }).click();
  const confirmAgent = page.getByRole("dialog", { name: "Uninstall " + title, exact: true });
  await confirmAgent.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await holders()).toEqual(["default_agent", helper]);
  await list.getByRole("button", { name: "Uninstall " + helper, exact: true }).click();
  await confirmAgent.getByRole("button", { name: "Uninstall", exact: true }).click();
  await expect.poll(holders).toEqual(["default_agent"]);
  await list.getByRole("button", { name: "Done", exact: true }).click();
  // Interrupt the first read of the affected Agents. No destructive action is available until a successful retry.
  let failHolders = true;
  await page.route(
    (url) => url.pathname === "/api/admin/plugins/holders",
    (r) =>
      failHolders
        ? r.fulfill({ status: 409, json: { error: "busy", message: "Please retry" } })
        : r.continue(),
  );
  // Uninstall is the install backwards: one popover, the agents that have it ticked, and the
  // server's copy, which waits until who else has it is known.
  await head.getByRole("button", { name: "Uninstall", exact: true }).click();
  const uninstall = page.getByRole("dialog", { name: "Uninstall " + title, exact: true });
  await expect(uninstall.locator('input[value="default_agent"]')).toBeChecked();
  const fromServer = uninstall.getByTestId("uninstall-server");
  await expect(fromServer).toBeDisabled();
  await expect(uninstall).toContainText("Couldn't find which other agents have it");
  failHolders = false;
  await uninstall.getByRole("button", { name: "Retry" }).click();
  // Nothing else on the server uses it, so it leaves the server too.
  await expect(fromServer).toBeEnabled();
  await expect(fromServer).toBeChecked();
  await uninstall.getByRole("button", { name: "Uninstall", exact: true }).click();
  await expect(uninstall).toBeHidden();
  await expect
    .poll(async () => (await (await page.request.get(endpoint)).json()).onServer)
    .toBe(false);
  expect(await holders()).toEqual([]);
});

test("an administrator activates the bundled Computer Use module from the market despite an existing Agent Skill", async ({
  page,
}) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  const projectId = "market_computer_use";
  expect(
    (
      await page.request.post(BASE + "/api/projects", {
        data: { projectId, name: "Computer Use market" },
      })
    ).status(),
  ).toBe(201);
  const prefix = BASE + "/api/projects/" + projectId;
  const status = async () =>
    (await (await page.request.get(prefix + "/plugins/installed")).json()).plugins.find(
      (entry) => entry.specifier === "@penguinharness/computer-use",
    );
  expect(await status()).toBeUndefined();
  const parts = await (await page.request.get(prefix + "/agents/default_agent/plugins")).json();
  expect(parts.skills.map((entry) => entry.name)).toContain("computer-use");
  await page.addInitScript((id) => localStorage.setItem("penguin.lastProjectId", id), projectId);
  await page.goto("/plugins/computer-use");
  const head = page.locator("[data-part='product-hero']");
  await head.getByRole("button", { name: "Install · Computer Use", exact: true }).click();
  const popover = page.getByRole("dialog", { name: "Install Computer Use", exact: true });
  // The Agent that has its Skill already is listed as having it; the one press enables the module.
  await expect(popover.locator('input[value="default_agent"]')).toBeChecked();
  await expect(popover.locator('input[value="default_agent"]')).toBeDisabled();
  await popover.getByRole("button", { name: "Install", exact: true }).click();
  await expect.poll(async () => (await status())?.active, { timeout: 20000 }).toBe(true);
  await expect(popover).toBeHidden();
  const settings = await page.request.put(BASE + "/api/admin/plugin-config", {
    data: { name: "computer-use", values: { enabled: false } },
  });
  expect(settings.ok(), await settings.text()).toBe(true);
  const retry = await page.request.post(BASE + "/api/admin/plugin-config/action", {
    data: { name: "computer-use", action: "install" },
  });
  expect(await retry.json()).toMatchObject({ ok: false, message: "Computer Use is off." });
  await page.reload();
  await expect(head.getByRole("button", { name: /Installed on 1 Agent/ })).toBeVisible();
  expect((await status())?.active).toBe(true);

  await head.getByRole("button", { name: "More actions for Computer Use", exact: true }).click();
  await page.getByRole("menuitem", { name: /Disable server module/ }).click();
  await page
    .getByRole("dialog", { name: "Disable the server module of Computer Use", exact: true })
    .getByRole("button", { name: "Disable server module", exact: true })
    .click();
  await expect.poll(status).toBeUndefined();
  await page.reload();
  await expect(
    head.getByRole("button", { name: "Install · Computer Use", exact: true }),
  ).toBeVisible();
});

for (const lang of ["en", "zh"]) {
  const english = lang === "en";
  const projectId = "sheet_targets_" + lang;
  const longName = english
    ? "Production Incident Response and Customer Support Coordination"
    : "生产环境突发事件响应和客户技术支持跨团队协作与服务协调智能体";
  const displayName = english ? "On-call" : "值班";

  test(`the ${lang} popover says where the install goes, takes focus on its button, and gives it back`, async ({
    page,
  }) => {
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await setAccountPrefs(page.request, { lang });
    const id = "sheet_service_" + lang;
    expect(
      (
        await page.request.post(BASE + "/api/projects", { data: { projectId: id, name: id } })
      ).status(),
    ).toBe(201);
    await page.addInitScript((id) => localStorage.setItem("penguin.lastProjectId", id), id);
    await page.goto("/plugins/computer-use");
    const trigger = page.locator("[data-part='product-hero'] [data-install-button]");
    await trigger.click();
    const popover = page.getByRole("dialog").last();
    await expect(
      popover.getByText(
        english
          ? "Enables its server module for this Project; nothing is downloaded."
          : "为当前项目启用它的服务端模块，不需要下载。",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      popover.getByRole("button", { name: english ? "Install" : "安装", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(popover).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test(`the ${lang} popover identifies namesakes and is a sheet with its button in view on a 320px phone`, async ({
    page,
  }) => {
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await setAccountPrefs(page.request, { lang });
    expect(
      (
        await page.request.post(BASE + "/api/projects", { data: { projectId, name: projectId } })
      ).status(),
    ).toBe(201);
    const agents = BASE + "/api/projects/" + projectId + "/agents";
    for (const [agentId, name] of [
      ["alpha", displayName],
      ["beta", displayName],
      ["coordinator", longName],
    ]) {
      const create = await page.request.post(agents, {
        data: { agentId, name, defaultPlugins: false },
      });
      expect(create.ok(), await create.text()).toBe(true);
    }
    // A new Project's default Agent comes with Data Analysis: taken off it, no Agent has it, and
    // the page's button installs it.
    await page.request.delete(agents + "/default_agent/plugins/data-analysis");
    await page.setViewportSize({ width: 320, height: 720 });
    await page.addInitScript((id) => localStorage.setItem("penguin.lastProjectId", id), projectId);
    await page.goto("/plugins/data-analysis");
    await page.locator("[data-part='product-hero'] [data-install-button]").click();
    const sheet = page.locator('[data-confirm-popover="sheet"]');
    await expect(sheet).toBeVisible();
    for (const id of ["alpha", "beta"]) {
      await expect(sheet.getByText(displayName + " (" + id + ")", { exact: true })).toBeVisible();
    }
    await expect(sheet.getByText(longName, { exact: true })).toBeVisible();
    // Only beta: whatever was ticked for the reader is unticked.
    for (const box of await sheet.locator('[data-testid="install-agents"] input:checked').all()) {
      await box.uncheck();
    }
    await sheet.locator('input[value="beta"]').check();
    const action = sheet.getByRole("button", { name: english ? "Install" : "安装", exact: true });
    await expect(action).toBeInViewport({ ratio: 1 });
    await action.click();
    const installed = async (id) =>
      (await (await page.request.get(agents + "/" + id + "/plugins")).json()).skills.map(
        (skill) => skill.name,
      );
    await expect.poll(() => installed("beta")).toContain("data-analysis");
    expect(await installed("alpha")).not.toContain("data-analysis");
  });
}
