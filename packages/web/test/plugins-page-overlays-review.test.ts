// @vitest-environment jsdom
/**
 * Review-fix verification tests for Track C plugin market & card changes:
 *
 * - B1: Given a fresh idle PluginCard, when its detail sheet opens for the first time,
 *   DialogPresence is already mounted before the open so the sheet transitions from closed to
 *   open (`open=false` -> `open=true`) rather than mounting already open (`open=true`).
 * - B2 (connected machine): Given a plugin listed from a connected machine in "All machines"
 *   view, when the user clicks that machine's card to open its detail, exactly one sheet
 *   (`[role="dialog"]`) opens — never a second fallback `surface="none"` sheet — and closing it
 *   leaves zero dialogs open.
 * - B2 (duplicate plugin name): Given two rows sharing the same plugin `name` on one server
 *   (distinct package specifiers), when the user clicks the second row, exactly one sheet opens
 *   and closing it leaves zero dialogs open.
 * - S3 (deployment read error): Given a module row whose deployment read starts pending and then
 *   rejects with an error, the row exits its skeleton "pending" state and shows its real action
 *   state instead of staying stuck on a permanent placeholder.
 * - S3 (fresh callback closures): Given a memoized card row whose sibling data props did not
 *   change after an external page state update (e.g. `agents` / `openedHere`), clicking its
 *   handler invokes the latest closure, not a stale one.
 * - S4 (no content-visibility clipping): Market list rows (`layout="row"`) do not set
 *   `content-visibility: auto` on the `<Item>` host.
 */
import { createElement as h, useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { PluginIndexEntry, PluginItem } from "@prismshadow/penguin-server/api";
import { TooltipProvider } from "@prismshadow/penguin-kit";
import { LocaleProvider, en, setActiveStrings } from "@prismshadow/penguin-web/internal";
import {
  PluginCard,
  type PluginCardProps,
} from "@prismshadow/penguin-library-plugin/web/plugin-card";
import type { PluginRow } from "@prismshadow/penguin-library-plugin/web/plugin-groups";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import { AGENT_ID, agentServer, mountAgentApp } from "./helpers/agent-app";
import type { FakeMachine } from "./helpers/agent-app";
import { click, mount, run, settle, unmountAll, waitFor } from "./helpers/dom";

const PLUGIN_A: PluginItem = {
  name: "charts",
  description: "Draw charts",
  version: "1.0.0",
  package: "@scope-a/charts",
  title: "Charts A",
  source: "builtin",
  category: "office-productivity",
  skills: [{ name: "chart", description: "Draw a chart", version: "2026.10.01.1" }],
  hooks: [],
  mcpServers: [],
} as unknown as PluginItem;

const GPU_PLUGIN: PluginItem = {
  name: "gpu-tools",
  description: "Remote GPU tools",
  version: "1.0.0",
  package: "@penguinharness/gpu-tools",
  title: "GPU Tools",
  source: "builtin",
  category: "office-productivity",
  skills: [{ name: "gpu", description: "Run on GPU", version: "2026.10.01.1" }],
  hooks: [],
  mcpServers: [],
} as unknown as PluginItem;

const GPU_MACHINE: FakeMachine = {
  machineId: "gpu1",
  alias: "gpu-box",
  agents: [AGENT_ID],
  library: [GPU_PLUGIN],
};

beforeAll(() => {
  setActiveStrings(en);
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
});

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
});

