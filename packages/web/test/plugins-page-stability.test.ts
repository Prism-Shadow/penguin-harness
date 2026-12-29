// @vitest-environment jsdom
/**
 * The plugin market's install status while a machine connects, answers slowly, fails or blinks
 * (library/plugin/src/web/plugins-page.tsx, agent-installs.ts). What a plugin's detail says of who has it
 * changes only when an answer says something different — never because a read is in
 * flight, failed, or a machine went out of reach — so every scenario reads the whole sequence of
 * what the card showed, not only where it ended.
 *
 * - Given this server's helper has charts and a connected machine is held, the card reads
 *   Installed and "used by 1 agent" until the machine answers, then "used by 2 agents" (its
 *   helper has charts too); this server's helper is asked once.
 * - Given a machine whose Agent list fails, its helper remembered holding charts, the row keeps
 *   "used by 2 agents", and the machine's Agent in the detail's 「Installed on」 is held with the
 *   failure; brought back, the machine is asked again and this server's
 *   Agents are not.
 * - Given the machine blinks (reconnecting, then back) while the page is open, no status text
 *   changes and this server's Agents are not asked again.
 * - Given the page is left and entered again, its first paint shows the statuses it showed, and
 *   a re-read answering the same changes no text.
 * - Given a machine leaves the Project's list, its Agents stop counting and what was remembered
 *   of their installs is forgotten; this server's stays.
 * - Given an Agent that joins this server while the page is open (made in another window) and whose
 *   installs aren't read yet, the rows keep their groups and places, and the open detail stays.
 * - Given a machine in the Project, the header's overflow menu is there from the first paint and
 *   stays in its place while the machine drops out of reach and comes back; meanwhile the menu's
 *   entry for the machine says it is out of reach.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import type { AgentSummary, PluginItem } from "@prismshadow/penguin-server/api";
import * as api from "../src/api/endpoints";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import {
  cachedAgentInstalls,
  rememberAgentInstalls,
  rememberMachineAgents,
} from "../src/lib/machine-cache";
import { WORKBENCH_UPDATED_EVENT } from "../src/lib/workbench-tabs";
import { publishMachinesChanged } from "../src/state/machines";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import { AGENT_ID, PROJECT_ID, agentServer, mountAgentApp, topDialog } from "./helpers/agent-app";
import type { AgentServer, FakeMachine } from "./helpers/agent-app";
import {
  button,
  click,
  hasButton,
  run,
  settle,
  unmountAll,
  waitFor,
  watchText,
} from "./helpers/dom";
import { json } from "./helpers/fetch";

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

/** The machine's `helper` as its list answers it, for remembering it before the page opens. */
const GPU_HELPER = {
  agentId: AGENT_ID,
  name: AGENT_ID,
  createdAt: "2026-10-01T00:00:00Z",
  activeSessionCount: 0,
  sessionCount: 0,
  sessionActivity: [],
  toolCount: 2,
  version: 1,
  kernelOutdated: false,
  vaultKeyCount: 1,
  scheduleCount: 0,
  skillCount: 0,
  hookCount: 0,
  workbenchCount: 0,
  memoryCount: 0,
  apiEnabled: false,
  pluginUpdates: [],
} as AgentSummary;

/** The machine's `helper`, as the dialog's buttons name it. */
const MACHINE_HELPER = `${AGENT_ID} ${en.chat.machineTag("gpu-box")}`;

// One line of the detail names the Agents that carry the plugin.
const COUNT = "[data-holders]";
const textOf = (selector: string) => document.querySelector(selector)?.textContent?.trim() ?? null;
const counts = () => watchText(COUNT, (node) => node.textContent?.trim() ?? "");
const offlineNotice = () =>
  document.body.textContent?.includes(en.appCenter.machinesOffline("gpu-box"));
const PICKER = `button[aria-label="${en.plugins.viewMachine}"]`;
/** The page header's controls, in the order they sit. */
const headerControls = () =>
  [...document.querySelectorAll("button")]
    .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "")
    .filter((name) =>
      [en.plugins.viewMachine, en.plugins.importPlugin, "More actions"].includes(name),
    );
/** The entries of the open machine picker. */
const pickerEntries = () =>
  [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent?.trim() ?? "");
/** What the row offers: Open once an Agent has it. */
const ACTION = '[data-plugin="charts"] [data-market-action]';

const ON_AGENTS_1 = en.plugins.market.installedOn("Helper", 1);
const ON_AGENTS_2 = en.plugins.market.installedOn(
  `Helper, ${AGENT_ID} ${en.chat.machineTag("gpu-box")}`,
  2,
);

/** Reads of an Agent's installed plugins answered so far on that server (null: this one). */
const installsReads = (server: AgentServer, machine: string | null) =>
  server
    .requests()
    .filter(
      (r) =>
        r.method === "GET" && r.machine === machine && /\/agents\/[^/]+\/plugins$/.test(r.path),
    ).length;

/** Reads of the machine's Agent list answered so far. */
const listReads = (server: AgentServer, machine: string) =>
  server
    .requests()
    .filter(
      (r) =>
        r.method === "GET" &&
        r.machine === machine &&
        r.path === `/api/projects/${PROJECT_ID}/agents`,
    ).length;

