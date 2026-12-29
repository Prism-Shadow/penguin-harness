// @vitest-environment jsdom
/**
 * The button above the market's updates (library/plugin/src/web/plugins-page.tsx) does what it says.
 *
 * - Given updates that are all copies on this server's Agents, it reads Update all and its
 *   confirmation names each of them.
 * - Given a newer server package among them, which has a confirmation of its own, it reads how many
 *   it takes, and its confirmation names those alone.
 * - Given one of three updated by its own row, which stays where it stood, it still reads Update all
 *   and takes the other two.
 * - Given a search, it takes what the search shows.
 * - Given the reader dismisses the updates, the count goes from the navigation, and the group keeps
 *   its button.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Fragment, createElement as h } from "react";
import type { AgentSummary, PluginIndexEntry, PluginItem } from "@prismshadow/penguin-server/api";
import * as api from "../src/api/endpoints";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { useUpdateBadges } from "../src/lib/use-update-badges";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import { AGENT_ID, PROJECT_ID, agentServer, mountAgentApp } from "./helpers/agent-app";
import { button, click, hasButton, type, unmountAll, waitFor } from "./helpers/dom";

const titleOf = (name: string) => `The ${name}`;
const plugin = (name: string) =>
  ({
    name,
    description: `The ${name} plugin`,
    version: "1.0.0",
    package: `@example/${name}`,
    // Not the package's name, so that a list of names shows.
    title: titleOf(name),
    category: "office-productivity",
    skills: [{ name: `${name}-skill`, description: "", version: "2026.10.01.1" }],
    hooks: [],
    mcpServers: [],
  }) as unknown as PluginItem;

/** A newer release of the package than the server has. */
const newer = (name: string) =>
  ({
    name: `@example/${name}`,
    version: "2.0.0",
    description: `The ${name} plugin`,
    authors: [],
    license: "MIT",
    localInstall: { version: "1.0.0", updateAvailable: true, libraryOnly: true },
  }) as unknown as PluginIndexEntry;

/** The shell's one owner of the update trails, whose reads the page's own instance shares. */
function Trails() {
  useUpdateBadges(true);
  return null;
}

/** The names the market lists under Updates. */
const updates = () =>
  [...document.querySelectorAll('[data-market-group="updates"] [data-plugin]')].map((row) =>
    row.getAttribute("data-plugin"),
  );

/** What the server lists the Agent's copies as behind on, read at every answer. */
let behindNow: string[] = [];

/** The Agent has every plugin; its list says which of its copies are behind. */
async function open(names: string[], behind: string[], registry: PluginIndexEntry[]) {
  behindNow = behind;
  agentServer(undefined, {
    library: names.map(plugin),
    registry,
    // The dismissed trails are read from the account.
    prefs: {},
    moreAgents: [
      {
        agentId: AGENT_ID,
        get pluginUpdates() {
          return behindNow.map((name) => ({ name, version: "1.0.0" }));
        },
      } as AgentSummary,
    ],
  });
  await api.installAgentPlugins(PROJECT_ID, AGENT_ID, names, null);
  await mountAgentApp(h(Fragment, null, h(Trails), h(PluginsPage)), {
    route: "/plugins",
    at: "/plugins",
  });
}

const named = () =>
  [...document.querySelectorAll('[role="alertdialog"] [role="listitem"]')].map((row) =>
    row.textContent?.trim(),
  );

describe("the updates group's button", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  it("takes all where all are Agents' copies", async () => {
    await open(["charts", "maps"], ["charts", "maps"], []);
    await waitFor(() => hasButton(en.plugins.market.updateAll), 60);
    expect(updates()).toEqual(["charts", "maps"]);
    await click(button(en.plugins.market.updateAll));
    expect(named()).toEqual(["charts", "maps"].map(titleOf));
  });

  it("stays once the updates are dismissed", async () => {
    await open(["charts", "maps"], ["charts", "maps"], []);
    await waitFor(() => hasButton(en.todo.dismiss), 60);
    await click(button(en.todo.dismiss));
    await waitFor(() => !hasButton(en.todo.dismiss), 60);
    expect(updates()).toEqual(["charts", "maps"]);
    expect(hasButton(en.plugins.market.updateAll)).toBe(true);
  });

  it("says how many it takes beside a newer server package", async () => {
    await open(["charts", "maps", "notes"], ["charts", "maps"], [newer("notes")]);
    await waitFor(() => hasButton(en.plugins.market.updateAgents(2)), 60);
    expect(updates()).toEqual(["charts", "maps", "notes"]);
    expect(hasButton(en.plugins.market.updateAll)).toBe(false);
    await click(button(en.plugins.market.updateAgents(2)));
    expect(named()).toEqual(["charts", "maps"].map(titleOf));
  });

  it("still reads Update all once a row was updated by itself, and takes the others", async () => {
    await open(["charts", "maps", "notes"], ["charts", "maps", "notes"], []);
    await waitFor(() => hasButton(en.plugins.market.updateAll), 60);
    await click(
      document.querySelector('[data-plugin="charts"] [data-market-action="update"]') as Element,
    );
    // The server lists it as behind no more.
    behindNow = ["maps", "notes"];
    await click(document.querySelector('[data-slot="alert-dialog-action"]') as Element);
    await waitFor(
      () => document.querySelector('[data-plugin="charts"] [data-market-action="open"]') !== null,
      60,
    );
    expect(updates()).toEqual(["charts", "maps", "notes"]);
    await click(button(en.plugins.market.updateAll));
    expect(named()).toEqual(["maps", "notes"].map(titleOf));
  });

  it("takes what the search shows, and leaves one to its own row", async () => {
    await open(["chart-bar", "chart-pie", "maps"], ["chart-bar", "chart-pie", "maps"], []);
    await waitFor(() => hasButton(en.plugins.market.updateAll), 60);
    const search = document.querySelector<HTMLInputElement>(
      `input[aria-label="${en.plugins.searchPlaceholder}"]`,
    )!;
    await type(search, "chart");
    await waitFor(() => updates().length === 2, 40);
    await click(button(en.plugins.market.updateAll));
    expect(named()).toEqual(["chart-bar", "chart-pie"].map(titleOf));
  });
});
