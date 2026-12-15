// @vitest-environment jsdom
/**
 * The plugin market's 「新建空白 Agent」 (library/plugin/src/web/blank-agent.tsx, in plugin-card.tsx's
 * manage-installs dialog): a new Agent made for one plugin through the Agents page's Create agent
 * dialog, opened over the list.
 *
 * - Given the manage-installs list of a library plugin, its first row opens Create agent over the
 *   list, named after the plugin's title; Create sends one request that creates the Agent with
 *   the plugin, and nothing else is installed on the side.
 * - Once created, the dialog closes, the list stays open — the page goes nowhere — and the new
 *   Agent is in it, already reading Installed when the list shows again.
 * - One Escape closes the untouched Create agent dialog without asking and leaves the list; the
 *   next closes the list.
 * - A plugin with a stdio MCP server asks before the Agent is created, naming the command it runs
 *   on this server; nothing is created until that is confirmed.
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
  fieldIn,
  mountAgentApp,
  topDialog,
  whereIs,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  dialogs,
  hasButton,
  pressEscape,
  run,
  type,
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

/**
 * The plugin market with `plugin`'s manage-installs list open, over the plugin's detail: the
 * market card itself carries no Install on Agent, its detail does.
 */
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
  const manage = `${en.plugins.installModel.installAgent} ${plugin.name}`;
  await waitFor(() => hasButton(manage));
  await click(button(manage));
  await waitFor(() => hasButton(en.plugins.installModel.addToAgent("Helper")));
  return { server, router };
}

/** The market's address with `plugin`'s detail open. */
const detailPath = (plugin: PluginItem) => `/plugins?plugin=${plugin.name}`;

/** The detail, then the list over it: the dialogs open before Create agent. */
/** An Escape press where focus is, bubbling to the document. */
async function pressEscapeOnFocus() {
  const at = document.activeElement ?? document.body;
  await run(() => at.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
}
const UNDER = 2;

/** One animation frame: a kit dialog moves focus into itself on the frame after it opens. */
const nextFrame = () =>
  run(() => new Promise((done) => requestAnimationFrame(() => done(undefined))));

/** Presses the list's first row: Create agent opens over it. */
async function openBlank() {
  // A press focuses the row's button first, as a browser's does: the dialog hands focus back there.
  const opener = buttonIn(topDialog(), en.plugins.blankAgentCreate);
  opener.focus();
  await click(opener);
  await waitFor(() => dialogs().length === UNDER + 1);
  // Create agent takes the focus, so the keys a reader presses next are its own.
  await nextFrame();
  expect(topDialog().contains(document.activeElement)).toBe(true);
}

const listTitle = (plugin: PluginItem) => en.plugins.installModel.flowTitle(plugin.title!);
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

  it("closes the dialog and keeps the list open, the new Agent in it reading Installed", async () => {
    const { router } = await openInstalls(CHARTS);
    await openBlank();
    await type(fieldIn(topDialog(), en.agent.id), "chart_maker");
    await click(create());
    await waitFor(() => dialogs().length === UNDER);
    expect(topDialog().getAttribute("aria-label")).toBe(listTitle(CHARTS));
    // Already Installed when the list shows again: the row never passes through Install.
    const target = topDialog().querySelector('[data-target="chart_maker"]')!;
    expect(target.textContent).toContain(en.plugins.installModel.addedToAgent);
    expect(hasButton(`${en.skills.uninstall} chart_maker`)).toBe(true);
    expect(hasButton(en.plugins.installModel.addToAgent("Charts"))).toBe(false);
    expect(whereIs(router)).toBe(detailPath(CHARTS));
  });

  it("closes the untouched dialog on one Escape without asking, and the list on the next", async () => {
    await openInstalls(CHARTS);
    await openBlank();
    // The create dialog is the kit's: it hears Escape where the focus is, as a keyboard sends it.
    await run(() => {
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(hasButton(en.common.discard)).toBe(false);
    expect(dialogs()).toHaveLength(UNDER);
    expect(topDialog().getAttribute("aria-label")).toBe(listTitle(CHARTS));
    // Focus is back on the row's button that opened the dialog.
    expect(document.activeElement?.textContent).toBe(en.plugins.blankAgentCreate);
    // The button's hint (what Create opens) is its tooltip, which the returning focus may open:
    // an Escape closes that first, as a tooltip's should, and leaves the list.
    if (document.querySelector('[data-slot="tooltip-content"]') !== null) {
      await pressEscapeOnFocus();
      expect(dialogs()).toHaveLength(UNDER);
    }
    // The list is the kit's Dialog, which hears Escape where focus is (the window's press is the
    // older dialogs' way).
    await pressEscapeOnFocus();
    // The list is closed; the detail it was opened from stays.
    expect(dialogs()).toHaveLength(UNDER - 1);
    expect(topDialog().getAttribute("aria-label")).not.toBe(listTitle(CHARTS));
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
