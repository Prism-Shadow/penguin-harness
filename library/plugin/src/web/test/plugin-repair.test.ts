// @vitest-environment jsdom
/**
 * "Fix with AI" on a plugin the running build cannot fully run (library/plugin/src/web/plugin-repair.tsx).
 *
 * - The chat it opens is in the temporary Workspace, with the default Agent, and its text is
 *   the repair prompt: the plugin, what became of it, and the platform's reason verbatim.
 * - The draft the bridge writes from it is a composed one — in the composer, never sent.
 * - No Agent to hand it to means no chat.
 * - A machine's install is repaired on that machine, by one of its Agents.
 * - The row says "disabled on this build" with the reason; the detail offers the repair, only where
 *   the build cannot fully run the plugin and someone wired it.
 */
import { createElement } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import {
  aiChatRouteState,
  buildAiDraft,
} from "@prismshadow/penguin-library-agent/web/ai-create/ai-bridge";
import { repairChatRequest } from "@prismshadow/penguin-library-plugin/web/plugin-repair";
import {
  PluginCard,
  type PluginCardProps,
} from "@prismshadow/penguin-library-plugin/web/plugin-card";
import type { ModulePart } from "@prismshadow/penguin-library-plugin/web/plugin-groups";
import { moduleStatus } from "@prismshadow/penguin-library-plugin/web/plugin-status";
import { setActiveStrings, zh, en, LocaleProvider } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const agent = (agentId: string) => ({ agentId }) as AgentSummary;
const UNMET = {
  specifier: "@acme/unmet",
  disabled: true,
  reason: "/PlatformModule/Unmet: 'Thing' names interface '@acme/unmet#Nope'",
};

afterEach(() => setActiveStrings(zh));

describe("the chat a plugin repair opens", () => {
  it("is the default Agent's, in the temporary Workspace, with the repair prompt", () => {
    setActiveStrings(en);
    const request = repairChatRequest(UNMET, [agent("other"), agent("default_agent")]);
    expect(request).toMatchObject({ agentId: "default_agent", workspace: "" });
    expect(request!.text).toContain("`@acme/unmet`");
    expect(request!.text).toContain("it is disabled");
    expect(request!.text).toContain(UNMET.reason);
    expect(request!.text).toContain("before you change an installed plugin");
    // The Workspace is pinned on the route too, so a Project default does not override it.
    expect(aiChatRouteState(request!)).toEqual({ agentId: "default_agent", workspace: "" });
  });

  it("says a plugin that still runs is only missing part of itself", () => {
    setActiveStrings(en);
    const request = repairChatRequest({ ...UNMET, disabled: false }, [agent("a")]);
    expect(request!.text).toContain("part of what it contributes is not in use");
    expect(request!.text).not.toContain("it is disabled");
  });

  it("is written in the reader's language", () => {
    setActiveStrings(zh);
    const request = repairChatRequest(UNMET, [agent("a")]);
    expect(request!.text).toContain("它已被停用");
    expect(request!.text).toContain(UNMET.reason);
  });

  it("lands in the composer as a composed draft, not a sent message", () => {
    setActiveStrings(en);
    const request = repairChatRequest(UNMET, [agent("a")])!;
    const draft = buildAiDraft({ text: "typed earlier", workspace: "/srv/project" }, request);
    expect(draft).toMatchObject({
      agentId: "a",
      text: request.text,
      workspace: "",
      aiPrefill: true,
    });
  });

  it("is not opened when the Project has no Agent", () => {
    expect(repairChatRequest(UNMET, [])).toBeNull();
  });

  it("opens on the machine whose install it is, with that machine's Agent", () => {
    setActiveStrings(en);
    const request = repairChatRequest({ ...UNMET, machineId: "Gpu0000000000000" }, [
      agent("lf_lab"),
    ]);
    expect(request).toMatchObject({ agentId: "lf_lab", machineId: "Gpu0000000000000" });
    expect(repairChatRequest(UNMET, [agent("a")])).not.toHaveProperty("machineId");
  });
});

describe("the row of a plugin the build cannot fully run", () => {
  beforeEach(() => {
    localStorage.setItem("penguin.lang", "en");
    setActiveStrings(en);
  });
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  /** The row and its open detail, as their markup. */
  const row = async (over: Partial<ModulePart> & { onRepair?: (() => void) | null }) => {
    const { onRepair = () => undefined, ...part } = over;
    const module: ModulePart = {
      specifier: "@acme/unmet",
      entry: undefined,
      state: "disabled",
      unsatisfied: UNMET.reason,
      shipped: false,
      ...part,
    };
    const props: PluginCardProps = {
      detailOpen: true,
      row: { key: "module:@acme/unmet", name: "@acme/unmet", category: "other", module },
      status: moduleStatus(module.state),
      usage: null,
      categoryTitle: "Other",
      targets: [],
      installed: new Map(),
      canQuickStart: false,
      isAdmin: true,
      isOwner: false,
      projectId: null,
      busy: false,
      blocked: false,
      onQuickStart: () => undefined,
      onToggleInstall: async () => false,
      onUpdateOutdated: async () => undefined,
      onModuleApply: () => undefined,
      onMcpChanged: () => undefined,
      onRepair,
    };
    await unmountAll();
    await mount(
      createElement(
        LocaleProvider,
        null,
        createElement(MemoryRouter, null, createElement(PluginCard, props)),
      ),
    );
    const detail = document.querySelector('[role="dialog"]')!.outerHTML;
    return { detail, row: document.querySelector("[data-plugin]")!.outerHTML };
  };
  const repairButton = `aria-label="${en.plugins.repair} @acme/unmet"`;

  it("says it is disabled on this build and why, and its detail offers the repair", async () => {
    const shown = await row({});
    expect(shown.row).toContain(en.plugins.status.incompatible);
    // The reason in words; the loader's own text is the detail's disclosure.
    expect(shown.row).toContain("which this build does not have");
    expect(shown.detail).toContain("which this build does not have");
    expect(shown.detail).toContain(repairButton);
    // It is there, though it cannot run: nothing offers to install it again.
    expect(shown.detail).not.toContain(`aria-label="${en.skills.install} @acme/unmet"`);
  });

  it("a running row that lost a contribution says so and offers the same repair", async () => {
    const shown = await row({ state: "active", unsatisfied: "contributes to 'nowhere.slot'" });
    expect(shown.row).toContain(en.plugins.market.cannotRunHere);
    expect(shown.detail).toContain("Part of it is not in use on this build");
    expect(shown.detail).toContain(repairButton);
  });

  it("offers no repair to someone who may not change plugins, nor for one that runs whole", async () => {
    expect((await row({ onRepair: null })).detail).not.toContain(repairButton);
    const healthy = await row({ state: "active", unsatisfied: undefined });
    expect(healthy.detail).not.toContain(repairButton);
  });
});
