// @vitest-environment jsdom
/**
 * The plugin market's sub-pages (market-view.tsx) and a plugin's own options, on the real page over
 * the fake server.
 *
 * - Given an administrator, `?view=sources` is the plugin sources and `?view=requests` the module
 *   requests, each named by its title, with the market out of the page; a member at either address
 *   gets the market.
 * - Given a search in the market, opening the sources from the header's menu and going back leaves
 *   the search as it was; the focus is on the way back, then on the menu again. Opened by an address, the way back leads to the market too.
 * - Given requests that wait, the market says how many, and its action opens them.
 * - Given a plugin with settings of its own, its card has a menu whose Options open its page in
 *   Settings, and so does its detail; a plugin without any has no such entry.
 * - Given a plugin just installed that brings settings, its card has the menu without the market
 *   being left.
 */
import { createElement as h } from "react";
import { useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  PluginConfigEntry,
  PluginIndexEntry,
  PluginItem,
  PluginModuleRequest,
} from "@prismshadow/penguin-library-plugin/types";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import { en, setActiveStrings } from "@prismshadow/penguin-web/internal";
import {
  agentServer,
  buttonIn,
  mountAgentApp,
  topDialog,
  whereIs,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  field,
  pressEscape,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const plugin = (name: string, title: string) =>
  ({
    name,
    title,
    description: `${title} description`,
    version: "1.0.0",
    package: `@penguinharness/${name}`,
    source: "builtin",
    skills: [{ name, description: title, version: "2026.10.01.1" }],
    hooks: [],
    mcpServers: [],
  }) as unknown as PluginItem;

const SOURCES: PluginConfigEntry = {
  name: "plugin-sources",
  configuration: {
    title: "Plugin sources",
    properties: { mirror: { type: "string", title: "Mirror address" } },
  },
  values: { mirror: "" },
};
const CHART_SETTINGS = {
  name: "charts",
  plugin: "@penguinharness/charts",
  configuration: { title: "Charts", properties: { grid: { type: "boolean", title: "Grid" } } },
  values: { grid: true },
} as unknown as PluginConfigEntry;
const WAITING: PluginModuleRequest = {
  package: "@penguinharness/tidy",
  plugin: "tidy",
  projectId: "p",
  projectName: "Harbour",
  agentId: null,
  requestedBy: "mia",
  requestedByName: "Mia",
  requestedAt: "2026-12-20T08:00:00.000Z",
  decision: null,
  decidedBy: null,
  decidedAt: null,
  via: null,
  builtin: false,
  state: "off",
  onServer: false,
};

/** Where a plugin's options lead. */
function SettingsAt() {
  const { pathname } = useLocation();
  return h("output", null, pathname);
}

const open = (at: string, admin = true) => {
  agentServer(undefined, {
    admin,
    library: [plugin("charts", "Charts"), plugin("tidy", "Tidy Up")],
    pluginSettings: [SOURCES, CHART_SETTINGS],
    moduleRequests: [WAITING],
  });
  return mountAgentApp(h(PluginsPage), {
    route: "/plugins",
    at,
    extra: [{ path: "/settings/*", element: h(SettingsAt) }],
  });
};
const title = () =>
  document.querySelector('[data-market-view] [data-slot="page-header-title"]')?.textContent;
const row = (name: string) =>
  document.querySelector<HTMLElement>(`[data-slot="item"][data-plugin="${name}"]`);
const marketShown = () =>
  row("charts") !== null && row("charts")!.closest('[style*="none"]') === null;
/** The market's own header, which stands in the window's top bar. */
const marketHeader = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="page-header"]')].find(
    (el) => el.closest("[data-market-view]") === null,
  );
/** Opens the menu of a plugin's row, which its right-click holds. */
const openMenu = (name: string) =>
  run(() => {
    row(name)!.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 }),
    );
  });
const entry = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) =>
    el.textContent?.startsWith(label),
  );

beforeEach(() => {
  localStorage.setItem("penguin.lang", "en");
  setActiveStrings(en);
});
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

