// @vitest-environment jsdom
/**
 * The market row's one action and the install guide behind it
 * (library/plugin/src/web/plugin-card.tsx's `marketCard` branch, plugin-install-guide.tsx), on the
 * real Plugins page over the fake server.
 *
 * - Install shows a download arrow and Open a grabbing hand, each with a name and a hint.
 *   Their labels are visible on the detail page and hidden on the row, card and guide.
 *   Given a plugin no Agent has, its row offers Install alone. Install opens the guide on one page
 *   (what it adds, its version, and where it goes: the current Agent without a General Agent);
 *   its Install runs as one step line and ends on Open, which starts a chat with the Agent it
 *   went to. The row now reads Open.
 * - Given an install on another Agent, the next guide still starts on the current Agent, and the
 *   row's Open opens with the Agent that installed it rather than with the current one.
 * - Given an Agent another machine carries the plugin on, the row reads Open; the detail's
 *   Installed on section lists that Agent.
 * - Given a plugin with an installed workbench, its card and the workbench in its detail
 *   show the same grabbing hand for Open. Their hints identify what each opens.
 * - Given the detail of an installed plugin, Remove from Agent asks first, then removes it as
 *   a one-step run in the same dialog (its log folded), and the row offers Install again.
 * - Given a market package not on the server, whose guide opens while what the Agents hold is
 *   still being read: the location says it is loading and Install waits; once the Agents are in,
 *   the location is the current Agent, and one Install downloads the package and puts it on that
 *   Agent — the row reads Open, with no second Install (owner report, 2026-12-16).
 * - Given a link to a market package, whose detail starts the install: the download turns it into
 *   a library plugin and the install goes on, and ends on the Agent. Closing the detail while it
 *   runs changes nothing.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import type { PluginIndexEntry, PluginItem } from "@prismshadow/penguin-server/api";
import { ICONS } from "@prismshadow/penguin-ui";
import { api, setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import {
  AGENT_ID,
  PROJECT_ID,
  agentServer,
  buttonIn,
  mountAgentApp,
  topDialog,
  whereIs,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import type { FakeMachine } from "@prismshadow/penguin-web/test-helpers/agent-app";
import { button, click, run, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";

const plugin = (name: string, title: string) =>
  ({
    name,
    description: `${title} things`,
    version: "1.0.0",
    title,
    category: "office-productivity",
    skills: [{ name: `${name}-skill`, description: title, version: "2026.10.01.1" }],
    hooks: [],
    mcpServers: [],
  }) as unknown as PluginItem;
const CHARTS = plugin("charts", "Charts");
const NOTES = plugin("notes", "Notes");
const WRITER = { agentId: "writer", name: "Writer" };
/** Charts as the published index lists it, before any server has downloaded it. */
const CHARTS_ENTRY: PluginIndexEntry = {
  name: "@acme/charts",
  version: "1.0.0",
  title: "Charts",
  description: "Charts things",
  authors: ["Acme"],
  license: "MIT",
  categories: ["office-productivity"],
};
/** What the server's download of it puts in the library. */
const CHARTS_DOWNLOADED = {
  ...CHARTS,
  package: "@acme/charts",
  source: "installed",
} as unknown as PluginItem;

/** The row's action button, when it has one. */
const action = (name = "charts") =>
  document.querySelector<HTMLButtonElement>(`[data-plugin="${name}"] [data-market-action]`);
const kind = (name = "charts") => action(name)?.getAttribute("data-market-action");
function expectIcon(
  button: HTMLButtonElement,
  action: "install" | "open",
  name: string,
  hint = name,
  text = "",
) {
  expect(button.getAttribute("aria-label")).toBe(name);
  expect(button.getAttribute("data-tooltip")).toBe(hint);
  expect(button.textContent).toBe(text);
  expect(button.getAttribute("data-plugin-action")).toBe(action);
  expect(button.getAttribute("data-variant")).toBe(action === "install" ? "primary" : "secondary");
  const path = action === "install" ? ICONS.download : ICONS.handGrab;
  expect(button.querySelector(`svg path[d="${path}"][fill="none"]`)).not.toBeNull();
}
/** The guide's location choice for an Agent. */
const spot = (agent: string) =>
  topDialog().querySelector<HTMLInputElement>(`input[type="radio"][aria-label="${agent}"]`)!;
/** The guide's page on show: the plugin with its location, or the run. */
const page = () => topDialog().querySelector("[data-guide-page]")?.getAttribute("data-guide-page");
/** The run has ended well: every step of its line done. */
const runDone = () => {
  const all = [...topDialog().querySelectorAll("li[data-step]")];
  return all.length > 0 && all.every((li) => li.getAttribute("data-state") === "done");
};
/** Opens the location's list of Agents. */
const change = () => click(topDialog().querySelector("[data-guide-change]")!);
/** The guide's Install. */
const install = () => click(topDialog().querySelector("[data-guide-install]")!);
/** The agent the chat a navigation opened is for. */
const chatAgent = (router: Awaited<ReturnType<typeof openMarket>>) =>
  (router.state.location.state as { agentId?: string } | null)?.agentId;

