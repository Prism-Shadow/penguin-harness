// @vitest-environment jsdom
/**
 * Removing a bundled service only changes the Project's module list.
 * A shared module blocks even that change.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  PluginCard,
  type PluginCardProps,
} from "@prismshadow/penguin-library-plugin/web/plugin-card";
import { ICONS } from "@prismshadow/penguin-ui";
import { LocaleProvider, setActiveStrings, en } from "@prismshadow/penguin-web/internal";
import { mount, click, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

beforeEach(() => {
  localStorage.setItem("penguin.lang", "en");
  setActiveStrings(en);
});
afterEach(unmountAll);
for (const shared of [true, false]) {
  it(`limits project removal to the bundled module in a mixed plugin (${shared ? "shared" : "own"})`, async () => {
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
      showCategory: true,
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
      onServerUninstall: vi.fn(),
      onMcpChanged: vi.fn(),
    };
    await mount(h(LocaleProvider, null, h(PluginCard, props)));
    const detail = document.querySelector("button");
    expect(detail).not.toBeNull();
    await click(detail!);
    const buttons = [...document.querySelectorAll("button")];
    expect(buttons.some((b) => b.textContent?.includes(en.plugins.deletePlugin))).toBe(false);
    const removes = buttons.filter(
      (b) => b.getAttribute("aria-label") === `${en.plugins.uninstallRun.fromProject} · mixed`,
    );
    expect(removes).toHaveLength(1);
    const remove = removes[0]!;
    expect(remove.textContent?.trim()).toBe(en.plugins.uninstallRun.fromProject);
    expect(remove.querySelector(`svg path[d="${ICONS.minus}"]`)).not.toBeNull();
    expect(remove.disabled).toBe(shared);
    await click(remove);
    if (shared) expect(props.onModuleApply).not.toHaveBeenCalled();
    else expect(props.onModuleApply).toHaveBeenCalledExactlyOnceWith(false);
    expect(props.onServerUninstall).not.toHaveBeenCalled();
    expect(props.onToggleInstall).not.toHaveBeenCalled();
  });
}
