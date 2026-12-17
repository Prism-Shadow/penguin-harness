// @vitest-environment jsdom
/**
 * The plugin market's "Install on Agent" on a machine's Agents (library/plugin/src/web/plugins-page.tsx
 * and plugin-card.tsx): a connected machine's own Agents are install targets of their own, and
 * everything done to one happens on that machine (lib/agent-location.ts).
 *
 * - Given this server's `helper` and a connected machine with a `helper` of its own, the install
 *   guide's location lists both — this server's first, the machine's named `[SSH: gpu-box]`.
 * - Installing on the machine's Agent installs from that machine's library onto that Agent, and
 *   the detail then lists it with Uninstall; this server's `helper` gets nothing.
 * - A plugin the machine's library does not have is refused there, and the guide says so.
 * - Uninstalling from the machine's Agent in the detail is one request for the whole plugin, to
 *   that machine, and no request for any of its parts.
 * - A machine being brought back keeps the rows of the Agents it was last seen with, in their
 *   place, held with the reason; nothing is asked of it. With nothing remembered of it, it has no
 *   row.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import type { AgentSummary, PluginItem } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import { rememberMachineAgents } from "../src/lib/machine-cache";
import {
  AGENT_ID,
  PROJECT_ID,
  agentServer,
  buttonIn,
  mountAgentApp,
  topDialog,
} from "./helpers/agent-app";
import type { FakeMachine } from "./helpers/agent-app";
import { button, click, unmountAll, waitFor } from "./helpers/dom";

/** A held button: disabled, or kept focusable with its reason (`aria-disabled`, the kit's way). */
const isHeld = (b: HTMLButtonElement) => b.disabled || b.getAttribute("aria-disabled") === "true";
const CHARTS = {
  name: "charts",
  description: "Draw charts",
  version: "1.0.0",
  title: "Charts",
  category: "office-productivity",
  skills: [{ name: "chart", description: "Draw a chart", version: "2026.10.01.1" }],
  hooks: [],
  mcpServers: [],
} as unknown as PluginItem;

const GPU: FakeMachine = {
  machineId: "gpu1",
  alias: "gpu-box",
  agents: [AGENT_ID],
  library: [CHARTS],
};

async function openInstalls(machines: FakeMachine[]) {
  // jsdom has no ResizeObserver, which the card grid's container queries do not need here.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const server = agentServer(undefined, { machines, library: [CHARTS] });
  await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins?plugin=charts" });
  await waitFor(() =>
    [...document.querySelectorAll("button")].some(
      (b) => b.getAttribute("aria-label") === `${en.plugins.installModel.installAgent} charts`,
    ),
  );
  await click(button(`${en.plugins.installModel.installAgent} charts`));
  await click(topDialog().querySelector<HTMLElement>("[data-guide-change]")!);
  return server;
}

/** The machine's `helper`, as the guide and the detail name it. */
const MACHINE_HELPER = `${AGENT_ID} ${en.chat.machineTag("gpu-box")}`;

/** The guide's location choices, by the Agent each names (the new Agent's left out). */
const rows = () =>
  [...topDialog().querySelectorAll<HTMLElement>('[role="radio"]')]
    .map((radio) => radio.getAttribute("aria-label") ?? "")
    .filter((name) => name !== en.plugins.blankAgent);
const box = (name: string) =>
  topDialog().querySelector<HTMLElement>(`[role="radio"][aria-label="${name}"]`)!;
/** Whether a kit radio (a `role="radio"` element) is held. */
const radioHeld = (radio: Element) =>
  radio.hasAttribute("data-disabled") || radio.getAttribute("aria-disabled") === "true";
/** Chooses the named Agent, then installs and waits for the guide to finish. */
async function installOn(name: string) {
  await click(box(name));
  await click(topDialog().querySelector<HTMLElement>("[data-guide-install]")!);
  await waitFor(() =>
    [...topDialog().querySelectorAll("button")].some(
      (b) => b.textContent?.trim() === en.plugins.installModel.finish,
    ),
  );
}
const offers = (name: string) =>
  [...document.querySelectorAll("button")].some(
    (button) => button.getAttribute("aria-label") === name,
  );