/** The fake server with charts installed on this server's helper and, when asked, on the machine's. */
async function serverWithCharts(onMachine: boolean) {
  const server = agentServer(undefined, { machines: [GPU], library: [CHARTS] });
  await api.installAgentPlugins(PROJECT_ID, AGENT_ID, ["charts"], null);
  const machineInstalls = onMachine
    ? await api.installAgentPlugins(PROJECT_ID, AGENT_ID, ["charts"], "gpu1")
    : null;
  return { server, machineInstalls };
}

/** The market with the plugin's detail open. */
const DETAIL = "/plugins?plugin=charts";
const openPage = (at = DETAIL) => mountAgentApp(h(PluginsPage), { route: "/plugins", at });

/** Reads of the Project's machine list answered so far: how the page hears of a link change. */
const machinesReads = (server: AgentServer) =>
  server.requests().filter((r) => r.path === `/api/projects/${PROJECT_ID}/machines`).length;

/** Takes the machine out of reach, or brings it back, and waits until the page has read so. */
async function setReachable(server: AgentServer, reachable: boolean) {
  const before = machinesReads(server);
  server.setReconnecting("gpu1", !reachable);
  await run(() => publishMachinesChanged());
  await waitFor(() => machinesReads(server) > before, 40);
  await settle();
}

