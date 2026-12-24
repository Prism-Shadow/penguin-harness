// @vitest-environment jsdom
/**
 * The plugin market's tabs, its views and the detail's address
 * (library/plugin/src/web/plugins-page.tsx), on the real page over the fake server. The library
 * answers two categories here, so the tabs are All, Data and Workflow.
 *
 * - Given the market, its categories are tabs: All lists every plugin's row, and choosing Workflow
 *   lists only the hook plugin's and names the tab in the address.
 * - Given an address naming a tab and a plugin that tab hides, the plugin's detail is open over
 *   the market all the same.
 * - Given a row opened from the list, the address names its plugin; Back closes the detail and
 *   leaves the market where it was.
 * - Given a search that matches nothing in the tab on show but matches elsewhere, the empty line
 *   says how many match across every plugin, and "Show all results" lists them on All.
 * - Given a first visit, the market is a list; choosing the cards with the switch beside the
 *   search keeps the tab, each card carries the row's one action and opens the detail, a revisit
 *   opens on the cards, and choosing the list again is remembered too. No sort or grouping select
 *   is offered.
 * - Given a fresh account — nothing in this browser, nothing on the account — the market opens
 *   on the list, and stays on it once the account has answered.
 * - Given the cards chosen in one browser, the choice reaches the account, and another browser
 *   signed in to it opens the market on the cards.
 * - Given an admin, the header's More menu opens the plugin sources and the module requests, with
 *   how many wait, and switches batch download.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginItem, UiPrefs } from "@prismshadow/penguin-server/api";
import {
  PluginsHeaderActions,
  PluginsPage,
} from "@prismshadow/penguin-library-plugin/web/plugins-page";
import { setActiveStrings, en } from "@prismshadow/penguin-web/internal";
import {
  agentServer,
  mountAgentApp,
  whereIs,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  dialogs,
  field,
  mount,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const CHARTS = {
  name: "charts",
  description: "Draw charts",
  version: "1.0.0",
  package: "@penguinharness/charts",
  source: "builtin",
  title: "Charts",
  skills: [{ name: "chart", description: "Draw a chart", version: "2026.10.01.1" }],
  hooks: [],
  mcpServers: [],
} as unknown as PluginItem;

const TIDY = {
  name: "tidy",
  description: "Tidy the workspace when a run stops",
  version: "1.0.0",
  package: "@penguinharness/tidy",
  source: "builtin",
  title: "Tidy Up",
  skills: [],
  hooks: ["stop"],
  hookVersion: "2026.10.01.1",
  mcpServers: [],
} as unknown as PluginItem;

beforeEach(() => {
  localStorage.setItem("penguin.lang", "en");
  setActiveStrings(en);
});

/** The fake server, with the market's curation and the account's preferences when given. */
const serve = (market?: unknown, prefs?: UiPrefs) =>
  agentServer(undefined, {
    library: [CHARTS, TIDY],
    libraryGroups: [
      { id: "data", title: "Data", plugins: [CHARTS] },
      { id: "workflow", title: "Workflow", plugins: [TIDY] },
    ],
    ...(market !== undefined ? { market } : {}),
    ...(prefs !== undefined ? { prefs } : {}),
  });

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

const open = (at: string, market?: unknown) => {
  serve(market);
  return mountAgentApp(h(PluginsPage), { route: "/plugins", at });
};
/** The plugins the market shows, as rows or cards, in order. */
const cards = () =>
  [...document.querySelectorAll("[data-plugin]")]
    .filter((el) => el.matches('[data-slot="entity-card"], [data-slot="item"]'))
    .map((el) => el.getAttribute("data-plugin"));
/** The plugin's row or card opener: its name. */
const opener = (plugin: string) =>
  document.querySelector<HTMLElement>(
    `[data-plugin="${plugin}"] [data-store-open], [data-plugin="${plugin}"] .showcase-card-title button, [data-plugin="${plugin}"] button`,
  )!;
const tab = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (el) => el.textContent === label,
  )!;
/** The open detail layers, by the plugin each is named for. */
/** Each open dialog's name: its `aria-label`, else the text of what labels it. */
const details = () =>
  dialogs().map(
    (d) =>
      d.getAttribute("aria-label") ??
      document.getElementById(d.getAttribute("aria-labelledby") ?? "")?.textContent ??
      null,
  );

/** The header's list / cards switch (a Segmented): its option for a layout. */
const layoutButton = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(
    (el) => el.getAttribute("aria-label") === label,
  )!;