describe("installing a library plugin on a machine's Agent", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  it("lists the machine's Agents after this server's, under a heading naming the machine", async () => {
    await openInstalls([GPU]);
    await waitFor(() => rows().length === 2);
    expect(rows()).toEqual(["Helper", MACHINE_HELPER]);
  });

  it("installs on the machine's Agent from its library, and nothing on this server's", async () => {
    const server = await openInstalls([GPU]);
    await waitFor(() => rows().length === 2);
    await installOn(MACHINE_HELPER);
    await waitFor(() => server.skillsOn("gpu1", AGENT_ID).length === 1);
    const installsSent = server.fetch.requests.filter(
      (r) =>
        r.method === "POST" && r.path === `/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/plugins`,
    );
    // The machine leaves its plugin tables to this server, which keeps its plugin list.
    expect(installsSent.map((r) => [r.machine, r.body])).toEqual([
      ["gpu1", { names: ["charts"], skipModules: true }],
    ]);
    expect(server.skillsOn(null, AGENT_ID)).toEqual([]);
    // The detail under the guide lists the machine's Agent with its Uninstall.
    await click(buttonIn(topDialog(), en.plugins.installModel.finish));
    await waitFor(() => offers(`${en.skills.uninstall} ${MACHINE_HELPER}`));
  });

  it("uninstalls from the machine's Agent with one request for the whole plugin, and none per part", async () => {
    const server = await openInstalls([GPU]);
    await waitFor(() => rows().length === 2);
    await installOn(MACHINE_HELPER);
    await click(buttonIn(topDialog(), en.plugins.installModel.finish));
    await waitFor(() => offers(`${en.skills.uninstall} ${MACHINE_HELPER}`));
    await click(button(`${en.skills.uninstall} ${MACHINE_HELPER}`));
    await click(buttonIn(topDialog(), en.skills.uninstall));
    await waitFor(() => !offers(`${en.skills.uninstall} ${MACHINE_HELPER}`));
    const deletes = server.fetch.requests.filter((r) => r.method === "DELETE");
    expect(deletes.map((r) => [r.machine, r.path])).toEqual([
      ["gpu1", `/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/plugins/charts`],
    ]);
    expect(server.skillsOn("gpu1", AGENT_ID)).toEqual([]);
  });

  it("says the install failed when the machine's library does not have the plugin", async () => {
    const server = await openInstalls([{ ...GPU, library: [] }]);
    await waitFor(() => rows().length === 2);
    await click(box(MACHINE_HELPER));
    await click(topDialog().querySelector<HTMLElement>("[data-guide-install]")!);
    await waitFor(() =>
      server.fetch.requests.some((r) => r.machine === "gpu1" && r.method === "POST"),
    );
    // The Agent's step stopped there, with the reason.
    await waitFor(
      () => topDialog().querySelector('li[data-step^="agent:"][data-state="failed"]') !== null,
    );
    expect(server.skillsOn("gpu1", AGENT_ID)).toEqual([]);
  });

  it("keeps a machine's last-seen rows while it is brought back, held with the reason", async () => {
    rememberMachineAgents(PROJECT_ID, "gpu1", [
      {
        agentId: AGENT_ID,
        createdAt: "2026-10-01T00:00:00Z",
        pluginUpdates: [],
      } as unknown as AgentSummary,
    ]);
    const server = await openInstalls([{ ...GPU, reconnecting: true }]);
    await waitFor(() => rows().length === 2);
    expect(rows()).toEqual(["Helper", MACHINE_HELPER]);
    expect(radioHeld(box(MACHINE_HELPER))).toBe(true);
    expect(box(MACHINE_HELPER).closest("label")!.textContent).toContain(
      en.machines.composer.reconnecting,
    );
    expect(radioHeld(box("Helper"))).toBe(false);
    expect(server.fetch.requests.filter((r) => r.machine === "gpu1")).toEqual([]);
  });

  it("offers no row on a machine being brought back that nothing is remembered of", async () => {
    const server = await openInstalls([{ ...GPU, reconnecting: true }]);
    await waitFor(() => rows().length === 1);
    expect(rows()).toEqual(["Helper"]);
    expect(server.fetch.requests.filter((r) => r.machine === "gpu1")).toEqual([]);
  });
});
