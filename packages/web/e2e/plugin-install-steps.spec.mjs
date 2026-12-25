/**
 * Market setup against a running server:
 * - The row's guide installs on Agents; the detail removes one Agent's copy and the server copy.
 * - A bundled Agent skill can coexist with a service awaiting project activation.
 * - In either language, the guide states the service impact before activation.
 * - A batch download goes on over the next page when the market is left, and its end is still told on
 *   the way back. The installs are answered here: none reaches the server.
 * - Namesakes expose their IDs. At phone width the action fits, and only the ticked Agent gets it.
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

test("a server install and two Agent installs can be managed independently from the card and detail", async ({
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
  await page.goto("/plugins");
  const row = page.locator('[data-plugin="' + name + '"]');
  const guide = page.getByRole("dialog", { name: "Install " + title, exact: true });
  // The row's one action, Install, opens the guide on one page, the General Agent chosen; its
  // Install runs to the end. A second install puts it on the helper as well.
  await row.getByRole("button", { name: "Install " + title, exact: true }).click();
  await guide.locator("[data-guide-install]").click();
  await guide.getByRole("button", { name: "Done", exact: true }).click();
  await expect.poll(holders).toEqual(["default_agent"]);
  await row.locator("[data-store-open]").click();
  await page.getByRole("button", { name: "Install on another Agent", exact: true }).click();
  await guide.locator("[data-guide-change]").click();
  await guide.getByRole("radio", { name: "Step helper", exact: true }).check();
  await guide.locator("[data-guide-install]").click();
  await guide.getByRole("button", { name: "Done", exact: true }).click();
  // The guide is gone, so the Escape is the detail's.
  await expect(guide).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-installed-on]")).toHaveCount(0);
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
    await tab.goto("/plugins");
    // A member sees who has it in the detail, with no Remove: that is the owner's.
    await tab.locator('[data-plugin="' + name + '"] [data-store-open]').click();
    const on = tab.locator("[data-installed-on]");
    await expect(on.getByText("Step helper", { exact: true })).toBeVisible();
    await expect(on.getByRole("button", { name: /移除/ })).toHaveCount(0);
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
  // The detail's 「Installed on」 removes one Agent's copy, after a confirmation.
  await page.reload();
  await row.locator("[data-store-open]").click();
  const uninstallHelper = page.getByRole("button", {
    name: "Remove from Agent · Step helper",
    exact: true,
  });
  await uninstallHelper.click();
  const confirmAgent = page.getByRole("dialog", {
    name: "Remove " + title + " from this Agent",
    exact: true,
  });
  await confirmAgent.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await holders()).toEqual(["default_agent", helper]);
  await uninstallHelper.click();
  await confirmAgent.getByRole("button", { name: "Remove from Agent", exact: true }).click();
  // The uninstall runs in the same dialog, which stays until Done.
  await confirmAgent.getByRole("button", { name: "Done", exact: true }).click();
  await expect.poll(holders).toEqual(["default_agent"]);
  // The detail's Uninstall from server, an admin's, removes the package for every Agent.
  const more = page.getByRole("button", { name: "More actions for " + title, exact: true });
  // Interrupt the first read of the affected Agents. No destructive action is available until a successful retry.
  const readable = socket.answer("GET", /^\/api\/admin\/plugins\/holders\?/, {
    status: 409,
    body: { error: { code: "busy", message: "Please retry" } },
  });
  await more.click();
  await page.getByRole("menuitem", { name: /^Uninstall from server/ }).click();
  const confirmServer = page.getByRole("dialog", {
    name: "Uninstall " + title + " from the server",
    exact: true,
  });
  const confirm = confirmServer.getByRole("button", { name: "Uninstall from server" });
  await expect(confirm).toBeDisabled();
  await expect(confirmServer.getByRole("alert")).toBeVisible();
  readable();
  await confirmServer.getByRole("button", { name: "Retry" }).click();
  await expect(confirm).toBeEnabled();
  await expect(confirmServer).toContainText("General Agent");
  await confirm.click();
  await expect
    .poll(async () => (await (await page.request.get(endpoint)).json()).onServer)
    .toBe(false);
  expect(await holders()).toEqual([]);
});

test("an administrator activates the bundled Computer Use module from the market despite an existing Agent Skill", async ({
  page,
}) => {
  test.setTimeout(180_000);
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
  await page.goto("/plugins");
  const row = page.locator('[data-plugin="computer-use"]');
  // The default Agent has its Skill, so the row offers Open; the detail's Install opens
  // the guide, whose Install enables the module though no Agent is left to choose.
  await row.locator("[data-store-open]").click();
  await page.getByRole("button", { name: "Install computer-use", exact: true }).click();
  const flow = page.getByRole("dialog", { name: "Install Computer Use", exact: true });
  await flow.locator("[data-guide-install]").click();
  // The first answer waits until the server has put its modules together again: 32 s on a busy Mac.
  await expect.poll(async () => (await status())?.active, { timeout: 90_000 }).toBe(true);
  await flow.getByRole("button", { name: "Done", exact: true }).click();
  await expect(flow).toHaveCount(0);
  const settings = await page.request.put(BASE + "/api/admin/plugin-config", {
    data: { name: "computer-use", values: { enabled: false } },
  });
  expect(settings.ok(), await settings.text()).toBe(true);
  const retry = await page.request.post(BASE + "/api/admin/plugin-config/action", {
    data: { name: "computer-use", action: "install" },
  });
  expect(await retry.json()).toMatchObject({ ok: false, message: "Computer Use is off." });
  // The detail has an address of its own.
  await page.goto("/plugins?plugin=computer-use");
  expect((await status())?.active).toBe(true);
  const more = page.getByRole("button", { name: "More actions for Computer Use", exact: true });
  const remove = page.getByRole("menuitem", { name: /^Remove from this Project/ });
  await more.click();
  await remove.click();
  await page
    .getByRole("alertdialog", { name: "Remove computer-use from this Project", exact: true })
    .getByRole("button", { name: "Remove from this Project", exact: true })
    .click();
  await expect.poll(status).toBeUndefined();
  await page.goto("/plugins");
  await row.locator("[data-store-open]").click();
  await more.click();
  await expect(page.getByRole("menuitem").first()).toBeVisible();
  await expect(remove).toHaveCount(0);
});

test("a batch download goes on when the market is left", async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  const installed = await (await page.request.get(api + "/plugins/installed")).json();
  // Two to pick on every system and without a network.
  const wire = await watchSocket(page);
  const registry = "/api/plugins/registry";
  const real = await (await page.request.get(registry)).json();
  const offers = ["one-letter", "two-letters"].map((name) => ({
    name: "@example/" + name,
    title: name,
    version: "1.0.0",
    description: "Sorts letters by hand.",
    authors: [],
    license: "MIT",
    offline: { version: "1.0.0", library: false, modules: true },
  }));
  wire.answer("GET", /^\/api\/plugins\/registry(\?retry=1)?$/, {
    status: 200,
    body: { ...real, plugins: [...real.plugins, ...offers] },
  });
  await page.addInitScript(() => {
    localStorage.setItem("penguin.lastProjectId", "default_project");
    const { fetch } = window;
    window.__installs = [];
    window.fetch = (input, init) => {
      const { pathname } = new URL(input.url ?? input, location.href);
      if (init?.method !== "POST" || !pathname.endsWith("/plugins/installed"))
        return fetch(input, init);
      const body = new ReadableStream({
        start: (stream) =>
          window.__installs.push((result) => {
            const event = `event: result\ndata: ${JSON.stringify(result)}\n\n`;
            stream.enqueue(new TextEncoder().encode(event));
            stream.close();
          }),
      });
      const headers = { "content-type": "text/event-stream" };
      return Promise.resolve(new Response(body, { headers }));
    };
  });
  const started = (n) => expect.poll(() => page.evaluate(() => window.__installs.length)).toBe(n);
  const finish = (i) =>
    page.evaluate(([i, result]) => window.__installs[i](result), [i, installed]);
  await page.goto("/apps");
  await page.locator('li[data-app="system_agent/plugins"] > button').first().click();
  await page.getByRole("button", { name: /^More/ }).last().click();
  await page.getByText("Batch download", { exact: true }).click();
  for (const { title } of offers)
    await page.getByRole("button", { name: `Batch download · ${title}`, exact: true }).click();
  await page.getByTestId("batch-download-open").click();
  await page.getByTestId("batch-install-confirm").click();
  const dock = page.getByTestId("batch-plugin-install-modal");
  await expect(dock).toHaveAttribute("data-phase", "running");
  await started(1);

  await page.goBack();
  await expect(page.locator('[data-workspace-page="catalog"][data-pane]')).toBeVisible();
  await expect(dock).toBeVisible();
  await finish(0);
  await started(2);
  await finish(1);
  await expect(dock).toHaveAttribute("data-phase", "done");
  await page.goForward();
  await expect(page).toHaveURL(/\/plugins/);
  await page.waitForTimeout(500);
  await expect(dock).toBeVisible();
  await expect(dock).toHaveAttribute("data-phase", "done");
});

for (const lang of ["en", "zh"]) {
  const english = lang === "en";
  const projectId = "sheet_targets_" + lang;
  const longName = english
    ? "Production Incident Response and Customer Support Coordination"
    : "生产环境突发事件响应和客户技术支持跨团队协作与服务协调智能体";
  const displayName = english ? "On-call" : "值班";

  test(`the ${lang} guide says the service impact before enabling it`, async ({ page }) => {
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await setAccountPrefs(page.request, { lang });
    const id = "sheet_service_" + lang;
    expect(
      (
        await page.request.post(BASE + "/api/projects", { data: { projectId: id, name: id } })
      ).status(),
    ).toBe(201);
    await page.addInitScript((id) => localStorage.setItem("penguin.lastProjectId", id), id);
    await page.goto("/plugins");
    await page.locator('[data-plugin="computer-use"] [data-store-open]').click();
    await page
      .getByRole("button", {
        name: (english ? "Install " : "安装 ") + "computer-use",
        exact: true,
      })
      .click();
    const flow = page.getByRole("dialog").last();
    // Install names the server-wide effect before anything runs.
    await expect(flow.locator("[data-guide-install]")).toHaveAttribute(
      "aria-description",
      english ? /running agents are not affected/i : /正在运行的 Agent 不受影响/,
    );
  });

  test(`the ${lang} Agent chooser identifies namesakes and fits the selected action on a 320px phone`, async ({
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
    await page.setViewportSize({ width: 320, height: 720 });
    await page.addInitScript((id) => localStorage.setItem("penguin.lastProjectId", id), projectId);
    await page.goto("/plugins");
    await page.locator('[data-plugin="data-analysis"] [data-store-open]').click();
    await page
      .getByRole("button", {
        name: english ? "Install on another Agent" : "安装到其他 Agent",
        exact: true,
      })
      .click();
    const flow = page.getByRole("dialog").last();
    await flow.locator("[data-guide-change]").click();
    const action = flow.locator("[data-guide-install]");
    await flow.getByRole("radio", { name: longName, exact: true }).check();
    await action.scrollIntoViewIfNeeded();
    await expect(action).toBeEnabled();
    // The visible verb and both button edges fit its action row, even if the button overflows to the left.
    const bounds = await action.evaluate((button) => {
      const box = button.getBoundingClientRect();
      const parent = button.parentElement.getBoundingClientRect();
      return { left: box.left - parent.left, right: parent.right - box.right };
    });
    expect.soft(bounds.left).toBeGreaterThanOrEqual(0);
    expect.soft(bounds.right).toBeGreaterThanOrEqual(0);
    await expect.soft(action).toBeInViewport({ ratio: 1 });
    // Namesakes carry their ids; beta is the one chosen when Install runs.
    for (const id of ["alpha", "beta"])
      await expect(flow.getByText(id, { exact: true })).toBeVisible();
    await flow.getByRole("radio", { name: displayName + " beta", exact: true }).check();
    await action.click();
    const installed = async (id) =>
      (await (await page.request.get(agents + "/" + id + "/plugins")).json()).skills.map(
        (skill) => skill.name,
      );
    await expect.poll(() => installed("beta")).toContain("data-analysis");
    expect(await installed("alpha")).not.toContain("data-analysis");
  });
}