describe("the plugin market while a machine connects, fails or blinks", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
    vi.useRealTimers();
  });

  it("counts one Agent while the machine is held, then two once it answers", async () => {
    const { server } = await serverWithCharts(true);
    const gpu = server.hold("gpu1");
    const installs = counts();
    await openPage();
    await waitFor(() => textOf(COUNT) === ON_AGENTS_1, 40);
    for (let i = 0; i < 5; i++) await settle();
    expect(installs.texts().filter((value) => value !== "")).toEqual([ON_AGENTS_1]);

    await run(() => gpu.release());
    await waitFor(() => textOf(COUNT) === ON_AGENTS_2, 40);
    expect(installs.texts().filter((value) => value !== "")).toEqual([ON_AGENTS_1, ON_AGENTS_2]);
    expect(installsReads(server, null)).toBe(1);
  });

  it("keeps the count through a machine whose list fails, holds its row with the failure, and asks only it once back", async () => {
    const { server, machineInstalls } = await serverWithCharts(true);
    rememberMachineAgents(PROJECT_ID, "gpu1", [GPU_HELPER]);
    rememberAgentInstalls(PROJECT_ID, "gpu1", AGENT_ID, machineInstalls!);
    server.failNext("gpu1", new RegExp(`^/api/projects/${PROJECT_ID}/agents$`));
    const installs = counts();
    await openPage();
    await waitFor(() => listReads(server, "gpu1") >= 1 && textOf(COUNT) === ON_AGENTS_2, 40);
    expect(installs.texts().filter((value) => value !== "")).toEqual([ON_AGENTS_2]);

    // The detail's 「Installed on」 holds the machine's Agent with the failure, not this server's.
    const machineRow = () => button(`${en.plugins.uninstallRun.fromAgent} · ${MACHINE_HELPER}`);
    expect(isHeld(machineRow())).toBe(true);
    expect(machineRow().getAttribute("aria-description")).toContain(
      en.machines.composer.failed("").trim(),
    );
    expect(button(`${en.plugins.uninstallRun.fromAgent} · Helper`).disabled).toBe(false);
    expect(topDialog().textContent).not.toContain(en.common.loading);

    const localReads = installsReads(server, null);
    const machineReads = listReads(server, "gpu1");
    await setReachable(server, false);
    await setReachable(server, true);
    await waitFor(() => listReads(server, "gpu1") > machineReads && !isHeld(machineRow()), 40);
    expect(installsReads(server, null)).toBe(localReads);
    expect(installs.texts().filter((value) => value !== "")).toEqual([ON_AGENTS_2]);
  });

  it("changes no status text and asks this server nothing when the machine blinks", async () => {
    const { server } = await serverWithCharts(true);
    await openPage();
    await waitFor(() => textOf(COUNT) === ON_AGENTS_2, 40);
    const installs = counts();
    const localReads = installsReads(server, null);

    await setReachable(server, false);
    expect(offlineNotice()).toBe(true);
    await setReachable(server, true);
    await waitFor(() => !offlineNotice(), 40);
    expect(installs.texts().filter((value) => value !== "")).toEqual([ON_AGENTS_2]);
    expect(installsReads(server, null)).toBe(localReads);
  });

  it("opens again on the statuses it showed, and a re-read answering the same changes nothing", async () => {
    // Only the clock is faked: a return more than two seconds later reads every Agent again.
    vi.useFakeTimers({ toFake: ["Date"] });
    const { server } = await serverWithCharts(true);
    const router = await openPage();
    await waitFor(() => textOf(COUNT) === ON_AGENTS_2, 40);
    await run(() => router.navigate("/chat"));
    expect(textOf(COUNT)).toBeNull();

    vi.setSystemTime(Date.now() + 3_000);
    const localReads = installsReads(server, null);
    const installs = counts();
    await run(() => router.navigate(DETAIL));
    expect(textOf(COUNT)).toBe(ON_AGENTS_2);
    await waitFor(() => installsReads(server, null) === localReads + 1, 40);
    for (let i = 0; i < 5; i++) await settle();
    expect(installs.texts().filter((value) => value !== "")).toEqual([ON_AGENTS_2]);
  });

  it("forgets what it remembered of a machine that leaves the Project's list", async () => {
    await serverWithCharts(true);
    await openPage();
    await waitFor(() => textOf(COUNT) === ON_AGENTS_2, 40);
    expect(cachedAgentInstalls(PROJECT_ID, "gpu1", AGENT_ID)).not.toBeNull();

    // The machine is removed: the server's machine list stops naming it.
    const serverFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
      const res = await serverFetch(input, init);
      const path = new URL(String(input), "http://localhost").pathname;
      if (path !== `/api/projects/${PROJECT_ID}/machines`) return res;
      const body = (await res.json()) as { machines: Array<{ machineId: string | null }> };
      return json({ ...body, machines: body.machines.filter((m) => m.machineId !== "gpu1") });
    });
    await run(() => publishMachinesChanged());
    await waitFor(() => textOf(COUNT) === ON_AGENTS_1, 40);
    expect(cachedAgentInstalls(PROJECT_ID, "gpu1", AGENT_ID)).toBeNull();
    expect(cachedAgentInstalls(PROJECT_ID, null, AGENT_ID)).not.toBeNull();
  });

  it("stays as it is while an Agent that just joined this server is read", async () => {
    const MAPS = {
      ...CHARTS,
      name: "maps",
      title: "Maps",
      skills: [{ name: "map", description: "Draw a map", version: "2026.10.01.1" }],
    } as PluginItem;
    const server = agentServer(undefined, { library: [CHARTS, MAPS] });
    await api.installAgentPlugins(PROJECT_ID, AGENT_ID, ["charts"], null);
    await openPage();
    await waitFor(() => textOf(COUNT) === ON_AGENTS_1, 40);
    const rows = () =>
      [...document.querySelectorAll("[data-market-group]")].map((group) => [
        group.getAttribute("data-market-group"),
        ...[...group.querySelectorAll("[data-plugin]")].map((row) =>
          row.getAttribute("data-plugin"),
        ),
      ]);
    const before = rows();
    expect(before).toEqual([
      ["offers", "maps"],
      ["installed", "charts"],
    ]);
    const detail = topDialog();
    const action = document.querySelector(ACTION);

    // Another window makes an Agent; this page hears of it and asks what it has.
    const listed = () =>
      server
        .requests()
        .filter((r) => r.method === "GET" && r.path === `/api/projects/${PROJECT_ID}/agents`)
        .length;
    const lists = listed();
    const slow = server.holdNext(null, /\/agents\/joined\/plugins$/);
    await run(() =>
      fetch(`/api/projects/${PROJECT_ID}/agents/import?agentId=joined`, { method: "POST" }),
    );
    await run(() =>
      window.dispatchEvent(
        new CustomEvent(WORKBENCH_UPDATED_EVENT, { detail: { projectId: PROJECT_ID } }),
      ),
    );
    await waitFor(() => listed() > lists, 40);
    for (let i = 0; i < 5; i++) await settle();
    expect(rows()).toEqual(before);
    expect(topDialog()).toBe(detail);
    expect(document.querySelector(ACTION)).toBe(action);

    const reads = installsReads(server, null);
    await run(() => slow.release());
    await waitFor(() => installsReads(server, null) > reads, 40);
    await settle();
    expect(rows()).toEqual(before);
    expect(topDialog()).toBe(detail);
  });

  it("keeps the machine picker in its place while the machine drops out of reach and comes back", async () => {
    const { server } = await serverWithCharts(false);
    // The words the picker shows: its value, not the select's icon beside it.
    const picker = watchText(
      PICKER,
      (node) => node.querySelector('[data-slot="select-value"]')?.textContent?.trim() ?? "",
    );
    await openPage("/plugins");
    await waitFor(
      () => hasButton(en.plugins.viewMachine) && textOf(ACTION) === en.plugins.openApp,
      40,
    );
    const controls = headerControls();
    expect(controls).toEqual([en.plugins.viewMachine, en.plugins.importPlugin, "More actions"]);

    await setReachable(server, false);
    expect(headerControls()).toEqual(controls);
    await click(button(en.plugins.viewMachine));
    expect(pickerEntries()).toEqual([
      en.plugins.allMachines,
      en.plugins.thisServer,
      en.plugins.machineOutOfReach("gpu-box"),
    ]);
    await click(button(en.plugins.viewMachine));

    await setReachable(server, true);
    await click(button(en.plugins.viewMachine));
    expect(pickerEntries()).toEqual([en.plugins.allMachines, en.plugins.thisServer, "gpu-box"]);
    await click(button(en.plugins.viewMachine));
    expect(headerControls()).toEqual(controls);
    expect(picker.texts()).toEqual([en.plugins.allMachines]);
  });
});
