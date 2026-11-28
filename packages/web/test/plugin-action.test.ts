/**
 * A plugin's one button (features/plugins/plugin-action.ts): pure decisions.
 *
 * - Given an admin's install of a plugin with Agent content, the button reads Install, then each
 *   step the install reports — looking up, downloading with its percent, starting, adding to the
 *   agents — never Install while it runs, and once it has run to the end it reads what the plugin
 *   is for: Quick start (Open for a workbench), never Install again. A plugin of server modules
 *   alone resolves to "Installed on server".
 * - Given a plugin an admin put on the server and no agent has, the button reads "Add to agent",
 *   not Install; a plugin the build ships reads Install.
 * - Given a stopped install, the button reads Retry; given a member and a plugin not on the
 *   server, Install, which asks an admin.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  actionSizes,
  pluginAction,
  type PluginActionInputs,
} from "../src/features/plugins/plugin-action";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

beforeEach(() => setActiveStrings(en));

const base: PluginActionInputs = {
  pending: false,
  run: null,
  blocked: false,
  isAdmin: true,
  server: "install",
  agentContent: true,
  onServer: false,
  installedByAdmin: false,
  shippedHybrid: false,
  agents: 0,
  behind: 0,
  packageUpdate: null,
  canOpen: false,
  canQuickStart: false,
  module: "none",
  status: "available",
};
const running = (over: Partial<NonNullable<PluginActionInputs["run"]>>) =>
  ({
    ...base,
    run: { phase: "running", stage: null, progress: null, attach: null, ...over },
  }) as const;
const landed = { ...base, server: "done", onServer: true, installedByAdmin: true } as const;

describe("the button through an install", () => {
  it("names each step, never Install while it runs, and ends on what the plugin is for", () => {
    const states: PluginActionInputs[] = [
      base,
      running({ stage: { stage: "checking" } }),
      running({
        stage: { stage: "installing", source: "channel" },
        progress: { received: 3, total: 10 },
      }),
      running({ stage: { stage: "loading" } }),
      running({ attach: { added: 0, total: 1 } }),
      // Run to the end: on an agent, with a quick start.
      { ...landed, module: "active", agents: 1, canQuickStart: true, status: "installed" },
    ];
    const actions = states.map(pluginAction);
    // What is heard: a download says it is one, where the button shows its percent alone.
    expect(actions.map((a) => a.name ?? a.label)).toEqual([
      en.skills.install,
      en.plugins.installModel.stepShort.checking,
      en.plugins.downloading(30),
      en.plugins.installModel.stepShort.loading,
      en.plugins.installModel.stepShort.adding,
      en.plugins.quickAction,
    ]);
    expect(actions[2]!.label).toBe("30%");
    expect(actions.map((a) => a.kind)).toEqual([
      "install",
      "running",
      "running",
      "running",
      "running",
      "quick",
    ]);
    // Under way the button stays pressable: a press says more about the install.
    expect(actions.slice(1, 5).every((a) => !a.disabled)).toBe(true);
  });

  it("opens a workbench, and counts the agents of a plugin with nothing to start", () => {
    expect(pluginAction({ ...landed, agents: 2, canOpen: true, canQuickStart: true }).kind).toBe(
      "open",
    );
    expect(pluginAction({ ...landed, agents: 2 }).label).toBe(en.plugins.marketAgentInstalls(2));
  });

  it("reads Add to agent for a plugin on the server that no agent has, and Install for one the build ships", () => {
    expect(pluginAction(landed)).toMatchObject({
      kind: "add",
      label: en.plugins.installModel.addToAgents,
    });
    expect(pluginAction({ ...landed, installedByAdmin: false })).toMatchObject({
      kind: "install",
      label: en.skills.install,
    });
  });

  it("resolves a plugin of server modules alone to its place on the server", () => {
    expect(
      pluginAction({ ...base, agentContent: false, server: "done", module: "active" }).label,
    ).toBe(en.plugins.marketServerInstalled);
  });

  it("reads Retry after an install stopped, and Install for a member, which asks an admin", () => {
    expect(
      pluginAction({
        ...base,
        run: { phase: "failed", stage: null, progress: null, attach: null },
      }),
    ).toMatchObject({ kind: "failed", label: en.common.retry, disabled: false });
    expect(pluginAction({ ...base, isAdmin: false, server: "ask" })).toMatchObject({
      kind: "ask",
      label: en.skills.install,
      disabled: false,
    });
  });

  it("holds Install until this server has said what it holds, and while another change runs", () => {
    expect(pluginAction({ ...base, pending: true })).toMatchObject({
      label: en.skills.install,
      disabled: true,
    });
    expect(pluginAction({ ...base, blocked: true }).disabled).toBe(true);
    // Adding a plugin already here to an agent changes nothing on the server: nothing holds it.
    expect(pluginAction({ ...landed, blocked: true }).disabled).toBe(false);
  });

  it("holds room for every step where a press can start an install, and no more once settled", () => {
    const install = actionSizes(pluginAction(base));
    expect(install).toContain("100%");
    expect(install).toContain(en.plugins.installModel.stepShort.adding);
    expect(actionSizes(pluginAction({ ...landed, agents: 1, canQuickStart: true }))).toEqual([
      en.plugins.quickAction,
    ]);
  });
});
