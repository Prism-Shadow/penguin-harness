// @vitest-environment jsdom
/**
 * The plugin market's 「新建空白 Agent」 (features/plugins/blank-agent.tsx, from plugin-card.tsx's
 * install popover): a new Agent made for one plugin through the Agents page's Create agent dialog.
 *
 * - Given the install popover of a library plugin on the server, its new blank agent closes the
 *   popover and opens Create agent, named after the plugin's title; Create sends one request that
 *   creates the Agent with the plugin, and nothing else is installed on the side.
 * - Once created, the dialog closes — the page goes nowhere — and the plugin's button reads what
 *   the plugin is for on the new Agent.
 * - One Escape closes the untouched Create agent dialog without asking, and leaves the page.
 * - A plugin with a stdio MCP server asks before the Agent is created, naming the command it runs
 *   on this server; nothing is created until that is confirmed.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import type { PluginItem } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { PluginPage } from "../src/features/plugins/plugin-page";
import {
  PROJECT_ID,
  agentServer,
  buttonIn,
  fieldIn,
  mountAgentApp,
  topDialog,
  whereIs,
} from "./helpers/agent-app";
import {
  button,
  click,
  dialogs,
  hasButton,
  pressEscape,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";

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

/** The plugin's page in the market, with its install popover open. */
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
  const router = await mountAgentApp(h(PluginPage), {
    route: "/plugins/:pluginName",
    at: detailPath(plugin),
  });
  const manage = `${en.skills.install} · ${plugin.title ?? plugin.name}`;
  await waitFor(() => hasButton(manage));
  await click(button(manage));
  await waitFor(() => hasButton(en.plugins.blankAgent));
  return { server, router };
}

/** The address of `plugin`'s page. */
const detailPath = (plugin: PluginItem) => `/plugins/${plugin.name}`;

/** The popover closes as Create agent opens: no dialog stays under it. */
const UNDER = 0;

/** Presses the popover's new blank agent: Create agent opens in its place. */
async function openBlank() {
  await click(buttonIn(topDialog(), en.plugins.blankAgent));
  await waitFor(() => dialogs().length === UNDER + 1);
}

const create = () => buttonIn(topDialog(), en.common.create);

describe("installing a plugin on a new blank Agent", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  it("opens Create agent over the list named after the plugin, and creates the Agent with it in one request", async () => {
    const { server } = await openInstalls(CHARTS);
    await openBlank();
    expect(fieldIn(topDialog(), en.common.name).value).toBe("Charts");

    await type(fieldIn(topDialog(), en.agent.id), "chart_maker");
    await click(create());
    await waitFor(() => server.writes(AGENTS_PATH).length === 1);
    expect(server.writes(AGENTS_PATH)[0]!.body).toEqual({
      agentId: "chart_maker",
      author: "user",
      name: "Charts",
      plugins: ["charts"],
      defaultPlugins: false,
    });
    expect(server.writes(`${AGENTS_PATH}/chart_maker/plugins`)).toEqual([]);
  });

  it("keeps the library's default-install plugins ticked beside the plugin, so the new Agent gets them too", async () => {
    const goal = {
      ...CHARTS,
      name: "goal",
      title: "Goal mode",
      skills: [],
      defaultInstall: true,
    } as unknown as PluginItem;
    const { server } = await openInstalls(CHARTS, [goal]);
    await openBlank();

    await type(fieldIn(topDialog(), en.agent.id), "chart_maker");
    await click(create());
    await waitFor(() => server.writes(AGENTS_PATH).length === 1);
    expect(server.writes(AGENTS_PATH)[0]!.body).toMatchObject({
      plugins: ["goal", "charts"],
      defaultPlugins: false,
    });
  });

  it("closes the dialog on the plugin's page, its button reading what the plugin is for on the new Agent", async () => {
    const { router } = await openInstalls(CHARTS);
    await openBlank();
    await type(fieldIn(topDialog(), en.agent.id), "chart_maker");
    await click(create());
    await waitFor(() => dialogs().length === UNDER);
    // Never Install again: the new Agent carries it, and the button ends on its quick start.
    await waitFor(() => hasButton(`${en.plugins.quickAction} · Charts`));
    expect(whereIs(router)).toBe(detailPath(CHARTS));
  });

  it("closes the untouched dialog on one Escape without asking, and leaves the page", async () => {
    await openInstalls(CHARTS);
    await openBlank();
    await pressEscape();
    expect(hasButton(en.common.discard)).toBe(false);
    expect(dialogs()).toHaveLength(UNDER);
    expect(document.querySelector("h1")?.textContent).toBe("Charts");
  });

  it("asks before creating an Agent whose plugin runs a stdio server, and creates nothing until confirmed", async () => {
    const { server } = await openInstalls(MAIL);
    await openBlank();
    await type(fieldIn(topDialog(), en.agent.id), "mailer");
    await click(create());
    expect(dialogs()).toHaveLength(UNDER + 2);
    expect(topDialog().textContent).toContain("node mail-server.js");
    expect(server.writes(AGENTS_PATH)).toEqual([]);

    await click(buttonIn(topDialog(), en.common.create));
    await waitFor(() => server.writes(AGENTS_PATH).length === 1);
    expect(server.writes(AGENTS_PATH)[0]!.body).toMatchObject({ plugins: ["mail"] });
  });
});
