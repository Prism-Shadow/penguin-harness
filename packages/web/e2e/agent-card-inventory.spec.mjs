import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";

const reply = (body) => ({ status: 200, body });

test("names keep their own line, and a menu holds what can be done with the Agent", async ({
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
      plugins: [],
    },
  });
  await expect(inventory).toBeOK();
  const actual = await (await page.request.get(project + "/agents")).json();
  const ordinary = actual.agents.find((a) => a.agentId === "default_agent");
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
  const remote = { ...ordinary, agentId, name };
  socket.answer("GET", "/server/" + machineId + project + "/agents", reply({ agents: [remote] }));
  await page.goto("/agents");
  const card = page
    .locator("[data-agent-card]")
    .filter({ has: page.getByRole("link", { name, exact: true }) });
  await expect(card).toBeVisible();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 820 });
    const layout = await card.evaluate((el) => {
      const name = el.querySelector("[data-agent-name]");
      return {
        name: name.getBoundingClientRect(),
        nameNeeds: name.scrollWidth,
        line: name.parentElement.parentElement.getBoundingClientRect(),
        right: el.getBoundingClientRect().right,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    // The name is whole, or it has the whole line; the machine beside it is what gives way.
    expect(layout.name.width, `the name @${width}`).toBeGreaterThanOrEqual(
      Math.min(layout.nameNeeds, layout.line.width) - 1,
    );
    expect(layout.right, `the card is on the page @${width}`).toBeLessThanOrEqual(width);
    expect(layout.overflow, `no sideways scroll @${width}`).toBe(false);
  }
  // Actions alone: no counts, and nothing that can never be done with this Agent.
  const entriesOf = async (of) => {
    await page.getByRole("button", { name: `More actions for ${of}`, exact: true }).click();
    const entries = page.getByRole("menu").getByRole("menuitem");
    await expect(entries.first()).toBeVisible();
    // Each without the letter at its end.
    const words = await entries.evaluateAll((all) => all.map((el) => el.firstChild.textContent));
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    return words;
  };
  expect(await entriesOf(name)).toEqual(["Settings", "Export Agent", "Delete Agent"]);
  expect(await entriesOf(ordinary.name)).toEqual(["Settings", "Cost Center", "Export Agent"]);
  expect(await entriesOf("Inventory reviewer")).toEqual([
    "Settings",
    "Cost Center",
    "Export Agent",
    "Delete Agent",
  ]);
  await expect(page.getByRole("button", { name: "More actions for System" })).toHaveCount(0);
});