async function openMarket() {
  return mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });
}

/** Installs `name` through its row's guide on the named Agent. */
async function installThroughGuide(name: string, on: string) {
  await click(action(name)!);
  await change();
  await click(spot(on));
  await install();
  await waitFor(runDone, 40);
}

describe("the market row and its install guide", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  it("installs from one page with one Install, and Open starts a chat with the Agent", async () => {
    agentServer(undefined, { library: [CHARTS] });
    const router = await openMarket();
    await waitFor(() => kind() === "install" && !action()!.disabled, 40);
    expectIcon(action()!, "install", en.plugins.market.installNamed("Charts"), en.skills.install);

    await click(action()!);
    expect(page()).toBe("about");
    expect(topDialog().textContent).toContain(en.plugins.guide.skills(1));
    expect(topDialog().textContent).toContain("1.0.0");
    // No General Agent here: the current Agent is where it goes.
    expect(topDialog().querySelector("[data-guide-location]")!.textContent).toContain("Helper");
    expectIcon(buttonIn(topDialog(), en.skills.install), "install", en.skills.install);

    await install();
    await waitFor(runDone, 40);
    expect(topDialog().textContent).toContain(en.plugins.installModel.doneAgents("Helper"));

    const open = buttonIn(topDialog(), en.plugins.openApp);
    expectIcon(open, "open", en.plugins.openApp);
    await click(open);
    expect(whereIs(router)).toMatch(/^\/chat\//);
    expect(chatAgent(router)).toBe(AGENT_ID);
  });

  it("starts the next guide on the current Agent still, and Open opens with the Agent that installed it", async () => {
    agentServer(undefined, { library: [CHARTS, NOTES], moreAgents: [WRITER] });
    const router = await openMarket();
    await waitFor(() => kind("charts") === "install" && !action("charts")!.disabled, 40);

    await installThroughGuide("charts", "Writer");
    await click(buttonIn(topDialog(), en.plugins.installModel.finish));
    await waitFor(() => kind("charts") === "open", 40);

    await click(action("notes")!);
    await change();
    expect(spot("Helper").checked).toBe(true);
    expect(spot("Writer").checked).toBe(false);
    await click(buttonIn(topDialog(), en.common.cancel));

    // The current Agent is Helper, yet Open goes to the Agent that installed it.
    expectIcon(
      action("charts")!,
      "open",
      en.plugins.market.openNamed("Charts"),
      en.plugins.market.openChatWith("Writer"),
    );
    await click(action("charts")!);
    expect(chatAgent(router)).toBe(WRITER.agentId);
  });

  it("reads Open for a plugin a machine's Agent carries, and lists that Agent in the detail", async () => {
    const gpu: FakeMachine = {
      machineId: "gpu1",
      alias: "gpu-box",
      agents: [AGENT_ID],
      library: [CHARTS],
    };
    agentServer(undefined, { machines: [gpu], library: [CHARTS] });
    await api.installAgentPlugins(PROJECT_ID, AGENT_ID, ["charts"], "gpu1");
    await openMarket();
    await waitFor(() => kind() === "open", 40);

    await click(document.querySelector('[data-plugin="charts"] [data-store-open]')!);
    const section = topDialog().querySelector("[data-installed-on]")!;
    expect(section.textContent).toContain(en.chat.machineTag("gpu-box"));
    expectIcon(
      buttonIn(topDialog(), en.plugins.market.openNamed("charts")),
      "open",
      en.plugins.market.openNamed("charts"),
      action()!.getAttribute("data-tooltip")!,
      en.plugins.openApp,
    );
    expectIcon(
      buttonIn(topDialog(), `${en.skills.install} charts`),
      "install",
      `${en.skills.install} charts`,
      en.skills.install,
      en.skills.install,
    );
  });

  it("shows the grabbing hand on the card and for its installed workbench in the detail", async () => {
    const board = { name: "board", version: "1.0.0" };
    agentServer(undefined, {
      library: [{ ...CHARTS, workbenches: [board] }],
      parts: { receipts: [{ ...board, plugin: CHARTS.name }] },
    });
    await api.installAgentPlugins(PROJECT_ID, AGENT_ID, [CHARTS.name], null);
    await openMarket();
    await waitFor(() => kind() === "open", 40);
    await click(button(en.plugins.cardsLayout));
    const card = document.querySelector('article[data-plugin="charts"]')!;
    const open = en.plugins.market.openNamed("Charts");
    expectIcon(buttonIn(card, open), "open", open, en.plugins.market.openAppWith("Helper"));

    await click(card.querySelector("button")!);
    const openBoard = en.plugins.market.openNamed(board.name);
    expectIcon(
      buttonIn(topDialog(), openBoard),
      "open",
      openBoard,
      en.plugins.openAppHint,
      en.plugins.openApp,
    );
  });

  for (const closing of [false, true]) {
    it(`installs a linked package on the Agent${closing ? ", its detail closed meanwhile" : ""}`, async () => {
      const server = agentServer(undefined, {
        registry: [CHARTS_ENTRY],
        serverInstalls: { "@acme/charts": CHARTS_DOWNLOADED },
      });
      const router = await mountAgentApp(h(PluginsPage), {
        route: "/plugins",
        at: "/plugins?plugin=charts",
      });
      const detailInstall = () =>
        document.querySelector<HTMLButtonElement>('[role="dialog"] [data-plugin-action="install"]');
      await waitFor(() => detailInstall()?.disabled === false, 40);
      await click(detailInstall()!);
      const guideInstall = () =>
        topDialog().querySelector<HTMLButtonElement>("[data-guide-install]");
      await waitFor(() => guideInstall()?.disabled === false, 40);
      const reading = server.holdNext(null, /\/api\/plugins$/);
      await install();
      if (closing) await run(() => router.navigate("/plugins"));
      reading.release();
      await waitFor(() => server.skillsOn(null, AGENT_ID).includes("charts-skill"), 40);
      await waitFor(() => kind() === "open", 40);
    });
  }

  it("waits for the Agents to be read, then one Install downloads the package and puts it on the Agent", async () => {
    const server = agentServer(undefined, {
      registry: [CHARTS_ENTRY],
      serverInstalls: { "@acme/charts": CHARTS_DOWNLOADED },
    });
    // What the Agent holds is answered late, as on a server with many Agents.
    const slow = server.holdNext(null, /\/agents\/[^/]+\/plugins$/);
    await openMarket();
    await waitFor(() => kind() === "install" && !action()!.disabled, 40);

    await click(action()!);
    expect(page()).toBe("about");
    const location = () => topDialog().querySelector("[data-guide-location]")!.textContent;
    const guideInstall = () =>
      topDialog().querySelector<HTMLButtonElement>("[data-guide-install]")!;
    expect(location()).toContain(en.common.loading);
    expect(guideInstall().disabled).toBe(true);

    slow.release();
    await waitFor(() => location()?.includes("Helper") === true && !guideInstall().disabled, 40);
    await install();
    await waitFor(runDone, 40);
    const steps = [...topDialog().querySelectorAll("li[data-step]")].map((li) =>
      li.getAttribute("data-step"),
    );
    expect(steps).toEqual(["fetch", `agent:${AGENT_ID}`]);
    expect(server.skillsOn(null, AGENT_ID)).toContain("charts-skill");

    await click(buttonIn(topDialog(), en.plugins.installModel.finish));
    await waitFor(() => kind() === "open", 40);
    await click(document.querySelector('[data-plugin="charts"] [data-store-open]')!);
    const detail = topDialog();
    expect(detail.textContent).toContain("Helper");
    expect(detail.textContent).not.toContain(en.plugins.readmeAfterInstall);
    expect(detail.querySelector(".showcase-product-hero")?.textContent).not.toContain(
      en.plugins.status.available,
    );
  });

  it("uninstalls from an Agent in the detail after asking, and the row offers Install again", async () => {
    agentServer(undefined, { library: [CHARTS] });
    await api.installAgentPlugins(PROJECT_ID, AGENT_ID, ["charts"], null);
    await openMarket();
    await waitFor(() => kind() === "open", 40);

    await click(document.querySelector('[data-plugin="charts"] [data-store-open]')!);
    const { fromAgent, flowTitle } = en.plugins.uninstallRun;
    const remove = button(`${fromAgent} · Helper`);
    expect(remove.textContent).toBe(fromAgent);
    expect(remove.querySelector(`svg path[d="${ICONS.minus}"]`)).not.toBeNull();
    await click(remove);
    expect(topDialog().getAttribute("aria-label")).toBe(flowTitle("Charts", "agent"));
    await click(buttonIn(topDialog(), fromAgent));
    await waitFor(() => document.querySelector("[data-installed-on]") === null, 40);
    // The uninstall ran as one step in the same dialog, its log folded, and ends on Finish.
    await waitFor(
      () =>
        topDialog().querySelector('li[data-step^="agent:"]')?.getAttribute("data-state") === "done",
      40,
    );
    expect(topDialog().querySelector("h2")?.textContent).toBe(
      en.plugins.uninstallRun.doneTitle("Charts", "agent"),
    );
    expect(topDialog().querySelector("[data-log-fold]")!.getAttribute("data-log-fold")).toBe(
      "closed",
    );
    await click(buttonIn(topDialog(), en.plugins.installModel.finish));
    // The detail's empty Agent list offers a distinct, named shortcut to Install.
    expectIcon(
      buttonIn(topDialog(), en.plugins.installModel.installAgent),
      "install",
      en.plugins.installModel.installAgent,
      en.plugins.installModel.installAgent,
      en.plugins.installModel.installAgent,
    );
    await waitFor(() => kind() === "install", 40);
  });
});