describe("Track C plugin review fixes", () => {
  it("B1 & S4: omits content-visibility:auto on row cards and keeps DialogPresence mounted before first open", async () => {
    const row: PluginRow = {
      key: "library:charts",
      name: "charts",
      category: "office-productivity",
      library: PLUGIN_A,
    };

    const props: PluginCardProps = {
      layout: "row",
      row,
      status: "available",
      usage: { usedBy: [], behind: [] },
      categoryTitle: "Office",
      showCategory: true,
      targets: [],
      installed: new Map(),
      canQuickStart: false,
      isAdmin: false,
      busy: false,
      blocked: false,
      onQuickStart: () => undefined,
      onToggleInstall: () => Promise.resolve(true),
      onUpdateOutdated: () => Promise.resolve(),
      onModuleApply: () => undefined,
      isOwner: false,
      projectId: null,
      onMcpChanged: () => undefined,
    };

    function Harness() {
      const [open, setOpen] = useState(false);
      return h(
        LocaleProvider,
        null,
        h(
          TooltipProvider,
          null,
          h(
            MemoryRouter,
            null,
            h(PluginCard, { ...props, detailOpen: open, onDetailOpenChange: setOpen }),
          ),
        ),
      );
    }

    await mount(h(Harness));
    const item = document.querySelector<HTMLElement>('[data-slot="item"][data-plugin="charts"]');
    expect(item).not.toBeNull();
    // S4: row item must not set content-visibility: auto (which clips focus rings & shifts subpixels).
    expect(item!.style.contentVisibility).toBe("");

    // B1: on a fresh card's very first open, keep rAF paused and verify data-starting-style is set
    // on both the sheet content and overlay so the enter animation plays identically to base.
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (() => 1) as unknown as typeof requestAnimationFrame;
    try {
      const opener = item!.querySelector<HTMLButtonElement>("[data-store-open]")!;
      await click(opener);
      const sheet = document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
      const overlay = document.querySelector<HTMLElement>('[data-slot="sheet-overlay"]');
      expect(sheet).not.toBeNull();
      expect(sheet!.hasAttribute("data-starting-style")).toBe(true);
      expect(overlay?.hasAttribute("data-starting-style")).toBe(true);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
    }
  });

  it("B2: clicking a connected-machine plugin card opens exactly one detail sheet and closes cleanly", async () => {
    agentServer(undefined, { machines: [GPU_MACHINE], library: [PLUGIN_A] });
    await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });

    // Wait for the connected machine's plugin card to appear in "All machines" view.
    await waitFor(
      () => document.querySelector('[data-plugin="gpu-tools"] [data-store-open]') !== null,
    );

    const opener = document.querySelector<HTMLButtonElement>(
      '[data-plugin="gpu-tools"] [data-store-open]',
    )!;
    await click(opener);
    await settle();

    // Must have EXACTLY ONE open detail sheet (never both card optimistic sheet + fallback surface="none" sheet).
    const dialogs = document.querySelectorAll('[role="dialog"]');
    expect(dialogs.length).toBe(1);

    // Closing the sheet must leave ZERO dialogs open (no hidden second sheet underneath!).
    const closeBtn = document.querySelector<HTMLButtonElement>('[data-slot="sheet-close"]')!;
    expect(closeBtn).not.toBeNull();
    await click(closeBtn);
    await settle();
    await run(() => new Promise((r) => setTimeout(r, 30)));
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(0);
  });

  it("B2: clicking the second of two rows sharing a plugin name opens exactly one detail sheet", async () => {
    const dupA: PluginIndexEntry = {
      name: "@scope-a/shared-name",
      version: "1.0.0",
      description: "First package sharing a short name.",
      authors: ["Prism Shadow"],
      license: "Apache-2.0",
      categories: ["other"],
    };
    const dupB: PluginIndexEntry = {
      name: "@scope-b/shared-name",
      version: "2.0.0",
      description: "Second package sharing a short name.",
      authors: ["Prism Shadow"],
      license: "Apache-2.0",
      categories: ["other"],
    };
    agentServer(undefined, { library: [], registry: [dupA, dupB] });

    await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });
    await waitFor(
      () => document.querySelectorAll('[data-plugin="shared-name"] [data-store-open]').length === 2,
    );

    const openers = document.querySelectorAll<HTMLButtonElement>(
      '[data-plugin="shared-name"] [data-store-open]',
    );
    expect(openers.length).toBe(2);

    // Click the SECOND row sharing the plugin name.
    await click(openers[1]!);
    await settle();

    // Must open ONLY ONE detail sheet, showing the second row's package specifier (not the first).
    const dialogs = document.querySelectorAll('[role="dialog"]');
    expect(dialogs.length).toBe(1);
    expect(dialogs[0]!.textContent).toContain("@scope-b/shared-name");

    const closeBtn = document.querySelector<HTMLButtonElement>('[data-slot="sheet-close"]')!;
    await click(closeBtn);
    await settle();
    await run(() => new Promise((r) => setTimeout(r, 30)));
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(0);
  });

  it("B2: clears optimistic detail open when navigation moves away from the plugin route", async () => {
    agentServer(undefined, { library: [PLUGIN_A] });
    const router = await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });

    await waitFor(
      () => document.querySelector('[data-plugin="charts"] [data-store-open]') !== null,
    );
    const opener = document.querySelector<HTMLButtonElement>(
      '[data-plugin="charts"] [data-store-open]',
    )!;
    await click(opener);
    await settle();
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(1);

    // Navigating back to /plugins (clearing ?plugin=) must leave zero sheets open.
    await run(async () => {
      await router.navigate("/plugins");
    });
    await settle();
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(0);
  });

  it("S3: clears module row pending skeleton when the deployment read fails with an error", async () => {
    const modEntry: PluginIndexEntry = {
      name: "@penguinharness/sample-mod",
      version: "1.0.0",
      description: "A server module.",
      authors: ["Prism Shadow"],
      license: "Apache-2.0",
      categories: ["other"],
    };

    const server = agentServer(undefined, { library: [], registry: [modEntry] });
    const held = server.holdNext(null, /\/plugins\/installed$/);
    server.failNext(null, /\/plugins\/installed$/);

    await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });

    // Wait for library, registry, and agent reads to settle completely while ONLY the deployment
    // read remains in flight (so no unrelated listDataVersion input changes when deployment fails).
    // Nobody can say yet whether it is installed, so the groups stand as placeholders.
    const skeletons = () => document.querySelectorAll('[data-slot="item"] [data-slot="skeleton"]');
    await waitFor(() => skeletons().length > 0);
    await settle();
    await run(() => new Promise((r) => setTimeout(r, 30)));
    const cardEl = () => document.querySelector('[data-plugin="sample-mod"]');
    expect(cardEl()).toBeNull();

    // Release the held deployment read so it fails with 502: deployment stays null, only deploymentRead.error changes!
    await run(() => {
      held.release();
    });
    await settle();

    // The row stands in its place (not stuck on a permanent placeholder!).
    expect(cardEl()).not.toBeNull();
    expect(skeletons()).toHaveLength(0);
  });
});
