// @vitest-environment jsdom
/**
 * The plugin market's 「新建空白 Agent」 (library/plugin/src/web/blank-agent.ts): the install
 * guide's last location choice, a new Agent made for one plugin by the install itself.
 *
 * - Given the install guide for a library plugin, 「新建空白 Agent」 is the last choice of the
 *   location; chosen, Install runs one step that creates the Agent with the plugin in one request,
 *   named after the plugin's title, its id made from the plugin's name — and nothing else is
 *   installed on the side. The library's default-install plugins come along.
 * - Done, the guide says the new Agent has it and the page goes nowhere; the new Agent is in the
 *   location's list, reading Installed.
 * - An id the list already shows is not asked for: the next one is.
 * - A new Agent the server refuses: the guide says the server's reason.
 * - A plugin with a stdio MCP server says, with the new Agent chosen, the command it runs on this
 *   server; nothing is created until Install.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import type { PluginItem } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import {
  PROJECT_ID,
  agentServer,
  buttonIn,
  mountAgentApp,
  topDialog,
  whereIs,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  hasButton,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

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

/** A plugin whose MCP server is a command this server runs. */
const MAIL = {
  name: "mail",
  description: "Mail tools",
  version: "1.0.0",
  title: "Mail tools",
  category: "office-productivity",
  skills: [{ name: "send-mail", description: "Send mail", version: "2026.10.01.1" }],
  hooks: [],
  mcpServers: [
    {
      name: "mail",
      transport: "stdio",
      target: "node mail-server.js",
      setup: [],
      oauth: false,
      signIn: false,
    },
  ],
} as unknown as PluginItem;

const AGENTS_PATH = `/api/projects/${PROJECT_ID}/agents`;

/** The plugin market with `plugin`'s install guide over its detail, the location's list open. */
async function openInstalls(plugin: PluginItem, others: PluginItem[] = []) {
  // jsdom has no ResizeObserver, which the card grid's container queries do not need here.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const server = agentServer(undefined, { library: [plugin, ...others] });
  const router = await mountAgentApp(h(PluginsPage), {
    route: "/plugins",
    at: detailPath(plugin),
  });
  await openGuide(plugin);
  return { server, router };
}

/** Opens the guide from the detail, whose button is `verb`, and its location's list. */
async function openGuide(plugin: PluginItem, verb: string = en.skills.install) {
  const manage = `${verb} ${plugin.name}`;
  await waitFor(() => hasButton(manage));
  await click(button(manage));
  await click(topDialog().querySelector<HTMLElement>("[data-guide-change]")!);
  await waitFor(() => choice("Helper") !== null);
}

/** The market's address with `plugin`'s detail open. */
const detailPath = (plugin: PluginItem) => `/plugins?plugin=${plugin.name}`;

/** The location's choice of that name. */
const choice = (name: string) =>
  topDialog().querySelector<HTMLElement>(`[role="radio"][aria-label="${name}"]`);
/** Whether a kit radio (a `role="radio"` element) is held. */
const isDisabled = (radio: Element) =>
  radio.hasAttribute("data-disabled") || radio.getAttribute("aria-disabled") === "true";

/** Chooses the new Agent, then Install. */
async function installOnBlank() {
  await click(choice(en.plugins.blankAgent)!);
  await click(topDialog().querySelector<HTMLElement>("[data-guide-install]")!);
}

/** The run has ended well. */
const runDone = () =>
  [...topDialog().querySelectorAll("li[data-step]")].every(
    (li) => li.getAttribute("data-state") === "done",
  ) && topDialog().querySelector("li[data-step]") !== null;

describe("installing a plugin on a new blank Agent", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  it("is the location's last choice, and creates the Agent with the plugin in one request", async () => {
    const { server } = await openInstalls(CHARTS);
    const choices = [...topDialog().querySelectorAll('[role="radio"]')].map((box) =>
      box.getAttribute("aria-label"),
    );
    expect(choices.at(-1)).toBe(en.plugins.blankAgent);
    await installOnBlank();
    await waitFor(() => server.writes(AGENTS_PATH).length === 1);
    expect(server.writes(AGENTS_PATH)[0]!.body).toEqual({
      agentId: "charts",
      author: "user",
      name: "Charts",
      plugins: ["charts"],
      defaultPlugins: false,
    });
    await waitFor(runDone);
    expect(server.writes(`${AGENTS_PATH}/charts/plugins`)).toEqual([]);
  });

  it("keeps the library's default-install plugins beside the plugin, so the new Agent gets them too", async () => {
    const goal = {
      ...CHARTS,
      name: "goal",
      title: "Goal mode",
      skills: [],
      defaultInstall: true,
    } as unknown as PluginItem;
    const { server } = await openInstalls(CHARTS, [goal]);
    await installOnBlank();
    await waitFor(() => server.writes(AGENTS_PATH).length === 1);
    expect(server.writes(AGENTS_PATH)[0]!.body).toMatchObject({
      plugins: ["goal", "charts"],
      defaultPlugins: false,
    });
  });

  it("ends on the new Agent having it, the page where it was and the Agent in the list as Installed", async () => {
    const { router } = await openInstalls(CHARTS);
    await installOnBlank();
    await waitFor(runDone);
    expect(topDialog().textContent).toContain(en.plugins.installModel.doneAgents("Charts"));
    expect(whereIs(router)).toBe(detailPath(CHARTS));
    await click(buttonIn(topDialog(), en.plugins.installModel.finish));
    await openGuide(CHARTS, en.plugins.installModel.installAgent);
    const target = choice("Charts")!;
    expect(target.closest("label")?.textContent).toContain(en.plugins.guide.alreadyInstalled);
    expect(isDisabled(target)).toBe(true);
  });

  it("says why the server refused the new Agent", async () => {
    const { server } = await openInstalls(CHARTS);
    server.refuseNext(400, "agent_limit", "This server holds five Agents at most.");
    await installOnBlank();
    await waitFor(() =>
      (topDialog().textContent ?? "").includes("This server holds five Agents at most."),
    );
  });

  it("skips an id the list already shows", async () => {
    const { server } = await openInstalls(CHARTS);
    await installOnBlank();
    await waitFor(runDone);
    await click(buttonIn(topDialog(), en.plugins.installModel.finish));
    await openGuide(CHARTS, en.plugins.installModel.installAgent);
    await installOnBlank();
    await waitFor(() => server.writes(AGENTS_PATH).length === 2);
    expect(server.writes(AGENTS_PATH)[1]!.body).toMatchObject({ agentId: "charts_2" });
  });

  it("says the stdio command a new Agent's plugin runs, and creates nothing before Install", async () => {
    const { server } = await openInstalls(MAIL);
    await click(choice(en.plugins.blankAgent)!);
    expect(topDialog().textContent).toContain("node mail-server.js");
    expect(server.writes(AGENTS_PATH)).toEqual([]);
    await click(topDialog().querySelector<HTMLElement>("[data-guide-install]")!);
    await waitFor(() => server.writes(AGENTS_PATH).length === 1);
    expect(server.writes(AGENTS_PATH)[0]!.body).toMatchObject({ plugins: ["mail"] });
  });
});
