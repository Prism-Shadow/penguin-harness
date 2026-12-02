// @vitest-environment jsdom
/**
 * The fleet registration follows the machines module's lifecycle (module.ts's setup):
 *
 * - Enabled, the app's fleet reading is registered: reading a machine's Agents asks the machine
 *   (through the registered reading, `readServerAgents`).
 * - Disposed, the module leaves nothing behind: `tree.dispose()` drains what its setup registered
 *   via `ctx.effect`, and the seam's wrappers answer nothing without asking any server — a boot
 *   after it runs machine-free.
 * - A stale disposer does not unregister a registration made after it (a module disposed while
 *   another one stands must not pull the other's reading down).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bootModules,
  type IfaceTable,
  type Resources,
} from "@prismshadow/penguin-core/kernel";

import table from "../src/ifaces.json";
import { pluginWebModules, webRootDef } from "../src/web-root";
import {
  cachedServerAgents,
  readServerAgents,
  registerServerFleet,
  type ServerFleet,
} from "../src/state/servers";
import { apiError, json, stubFetch } from "./helpers/fetch";
import type { FetchRequest } from "./helpers/fetch";

const NO_RESOURCES: Resources = {
  register: () => () => {},
  claim: () => undefined,
};

async function boot(): Promise<{ dispose(): void }> {
  // The shipped tree, exactly as bootWeb boots it (the app's modules and the shipped plugins'
  // web halves), with the machines module among them — its setup is what registers the fleet.
  const tree = await bootModules(webRootDef(pluginWebModules, {}), {
    ifaces: table as unknown as IfaceTable,
    resources: NO_RESOURCES,
  });
  return tree;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the fleet registration follows the machines module", () => {
  it("reads a machine's Agents while enabled, and answers nothing after dispose", async () => {
    const tree = await boot();
    const fetch = stubFetch(async (request) => {
      if (request.path === "/api/projects/proj/agents") return json({ agents: [] });
      return apiError(404, "not_found");
    });
    // Enabled: the registered reading is the machines domain's — reading a machine's Agents
    // asks that machine.
    await readServerAgents("proj", "ssh:enabled-box");
    expect(
      fetch.requests.filter(
        (r) => r.machine === "ssh:enabled-box" && r.path === "/api/projects/proj/agents",
      ),
    ).toHaveLength(1);
    tree.dispose();

    // Disposed: no reading is registered — a read answers nothing and asks no server.
    const after = await readServerAgents("proj", "ssh:disposed-box");
    expect(after).toEqual([]);
    expect(cachedServerAgents("proj", "ssh:disposed-box")).toEqual([]);
    expect(fetch.requests.filter((r) => r.machine === "ssh:disposed-box")).toEqual([]);
  });

  it("a stale disposer does not unregister a registration made after it", () => {
    const reading = { cachedAgents: () => [] } as unknown as ServerFleet;
    const later = { cachedAgents: () => ["kept"] } as unknown as ServerFleet;
    const disposeFirst = registerServerFleet(reading);
    registerServerFleet(later);
    disposeFirst();
    // The first module's teardown ran after a second registration: the second's reading stands.
    expect(cachedServerAgents("proj", "ssh:any")).toEqual(["kept"]);
  });
});
