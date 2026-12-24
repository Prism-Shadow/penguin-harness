// @vitest-environment jsdom
/**
 * The system Agent in the Web App (lib/builtin-agents.ts): the Project's built-in owner of the
 * system apps, which holds no conversation, takes no plugin and keeps its identity.
 *
 * - Given the Project's system Agent, the Agents page shows its card under the dictionary's name
 *   (not its file's), tagged System, with Settings and the built-in Agents' disabled delete only:
 *   no New chat, no Usage, no Export, and no runtime statistics. Alongside Skills and Plugins it counts system apps the
 *   viewer sees, which opens its settings' list of them. Opening it keeps the Agent the user
 *   talks to current.
 * - Its card is pinned above the list whichever way the list is grouped, in no author group and
 *   in no group's count.
 * - Given an Agent of the user's that already holds the id `system_agent` (no system flag), the
 *   Project's owner is asked to move it to another id, and its card can be deleted as any other;
 *   a member is not asked.
 * - A connected machine's own system Agent is not listed beside this server's Agents.
 * - The system Agent's own page leads to its plugins and system apps only, and a link to any other
 *   part lands on it: it names the Agent from the dictionary and offers no edit, save or export,
 *   and the Plugins part lists the system apps the viewer sees, read-only, each with its own icon
 *   (one thing, one icon: owner 2026-12-24) and opening its page:
 *   Machines is available to administrators.
 * - The plugin market's install guide offers neither this server's system Agent nor a
 *   machine's.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import type { PluginItem } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { AgentsPage } from "@prismshadow/penguin-library-agent/web/agents/agents-page";
import { AGENTS_GROUP_BY_KEY } from "@prismshadow/penguin-library-agent/web/agents/agent-groups";
import { AgentSettingsPage } from "@prismshadow/penguin-library-agent/web/agents/agent-settings-page";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import {
  AGENT_ID,
  PROJECT_ID,
  agentConfig,
  agentServer,
  mountAgentApp,
  topDialog,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import type { FakeMachine } from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  hasButton,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  cardMenu,
  menuItemOff,
  openMenuItem,
  pressCardMenu,
} from "@prismshadow/penguin-web/test-helpers/agent-card";
import { SYSTEM_APP_PAGES } from "@prismshadow/penguin-web/test-helpers/system-app-pages";

/** This server's system Agent, its file naming it otherwise than the dictionary does. */
const SYSTEM = {
  agentId: "system_agent",
  name: "Platform owner",
  system: true as const,
  pluginCount: 0,
};

const GPU: FakeMachine = {
  machineId: "gpu1",
  alias: "gpu-box",
  agents: ["default_agent", "system_agent"],
};

/** The cards on the Agents page, top to bottom. */
const cards = () => [...document.querySelectorAll<HTMLElement>("[data-agent-card]")];

/** The card whose title line names `name`. */
function cardNamed(name: string): HTMLElement {
  const card = cards().find((c) =>
    [...c.querySelectorAll("a, span")].some((e) => e.textContent === name),
  );
  if (card === undefined) throw new Error(`no card named ${name}`);
  return card;
}