describe("the catalogue layout", () => {
  it("opens on the list, and the cards chosen beside the search keep the tab and detail and are remembered", async () => {
    const router = await open("/plugins?tab=data");
    await waitFor(() => cards().length === 1, 40);
    expect(document.querySelector('[role="list"] [data-plugin="charts"]')).not.toBeNull();
    expect(layoutButton(en.plugins.listLayout).getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector(`[aria-label="${en.plugins.sortLabel}"]`)).toBeNull();
    expect(document.querySelector(`[aria-label="${en.plugins.groupByLabel}"]`)).toBeNull();

    await click(layoutButton(en.plugins.cardsLayout));
    expect(layoutButton(en.plugins.cardsLayout).getAttribute("aria-checked")).toBe("true");
    expect(cards()).toEqual(["charts"]);
    const card = document.querySelector('[data-slot="entity-card"][data-plugin="charts"]')!;
    expect(card).not.toBeNull();
    // One action on the card, the same as the row's.
    expect(
      [...card.querySelectorAll("[data-market-action]")].map((b) => b.textContent?.trim()),
    ).toEqual([en.skills.install]);
    await click(opener("charts"));
    expect(details()).toEqual(["Charts"]);
    expect(whereIs(router)).toBe("/plugins?tab=data&plugin=charts");

    // A revisit opens on the cards, until the list is chosen again.
    await unmountAll();
    await open("/plugins");
    await waitFor(() => cards().length === 2, 40);
    expect(
      document.querySelector('[data-slot="entity-card"][data-plugin="charts"]'),
    ).not.toBeNull();
    await click(layoutButton(en.plugins.listLayout));
    await unmountAll();
    await open("/plugins");
    await waitFor(() => cards().length === 2, 40);
    expect(document.querySelector('[role="list"] [data-plugin="charts"]')).not.toBeNull();
  });

  it("opens a fresh account on the list: nothing in this browser, nothing on the account", async () => {
    // This browser holds only the language; the account holds nothing at all.
    expect(localStorage.getItem("penguin.pluginsLayout")).toBeNull();
    const server = serve(undefined, {});
    await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });
    await waitFor(() => cards().length === 2, 40);
    // The account has answered by now: its (absent) view left the list in place.
    await vi.waitFor(() => {
      expect(server.requests().some((r) => r.path === "/api/me/prefs")).toBe(true);
    });
    expect(layoutButton(en.plugins.listLayout).getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector('[role="list"] [data-plugin="charts"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="entity-card"][data-plugin]')).toBeNull();
  });

  it("follows the account: the cards chosen in one browser are the view another opens on", async () => {
    // The first browser, signed in to an account that holds no view yet: the list.
    const first = serve(undefined, { lang: "en" });
    await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });
    await waitFor(() => cards().length === 2, 40);
    expect(layoutButton(en.plugins.listLayout).getAttribute("aria-checked")).toBe("true");

    await click(layoutButton(en.plugins.cardsLayout));
    // The choice reaches the account after the sync's short debounce.
    await vi.waitFor(() => {
      expect(first.writes("/api/me/prefs").map((w) => (w.body as UiPrefs).pluginsLayout)).toContain(
        "cards",
      );
    });
    const account: UiPrefs = Object.assign(
      { lang: "en" },
      ...first.writes("/api/me/prefs").map((w) => w.body as UiPrefs),
    );

    // Another browser: nothing cached, the same account.
    await unmountAll();
    localStorage.clear();
    serve(undefined, account);
    await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });
    await waitFor(() => cards().length === 2, 40);
    expect(layoutButton(en.plugins.cardsLayout).getAttribute("aria-checked")).toBe("true");
    expect(
      document.querySelector('[data-slot="entity-card"][data-plugin="charts"]'),
    ).not.toBeNull();
  });
});

describe("the market's tabs", () => {
  it("list every card on All, and only the tab's on another, which the address names", async () => {
    const router = await open("/plugins");
    await waitFor(() => cards().length === 2, 40);
    expect(cards()).toEqual(["charts", "tidy"]);
    expect(tab(en.plugins.tabAll).getAttribute("aria-selected")).toBe("true");

    await click(tab("Workflow"));
    expect(cards()).toEqual(["tidy"]);
    expect(whereIs(router)).toBe("/plugins?tab=workflow");
  });

  it("open the detail an address names even when its tab hides the card", async () => {
    await open("/plugins?tab=workflow&plugin=charts");
    await waitFor(() => details().length === 1, 40);
    expect(cards()).toEqual(["tidy"]);
    expect(details()).toEqual(["Charts"]);
  });

  it("put a card's detail in the address, and Back closes it", async () => {
    const router = await open("/plugins?tab=data");
    await waitFor(() => cards().length === 1, 40);
    await click(opener("charts"));
    expect(details()).toEqual(["Charts"]);
    expect(whereIs(router)).toBe("/plugins?tab=data&plugin=charts");

    await run(() => router.navigate(-1));
    await waitFor(() => details().length === 0, 20);
    expect(whereIs(router)).toBe("/plugins?tab=data");
    expect(cards()).toEqual(["charts"]);
  });

  it("say a search's matches in other tabs, and show them all on request", async () => {
    const router = await open("/plugins?tab=workflow");
    await waitFor(() => cards().length === 1, 40);
    await type(field(en.plugins.searchPlaceholder), "draw");
    expect(cards()).toEqual([]);
    expect(document.body.textContent).toContain(en.plugins.noMatchHere(1));

    await click(button(en.plugins.showAllResults));
    expect(cards()).toEqual(["charts"]);
    expect(whereIs(router)).toBe("/plugins");
  });
});

describe("the header's More menu", () => {
  it("opens the plugin sources and the module requests, and switches batch download", async () => {
    const onOpenSources = vi.fn();
    const onOpenRequests = vi.fn();
    const onToggle = vi.fn();
    await mount(
      h(PluginsHeaderActions, {
        isAdmin: true,
        machinePicker: null,
        batch: { on: false, onToggle },
        waiting: 2,
        onOpenSources,
        onOpenRequests,
        onImport: () => undefined,
      }),
    );
    const item = (words: string) =>
      [...document.querySelectorAll<HTMLElement>(".pk-page-header-menu button")].find(
        (row) => row.textContent?.trim() === words,
      )!;
    await click(button("More actions"));
    await click(item(en.plugins.installModel.batch.selectMode));
    expect(onToggle).toHaveBeenCalledOnce();
    // The switch's effect is on the page under the menu: the menu gets out of its way.
    expect(button("More actions").getAttribute("aria-expanded")).toBe("false");
    await click(button("More actions"));
    await click(item(en.settings.pluginsTitle));
    expect(onOpenSources).toHaveBeenCalledOnce();
    await click(button("More actions"));
    // How many wait stands beside the name.
    await click(item(`${en.settings.moduleRequests.title}2`));
    expect(onOpenRequests).toHaveBeenCalledOnce();
  });
});
