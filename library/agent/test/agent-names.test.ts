/**
 * The Agents by name alone (`AgentLifecycle.agentNames`): those the full listing lists, in its
 * order, an unnamed one by its id, read from each Agent's config and nothing else.
 */
import fs from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { systemConfigPath } from "@prismshadow/penguin-core";
import { AgentWorld, TestAccess, makeTempRoot, removeTempRoot } from "./helpers.js";

const PROJECT = "owner_a-names";

it("names what the listing lists, reading only each Agent's config", async () => {
  const root = await makeTempRoot();
  const world = new AgentWorld(root, { access: new TestAccess({ owner_a: "owner" }) });
  const read = vi.spyOn(fs, "readFile");
  try {
    for (const id of ["default_agent", "docs"]) await world.createAgent(PROJECT, id);
    const config = (id: string) => systemConfigPath(root, PROJECT, id);
    const yaml = await fs.readFile(config("docs"), "utf8");
    await fs.writeFile(config("docs"), yaml.replace(/^name:.*\n/m, ""));
    const cards = await world.agentService.listAgents(PROJECT);

    read.mockClear();
    const names = await world.agentService.agentNames(PROJECT);
    expect(names).toEqual(cards.map((a) => ({ agentId: a.agentId, name: a.name ?? a.agentId })));
    expect(names).toContainEqual({ agentId: "docs", name: "docs" });
    expect(read.mock.calls.map(([file]) => file).sort()).toEqual(
      names.map((a) => config(a.agentId)).sort(),
    );
  } finally {
    read.mockRestore();
    await removeTempRoot(root);
  }
});