describe("the market's sub-pages", () => {
  it("opens the sources and the requests by their address, for an administrator", async () => {
    await open("/plugins?view=sources");
    await waitFor(() => document.body.textContent!.includes("Mirror address"), 40);
    expect(title()).toBe(en.settings.pluginsTitle);
    expect(marketShown()).toBe(false);
    await unmountAll();

    // One option named by the address has the focus.
    await open("/plugins?view=sources#field:plugin-sources.mirror");
    await waitFor(() => document.activeElement?.tagName === "INPUT", 40);
    await unmountAll();

    const router = await open("/plugins?view=requests");
    await waitFor(() => document.body.textContent!.includes("Mia"), 40);
    expect(title()).toBe(en.settings.moduleRequests.title);
    await click(button(en.plugins.backToMarket));
    expect(whereIs(router)).toBe("/plugins");
    await waitFor(marketShown, 40);
  });

  it("gives a member the market at either address", async () => {
    for (const view of ["sources", "requests"]) {
      const router = await open(`/plugins?view=${view}`, false);
      await waitFor(marketShown, 40);
      expect(whereIs(router)).toBe("/plugins");
      expect(title()).toBeUndefined();
      await unmountAll();
    }
  });

  it("keeps the market as it was while a sub-page is open", async () => {
    const router = await open("/plugins");
    await waitFor(marketShown, 40);
    await type(field(en.plugins.searchPlaceholder), "char");
    await waitFor(() => row("tidy") === null, 40);
    await click(button("More actions"));
    await click(
      [...document.querySelectorAll<HTMLElement>(".pk-page-header-menu button")].find(
        (el) => el.textContent === en.settings.pluginsTitle,
      )!,
    );
    expect(whereIs(router)).toBe("/plugins?view=sources");
    expect(marketShown()).toBe(false);
    expect(marketHeader()?.hidden ?? true).toBe(true);
    expect(document.activeElement).toBe(button(en.plugins.backToMarket));
    await waitFor(() => document.querySelector(".pk-page-header-menu") === null, 40);
    await click(button(en.plugins.backToMarket));
    await waitFor(marketShown, 40);
    expect(marketHeader()!.hidden).toBe(false);
    const menu = marketHeader()!.querySelector(
      '[data-slot="page-header-actions"] [aria-haspopup="dialog"]',
    );
    expect(menu).not.toBeNull();
    await waitFor(() => document.activeElement === menu, 40);
    expect(whereIs(router)).toBe("/plugins");
    expect((field(en.plugins.searchPlaceholder) as HTMLInputElement).value).toBe("char");
    expect(row("tidy")).toBeNull();
  });

  it("says how many requests wait and opens them", async () => {
    const router = await open("/plugins");
    await waitFor(
      () => document.body.textContent!.includes(en.plugins.moduleRequestsNotice(1)),
      40,
    );
    await click(button(en.plugins.moduleRequestsView));
    expect(whereIs(router)).toBe("/plugins?view=requests");
  });
});

describe("a plugin's own options", () => {
  it("open from its row's menu and from its detail's; a plugin without any has no entry", async () => {
    const router = await open("/plugins");
    await waitFor(() => row("charts") !== null, 40);
    await openMenu("tidy");
    await waitFor(() => entry(en.plugins.details) !== undefined, 40);
    expect(entry(en.plugins.options)).toBeUndefined();
    await pressEscape();
    await waitFor(() => entry(en.plugins.details) === undefined, 40);
    await openMenu("charts");
    await waitFor(() => entry(en.plugins.options) !== undefined, 40);
    await click(entry(en.plugins.options)!);
    expect(router.state.location.pathname).toBe("/settings/plugins/@penguinharness/charts");
    await unmountAll();

    const again = await open("/plugins?plugin=charts");
    const more = en.plugins.moreFor("Charts");
    await waitFor(() => document.querySelector(`[aria-label="${more}"]`) !== null, 40);
    await click(button(more));
    await waitFor(() => entry(en.plugins.options) !== undefined, 40);
    await click(entry(en.plugins.options)!);
    expect(again.state.location.pathname).toBe("/settings/plugins/@penguinharness/charts");
  });
});

it("has the options of a plugin as soon as it is installed", async () => {
  const entry: PluginIndexEntry = {
    name: "@acme/maps",
    version: "1.0.0",
    title: "Maps",
    description: "Maps",
    authors: ["Acme"],
    license: "MIT",
    categories: ["office-productivity"],
  };
  const pluginSettings: PluginConfigEntry[] = [];
  agentServer(undefined, {
    admin: true,
    registry: [entry],
    serverInstalls: { "@acme/maps": { ...plugin("maps", "Maps"), package: "@acme/maps" } },
    pluginSettings,
  });
  await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });
  const action = () =>
    document.querySelector<HTMLButtonElement>('[data-plugin="maps"] [data-market-action]');
  await waitFor(() => action()?.dataset.marketAction === "install" && !action()!.disabled, 60);
  await click(action()!);
  pluginSettings.push({ ...CHART_SETTINGS, name: "maps", plugin: "@acme/maps" });
  const install = () => topDialog().querySelector<HTMLButtonElement>("[data-guide-install]")!;
  await waitFor(() => !install().disabled, 60);
  await click(install());
  const done = () => {
    const steps = [...topDialog().querySelectorAll<HTMLElement>("li[data-step]")];
    return steps.length > 0 && steps.every((step) => step.dataset.state === "done");
  };
  await waitFor(done, 60);
  await click(buttonIn(topDialog(), en.plugins.installModel.finish)!);
  await waitFor(() => row("maps")!.querySelector('[data-market-action="open"]') !== null, 60);
  await openMenu("maps");
  await waitFor(() => entry(en.plugins.options) !== undefined, 60);
});