/** Whether `card` holds a button named `label`, by its text or its accessible name. */
const cardHas = (card: HTMLElement, label: string) =>
  [...card.querySelectorAll("button")].some(
    (b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label,
  );

describe("the system Agent on the Agents page", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  it("is a card of its own words with only its settings and a delete it cannot use", async () => {
    agentServer(undefined, { moreAgents: [SYSTEM] });
    await mountAgentApp(h(AgentsPage), { route: "/list", at: "/list" });
    await waitFor(() => cards().length === 2);
    const card = cardNamed(en.agent.systemName);
    expect(card.textContent).not.toContain(SYSTEM.name);
    expect(card.textContent).toContain(en.agent.systemTag);
    expect(card.textContent).toContain(en.agent.systemDescription);
    expect(cardHas(card, en.chat.newSessionMenu)).toBe(false);
    const items = await cardMenu(card);
    expect(items[0]).toBe(en.common.settings);
    for (const gone of [en.nav.usage, en.agent.exportAgent]) {
      expect(items.some((item) => item.startsWith(gone))).toBe(false);
    }
    // Delete is there, off, saying why.
    expect(menuItemOff(en.agent.deleteAgent)).toBe(true);
    expect(openMenuItem(en.agent.deleteAgent)!.textContent).toContain(en.agent.builtinUndeletable);
    // What it holds, in the menu, the settings tabs' order: plugins before Skills.
    const plugins = items.findIndex((item) => item === en.plugins.pluginCount(0));
    const skills = items.findIndex((item) => item === en.skills.skillCount(0));
    expect(plugins).toBeGreaterThan(0);
    expect(skills).toBeGreaterThan(plugins);
    expect(card.textContent).not.toContain(en.agent.sessionCount(0));
  });

  it("counts the system apps the viewer sees, and the count opens their list", async () => {
    agentServer(undefined, { moreAgents: [SYSTEM], admin: false });
    const router = await mountAgentApp(h(AgentsPage), {
      route: "/list",
      at: "/list",
      pages: SYSTEM_APP_PAGES,
    });
    await waitFor(() => cards().length === 2);
    await pressCardMenu(cardNamed(en.agent.systemName), en.agent.systemAppCount(3));
    expect(router.state.location.pathname).toBe("/agents/system_agent");
    expect(router.state.location.search).toBe("?tab=workbenches");
  });

  it("is pinned above the author groups, in none of them and in no count", async () => {
    agentServer(undefined, { moreAgents: [SYSTEM] });
    await mountAgentApp(h(AgentsPage), { route: "/list", at: "/list" });
    await waitFor(() => cards().length === 2);
    expect(cards()[0]).toBe(cardNamed(en.agent.systemName));
    const people = [...document.querySelectorAll("button[aria-expanded]")].find((b) =>
      b.textContent?.includes(en.agent.authorGroups.user),
    )!;
    expect(people.textContent).toContain(en.agent.agentCount(1));
    const body = document.getElementById(people.getAttribute("aria-controls")!)!;
    expect(body.contains(cardNamed(en.agent.systemName))).toBe(false);
    expect(body.contains(cardNamed("Helper"))).toBe(true);
  });

  it("is pinned above the list when it is not grouped", async () => {
    localStorage.setItem(AGENTS_GROUP_BY_KEY, "none");
    agentServer(undefined, { moreAgents: [SYSTEM] });
    await mountAgentApp(h(AgentsPage), { route: "/list", at: "/list" });
    await waitFor(() => cards().length === 2);
    expect(cards().map((c) => c === cardNamed(en.agent.systemName))).toEqual([true, false]);
  });

  it("keeps the current Agent when its card is opened", async () => {
    localStorage.setItem(`penguin.lastAgentId.${PROJECT_ID}`, AGENT_ID);
    agentServer(undefined, { moreAgents: [SYSTEM] });
    await mountAgentApp(h(AgentsPage), { route: "/list", at: "/list" });
    await waitFor(() => cards().length === 2);
    await click(cardNamed(en.agent.systemName).querySelector("a")!);
    expect(localStorage.getItem(`penguin.lastAgentId.${PROJECT_ID}`)).toBe(AGENT_ID);
  });

  it("asks the owner to move an Agent of theirs that holds its id, which deletes as any other", async () => {
    agentServer(undefined, { moreAgents: [{ agentId: "system_agent", name: "Old helper" }] });
    await mountAgentApp(h(AgentsPage), { route: "/list", at: "/list" });
    await waitFor(() => cards().length === 2);
    expect(document.body.textContent).toContain(en.agent.systemIdHeld("Old helper"));
    await cardMenu(cardNamed("Old helper"));
    expect(menuItemOff(en.agent.deleteAgent)).toBe(false);
  });

  it("asks a member nothing about it", async () => {
    agentServer(undefined, {
      role: "member",
      moreAgents: [{ agentId: "system_agent", name: "Old helper" }],
    });
    await mountAgentApp(h(AgentsPage), { route: "/list", at: "/list" });
    await waitFor(() => cards().length === 2);
    expect(document.body.textContent).not.toContain(en.agent.systemIdHeld("Old helper"));
  });

  it("does not list a machine's own system Agent", async () => {
    agentServer(undefined, { machines: [GPU] });
    await mountAgentApp(h(AgentsPage), { route: "/list", at: "/list" });
    await waitFor(() =>
      cards().some((c) => c.querySelector('[data-agent-machine="gpu-box"]') !== null),
    );
    expect(cards()).toHaveLength(2);
    expect(document.body.textContent).not.toContain("system_agent");
  });
});

