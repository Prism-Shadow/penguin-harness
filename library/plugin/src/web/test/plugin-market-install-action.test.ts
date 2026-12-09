// @vitest-environment jsdom
/**
 * The market row's one action and the install guide behind it
 * (library/plugin/src/web/plugin-card.tsx's `marketCard` branch, plugin-install-guide.tsx), on the
 * real Plugins page over the fake server.
 *
 * - Given a plugin no Agent has, its row offers Install alone. Install opens the guide on About
 *   (what it adds, its version); Next shows the location with the current Agent ticked; Install
 *   runs as one step line and ends on Open, which starts a chat with the Agent it went to. The row now reads
 *   Open.
 * - Given an install on another Agent, the next guide defaults to that Agent, and the row's Open
 *   opens with it rather than with the current Agent.
 * - Given an Agent another machine carries the plugin on, the row reads Open; the detail's
 *   「Installed on」 lists that Agent.
 * - Given the detail of an installed plugin, Uninstall on an Agent asks first, then removes it as
 *   a one-step run in the same dialog (its log folded), and the row offers Install again.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import type { PluginItem } from "@prismshadow/penguin-server/api";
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
import { button, click, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";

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

/** The row's action button, when it has one. */
const action = (name = "charts") =>
  document.querySelector<HTMLButtonElement>(`[data-plugin="${name}"] [data-market-action]`);
const kind = (name = "charts") => action(name)?.getAttribute("data-market-action");
/** The guide's checkbox for an Agent. */
const spot = (agent: string) =>
  topDialog().querySelector<HTMLInputElement>(`input[type="checkbox"][aria-label="${agent}"]`)!;
/** The guide's step on show, by its name in the step trail; its last once every step is done. */
const step = () => {
  const current = topDialog().querySelector('[aria-current="step"]');
  if (current) return current.textContent?.replace(/^\d+/, "");
  const all = [...topDialog().querySelectorAll("[data-step-state]")];
  return all.length > 0 && all.every((li) => li.getAttribute("data-step-state") === "done")
    ? all.at(-1)!.textContent
    : undefined;
};
/** The agent the chat a navigation opened is for. */
const chatAgent = (router: Awaited<ReturnType<typeof openMarket>>) =>
  (router.state.location.state as { agentId?: string } | null)?.agentId;

async function openMarket() {
  return mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });
}

/** Installs `name` through its row's guide on the named Agents (the current one ticked or not). */
async function installThroughGuide(name: string, on: string[]) {
  await click(action(name)!);
  await click(topDialog().querySelector("[data-guide-next]")!);
  for (const agent of ["Helper", "Writer"]) {
    const box = spot(agent);
    if (box.checked !== on.includes(agent)) await click(box);
  }
  await click(buttonIn(topDialog(), en.skills.install));
  await waitFor(() => step() === en.plugins.guide.steps.installing, 40);
}

describe("the market row and its install guide", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  it("walks Install through About, Location and Install, and Open starts a chat with the Agent", async () => {
    agentServer(undefined, { library: [CHARTS] });
    const router = await openMarket();
    await waitFor(() => kind() === "install" && !action()!.disabled, 40);
    expect(action()!.textContent).toBe(en.skills.install);

    await click(action()!);
    expect(step()).toBe(en.plugins.guide.steps.about);
    expect(topDialog().textContent).toContain(en.plugins.guide.skills(1));
    expect(topDialog().textContent).toContain("1.0.0");

    await click(topDialog().querySelector("[data-guide-next]")!);
    expect(step()).toBe(en.plugins.guide.steps.location);
    // No install yet on this browser: the current Agent is where it goes.
    expect(spot("Helper").checked).toBe(true);

    await click(buttonIn(topDialog(), en.skills.install));
    await waitFor(() => step() === en.plugins.guide.steps.installing, 40);
    expect(topDialog().textContent).toContain(en.plugins.installModel.doneAgents("Helper"));

    await click(buttonIn(topDialog(), en.plugins.openApp));
    expect(whereIs(router)).toMatch(/^\/chat\//);
    expect(chatAgent(router)).toBe(AGENT_ID);
  });

  it("defaults the next guide to the Agent last installed on, and Open opens with that Agent", async () => {
    agentServer(undefined, { library: [CHARTS, NOTES], moreAgents: [WRITER] });
    const router = await openMarket();
    await waitFor(() => kind("charts") === "install" && !action("charts")!.disabled, 40);

    await installThroughGuide("charts", ["Writer"]);
    await click(buttonIn(topDialog(), en.plugins.installModel.finish));
    await waitFor(() => kind("charts") === "open", 40);

    await click(action("notes")!);
    await click(topDialog().querySelector("[data-guide-next]")!);
    expect(spot("Writer").checked).toBe(true);
    expect(spot("Helper").checked).toBe(false);
    await click(buttonIn(topDialog(), en.plugins.guide.back));
    await click(buttonIn(topDialog(), en.common.cancel));

    // The current Agent is Helper, yet Open goes to the Agent that installed it.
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
  });

  it("uninstalls from an Agent in the detail after asking, and the row offers Install again", async () => {
    agentServer(undefined, { library: [CHARTS] });
    await api.installAgentPlugins(PROJECT_ID, AGENT_ID, ["charts"], null);
    await openMarket();
    await waitFor(() => kind() === "open", 40);

    await click(document.querySelector('[data-plugin="charts"] [data-store-open]')!);
    await click(button(`${en.skills.uninstall} Helper`));
    const confirm = topDialog();
    const yes = [...confirm.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === en.skills.uninstall,
    )!;
    await click(yes);
    await waitFor(() => document.querySelector("[data-installed-on]") === null, 40);
    // The uninstall ran as one step in the same dialog, its log folded, and ends on Finish.
    await waitFor(
      () =>
        topDialog().querySelector('li[data-step^="agent:"]')?.getAttribute("data-state") === "done",
      40,
    );
    expect(topDialog().querySelector("[data-log-fold]")!.getAttribute("data-log-fold")).toBe(
      "closed",
    );
    await click(buttonIn(topDialog(), en.plugins.installModel.finish));
    // The row under the detail is back to Install.
    await waitFor(() => kind() === "install", 40);
  });
});
