// @vitest-environment jsdom
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  PluginCard,
  type PluginCardProps,
} from "@prismshadow/penguin-library-plugin/web/plugin-card";
import { LocaleProvider, setActiveStrings, en } from "@prismshadow/penguin-web/internal";
import { mount, click, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

beforeEach(() => {
  localStorage.setItem("penguin.lang", "en");
  setActiveStrings(en);
});
afterEach(unmountAll);
for (const shared of [true, false]) {
  it(`does not offer global Delete in an installed library/module detail (${shared ? "shared" : "own"})`, async () => {
    const props: PluginCardProps = {
      row: {
        key: "library:mixed",
        name: "mixed",
        category: "other",
        library: {
          name: "mixed",
          package: "@penguinharness/mixed",
          source: "installed",
          version: "1",
          description: "Mixed",
          skills: [],
          hooks: [],
          mcpServers: [],
        },
        module: {
          specifier: "@penguinharness/mixed",
          entry: undefined,
          state: "active",
          shipped: true,
          ...(shared ? { shared: true, removeBlocked: en.plugins.sharedHint } : {}),
        },
      },
      status: "installed",
      usage: { usedBy: [], behind: [] },
      categoryTitle: "Other",
      targets: [],
      installed: new Map(),
      canQuickStart: false,
      isAdmin: true,
      isOwner: true,
      projectId: "A",
      busy: false,
      blocked: false,
      onQuickStart: vi.fn(),
      onToggleInstall: vi.fn(),
      onUpdateOutdated: vi.fn(),
      onModuleApply: vi.fn(),
      onMcpChanged: vi.fn(),
    };
    await mount(h(LocaleProvider, null, h(PluginCard, props)));
    const detail = document.querySelector("button");
    expect(detail).not.toBeNull();
    await click(detail!);
    const words = (selector: string) =>
      [...document.querySelectorAll(selector)].map((el) => el.textContent ?? "");
    expect(words("button").some((text) => text.includes(en.plugins.deletePlugin))).toBe(false);
    const more = [
      ...document.querySelectorAll<HTMLElement>('[role="dialog"] button[aria-haspopup="menu"]'),
    ].at(-1);
    await click(more!);
    expect(words('[role="menuitem"]').some((text) => text.includes(en.plugins.deletePlugin))).toBe(
      false,
    );
    // Shipped with the build: its server module is removed from this Project, never uninstalled.
    const remove = [...document.querySelectorAll('[role="menuitem"]')].find((item) =>
      item.textContent?.includes(en.plugins.uninstallRun.fromProject),
    );
    expect(remove).toBeDefined();
    expect(remove!.getAttribute("aria-disabled") === "true").toBe(shared);
  });
}