describe("the system Agent's settings page", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  /** The page of an Agent the server reports as the system Agent, opened at `tab`. */
  async function openSystemPage(tab?: string, { serverAdmin = true } = {}) {
    const config = agentConfig();
    config.config.system = true;
    agentServer(config, { admin: serverAdmin });
    const at = `/agents/${AGENT_ID}${tab === undefined ? "" : `?tab=${tab}`}`;
    const router = await mountAgentApp(h(AgentSettingsPage), {
      at,
      pages: SYSTEM_APP_PAGES,
      extra: [{ path: "/models", element: h("p", null, "Models page") }],
    });
    await waitFor(
      () => document.querySelector('main a[href="/agents"], a[href="/agents"]') !== null,
    );
    await waitFor(() => document.querySelector('[data-slot="settings-hero"]') !== null);
    return router;
  }

  /** The system apps' rows on the Plugins tab, by the name each shows. */
  const appRows = () =>
    [
      ...document.querySelectorAll<HTMLElement>(
        `[role="list"][aria-label="${en.agentPlugins.subPages.workbenches}"] [role="listitem"]`,
      ),
    ].map((row) => row.textContent!.replace(/Open$/, ""));

  it("leads to its plugins and system apps only, and a link to another part lands on its own page", async () => {
    await openSystemPage("tools");
    const parts = [...document.querySelectorAll<HTMLAnchorElement>('a[href*="tab="]')].map((a) =>
      new URL(a.href).searchParams.get("tab"),
    );
    expect(parts).toEqual(["plugins", "workbenches"]);
    expect(document.body.textContent).toContain(en.agent.systemDescription);
  });

  it("names it from the dictionary on a read-only overview", async () => {
    await openSystemPage();
    expect(document.body.textContent).toContain(en.agent.systemName);
    expect(document.body.textContent).not.toContain("Helps");
    expect(document.querySelector("input, textarea, select")).toBeNull();
    for (const gone of [
      en.common.save,
      en.agent.exportOpen,
      en.agent.home.edit,
      en.agent.home.resetAction,
    ]) {
      expect(hasButton(gone)).toBe(false);
    }
  });

  it("lists its system apps on the Plugins tab, read-only, and Open goes to the page", async () => {
    const router = await openSystemPage("workbenches");
    await waitFor(() => appRows().length > 0);
    expect(appRows()).toEqual(["Models", "Plugins", "Machines", "Cost Center"]);
    expect(hasButton(en.workbenches.importTitle)).toBe(false);
    expect(document.querySelector('[role="switch"], input[type="checkbox"]')).toBeNull();
    await click(button(`${en.appCenter.menu.open} Models`));
    expect(router.state.location.pathname).toBe("/models");
  });

  it("draws each with the icon it has everywhere else", async () => {
    await openSystemPage("workbenches");
    await waitFor(() => appRows().length > 0);
    const drawn = [...document.querySelectorAll('[data-slot="item"] img')].map(
      (image) => /([\w-]+)\.svg/.exec(image.getAttribute("src")!)?.[1],
    );
    expect(drawn).toEqual(["models", "plugins", "machines", "usage"]);
  });

  it("lists a member the system apps they can open, without Machines", async () => {
    await openSystemPage("workbenches", { serverAdmin: false });
    await waitFor(() => appRows().length > 0);
    expect(appRows()).toEqual(["Models", "Plugins", "Cost Center"]);
  });
});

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

describe("the plugin market's install guide", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  it("offers neither this server's system Agent nor a machine's", async () => {
    // jsdom has no ResizeObserver, which the card grid's container queries do not need here.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    agentServer(undefined, {
      library: [CHARTS],
      moreAgents: [SYSTEM],
      machines: [{ ...GPU, library: [CHARTS] }],
    });
    await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins?plugin=charts" });
    await waitFor(() => hasButton(`${en.skills.install} charts`));
    await click(button(`${en.skills.install} charts`));
    // The install guide's location lists the Agents it can go to (then a new one).
    await click(topDialog().querySelector<HTMLElement>("[data-guide-change]")!);
    const rows = () =>
      // A native radio or the kit's (a role="radio" beside a nameless hidden input).
      [...topDialog().querySelectorAll<HTMLElement>('input[type="radio"], [role="radio"]')]
        .map((input) => input.getAttribute("aria-label") ?? "")
        .filter((name) => name !== "" && name !== en.plugins.blankAgent);
    const onMachine = (name: string) => name.endsWith(en.chat.machineTag("gpu-box"));
    await waitFor(() => rows().some(onMachine));
    expect(rows()).toHaveLength(2);
    expect(rows().filter(onMachine)).toHaveLength(1);
    expect(rows().some((name) => name.includes(SYSTEM.name))).toBe(false);
  });
});
