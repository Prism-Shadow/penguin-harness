// @vitest-environment jsdom
/**
 * What a market row says about a plugin that cannot run here. The row's title stretches over the
 * whole row, so a word with a note on hover has to stand with the actions, which lie over it:
 * under it the pointer never reaches the word and its note never shows.
 *
 * A plugin whose button takes an update is still opened from the row's menu.
 */
import { act, createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { PluginItem } from "@prismshadow/penguin-server/api";
import { LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { MarketPluginCard } from "../plugin-market-card";
import { PluginCard, type PluginCardProps } from "../plugin-card";
import { click, mount, settle, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(unmountAll);

it("keeps a word with a hover note beside the actions, over the title's area", async () => {
  const props = {
    layout: "row" as const,
    title: "Step Notes",
    description: "Keeps notes of a run's steps.",
    icon: null,
    onOpen: vi.fn(),
    action: { mark: "Installed" },
    meta: "[SSH: gpu]",
    state: { label: "Incompatible", tone: "warning" as const, hint: "Needs a newer version" },
  };
  await mount(createElement(MarketPluginCard, props));
  const badge = document.querySelector('[data-testid="plugin-state"]')!;
  expect(badge.textContent).toBe("Incompatible");
  expect(badge.closest('[data-slot="item-actions"]')).not.toBeNull();
  // The line under the description has no note: a press there is the title's.
  expect(document.querySelector("[data-store-meta]")!.textContent).toBe("[SSH: gpu]");
  await click(document.querySelector<HTMLElement>("[data-store-open]")!);
  expect(props.onOpen).toHaveBeenCalledTimes(1);
});

it("opens a plugin that waits for an update from the row's menu", async () => {
  const library: PluginItem = {
    name: "charts",
    description: "Draws charts.",
    version: "0.2.0",
    package: "@penguinharness/charts",
    source: "builtin",
    skills: [{ name: "charts", description: "", version: "2" }],
    hooks: [],
    mcpServers: [],
  };
  const alice = { key: "alice", agent: { agentId: "alice", name: "Alice" }, machine: null };
  const onOpenChat = vi.fn();
  const props = {
    row: { key: "library:charts", name: "charts", category: "charts", library },
    status: "available",
    usage: { usedBy: ["alice"], behind: ["alice"], lastSeen: [] },
    categoryTitle: "Charts",
    targets: [alice],
    installed: new Map([
      ["alice", { skills: new Map([["charts", "1"]]), hooks: new Map(), mcp: new Map() }],
    ]),
    isAdmin: false,
    busy: false,
    blocked: false,
    projectId: null,
    currentAgentId: "alice",
    onOpenChat,
  } as unknown as PluginCardProps;
  await mount(createElement(LocaleProvider, null, createElement(PluginCard, props)));
  const row = document.querySelector('[data-plugin="charts"]')!;
  expect(row.querySelector("[data-market-action]")!.textContent).toBe(S.skills.updateAction);
  await act(async () => {
    row.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }),
    );
  });
  await settle();
  const open = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent === S.plugins.openApp,
  );
  await click(open!);
  expect(onOpenChat).toHaveBeenCalledWith(library, alice);
});
