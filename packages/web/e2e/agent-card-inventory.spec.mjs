import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";

const reply = (body) => ({ status: 200, body });

test("names keep their own line and plugin counts lead to the right Agent inventory", async ({
  page,
}) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  const project = "/api/projects/default_project";
  const inventory = await page.request.post(project + "/agents", {
    data: {
      agentId: "card_inventory",
      name: "Inventory reviewer",
      defaultPlugins: false,
      plugins: ["agent-development", "data-analysis"],
    },
  });
  await expect(inventory).toBeOK();
  const actual = await (await page.request.get(project + "/agents")).json();
  const ordinary = actual.agents.find((a) => a.agentId === "default_agent");
  const system = actual.agents.find((a) => a.system);
  const counted = actual.agents.find((a) => a.agentId === "card_inventory");
  expect(system).toBeTruthy();
  const socket = await watchSocket(page);
  const machineId = "lab";
  const alias = "Remote-Laboratory-" + "Research".repeat(8);
  const name = "超长智能体名称 ".repeat(3) + "Research Assistant";
  const agentId = "research_" + "archive_".repeat(7) + "analysis";
  socket.answer(
    "GET",
    project + "/machines",
    reply({
      machines: [
        {
          id: "ssh:" + alias,
          alias,
          member: true,
          local: false,
          machineId,
          installed: { version: "1", at: "2026-01-01" },
          connection: { pid: 21 },
          socket: null,
          api: null,
          status: null,
          root: "/tmp",
        },
      ],
      imageVersion: "1",
      job: null,
      jobs: [],
    }),
  );
  const remote = { ...ordinary, agentId, name, skillCount: 3 };
  delete remote.pluginCount;
  socket.answer("GET", "/server/" + machineId + project + "/agents", reply({ agents: [remote] }));
  await page.goto("/agents");
  const card = page
    .locator("[data-agent-card]")
    .filter({ has: page.getByRole("link", { name, exact: true }) });
  await expect(card).toBeVisible();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 820 });
    const layout = await card.evaluate((el, id) => {
      const name = el.querySelector("[data-agent-name]");
      const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (words.nextNode() && words.currentNode.data !== id);
      return {
        name: name.getBoundingClientRect(),
        nameNeeds: name.scrollWidth,
        line: name.parentElement.parentElement.getBoundingClientRect(),
        idTop: words.currentNode.parentElement.getBoundingClientRect().top,
        right: el.getBoundingClientRect().right,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    }, agentId);
    // The name is whole, or it has the whole line; the machine beside it is what gives way.
    expect(layout.name.width, `the name @${width}`).toBeGreaterThanOrEqual(
      Math.min(layout.nameNeeds, layout.line.width) - 1,
    );
    expect(layout.idTop, `the id is under the name @${width}`).toBeGreaterThanOrEqual(
      layout.name.bottom,
    );
    expect(layout.right, `the card is on the page @${width}`).toBeLessThanOrEqual(width);
    expect(layout.overflow, `no sideways scroll @${width}`).toBe(false);
  }
  // What an Agent holds is in its menu, each count the way to it.
  const menuOf = async (of) => {
    await page.getByRole("button", { name: `More actions for ${of}`, exact: true }).click();
    return page.getByRole("menu");
  };
  let menu = await menuOf(name);
  await expect(
    menu.getByRole("menuitem", { name: "Plugin count unavailable from this server" }),
  ).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "3 skills", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  const count = system.pluginCount;
  expect(Number.isInteger(count)).toBe(true);
  menu = await menuOf("System");
  await menu
    .getByRole("menuitem", { name: count === 1 ? "1 plugin" : count + " plugins", exact: true })
    .click();
  await expect(page).toHaveURL(/\/agents\/system_agent\?tab=plugins$/);
  await expect(
    page.getByRole("button", { name: /uninstall|install plugin|update plugin/i }),
  ).toHaveCount(0);
  await page.goBack();

  expect(counted.pluginCount).toBe(2);
  expect(counted.skillCount).toBeGreaterThan(2);
  menu = await menuOf("Inventory reviewer");
  await expect(
    menu.getByRole("menuitem", { name: counted.skillCount + " skills", exact: true }),
  ).toBeVisible();
  await menu.getByRole("menuitem", { name: "2 plugins", exact: true }).click();
  await expect(page).toHaveURL(/\/agents\/card_inventory\?tab=plugins$/);
  await expect(page.getByRole("list", { name: /Installed/i }).getByRole("listitem")).toHaveCount(2);
});
