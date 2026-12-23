// @vitest-environment jsdom
import { act, createElement as h, useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { PluginItem } from "@prismshadow/penguin-server/api";
import { TooltipProvider } from "@prismshadow/penguin-kit";
import {
  LocaleProvider,
  en,
  setActiveStrings,
  setNativeBrowserForTest,
} from "@prismshadow/penguin-web/internal";
import {
  PluginCard,
  type PluginCardProps,
} from "@prismshadow/penguin-library-plugin/web/plugin-card";
import type { PluginRow } from "@prismshadow/penguin-library-plugin/web/plugin-groups";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const LIBRARY: PluginItem = {
  name: "data-analysis",
  description: "Data analysis.",
  version: "0.2.13",
  package: "@penguinharness/data-analysis",
  source: "builtin",
  skills: [{ name: "data-analysis", description: "", version: "2026.10.04.1" }],
  hooks: [],
  mcpServers: [],
};

const ROW: PluginRow = {
  key: "library:data-analysis",
  name: "data-analysis",
  category: "office-productivity",
  library: LIBRARY,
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
  setNativeBrowserForTest(null);
  vi.useRealTimers();
  await unmountAll();
});

describe("PluginCard deferred detail close", () => {
  it("cancels a pending deferred close when the user reopens the detail within the same frame", async () => {
    setNativeBrowserForTest(true);
    // The close runs without a frame after 100 ms. The clock stands still, so a slow machine
    // cannot let that time pass between the two clicks.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const rafQueue: FrameRequestCallback[] = [];
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = vi.fn();

    const onDetailOpenChange = vi.fn();
    try {
      function Harness() {
        const [open, setOpen] = useState(true);
        const props: PluginCardProps = {
          row: ROW,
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
          detailOpen: open,
          onDetailOpenChange: (next) => {
            onDetailOpenChange(next);
            setOpen(next);
          },
        };
        return h(
          LocaleProvider,
          null,
          h(TooltipProvider, null, h(MemoryRouter, null, h(PluginCard, props))),
        );
      }

      await mount(h(Harness));
      // Detail sheet is initially open.
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();

      // Close via the sheet's close button -> schedules deferred onDetailOpenChange(false).
      const closeBtn = document.querySelector<HTMLButtonElement>('[data-slot="sheet-close"]');
      expect(closeBtn).not.toBeNull();
      await act(async () => {
        closeBtn!.click();
      });
      // Immediately reopen by clicking the card's title button BEFORE the scheduled frame fires.
      const cardTrigger = document.querySelector<HTMLButtonElement>(
        '[data-plugin="data-analysis"] button',
      );
      expect(cardTrigger).not.toBeNull();
      expect(cardTrigger!.textContent).toContain("data-analysis");
      await act(async () => {
        cardTrigger!.click();
      });

      // Now flush all queued rAF callbacks and let the time without a frame pass too: the
      // cancelled close MUST NOT fire!
      await act(async () => {
        for (const cb of rafQueue.splice(0)) cb(16);
        await vi.advanceTimersByTimeAsync(1000);
      });

      expect(onDetailOpenChange).not.toHaveBeenCalledWith(false);
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    }
  });
});
