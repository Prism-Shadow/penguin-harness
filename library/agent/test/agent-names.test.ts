/**
 * The Agents by name alone (`AgentLifecycle.agentNames`), for a caller that shows no card.
 *
 * - It names the Agents the full listing lists, in the same order, and an Agent whose card has no
 *   name by its id.
 * - It reads none of what only a card shows: no plugin folder, Vault, memory or schedule.
 */
import fs from "node:fs/promises";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { systemConfigPath } from "@prismshadow/penguin-core";
import { AgentWorld, TestAccess, makeTempRoot, removeTempRoot } from "./helpers.js";

const PROJECT = "owner_a-names";
let world: AgentWorld;

beforeAll(async () => {
  world = new AgentWorld(await makeTempRoot(), { access: new TestAccess({ owner_a: "owner" }) });
  await world.createAgent(PROJECT, "default_agent");
  await world.createAgent(PROJECT, "docs");
});
afterAll(async () => {
  vi.restoreAllMocks();
  await removeTempRoot(world.root);
});

it("names what the listing lists, reading only each Agent's config", async () => {
  const config = systemConfigPath(world.root, PROJECT, "docs");
  const yaml = await fs.readFile(config, "utf8");
  await fs.writeFile(config, yaml.replace(/^name:.*\n/m, ""));
  const cards = await world.agentService.listAgents(PROJECT);

  const read = vi.spyOn(fs, "readFile");
  const names = await world.agentService.agentNames(PROJECT);
  const files = read.mock.calls.map(([file]) => String(file));
  read.mockRestore();

  expect(names).toEqual(cards.map((a) => ({ agentId: a.agentId, name: a.name ?? a.agentId })));
  expect(names).toContainEqual({ agentId: "docs", name: "docs" });
  expect(files.sort()).toEqual(
    names.map((a) => systemConfigPath(world.root, PROJECT, a.agentId)).sort(),
  );
});
