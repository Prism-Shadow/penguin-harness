/**
 * The dock's panel registry (features/dock/panel-registry.ts): every panel kind is a
 * definition registered under its id, and every surface that lists, names or renders panels
 * reads it — the seam a plugin's panel will plug into.
 *
 * - A definition registers under its id, a second one with the same id replaces it, and the
 *   returned function takes it back out.
 * - The list holds the offered definitions only, by `order` and then id.
 * - Subscribers hear about registrations and about a definition's `offered` changing.
 * - A tab whose id nothing has registered still gets a name and a mark: the id itself and the
 *   puzzle icon.
 * - A docked page's tab key is never shown, whether or not its page record is at hand: a Session
 *   tool's page reads as its tool, with its mark, and any other page as an app.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { FolderIcon, GlobeIcon, SquareTerminalIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import {
  dockPanelDefinition,
  dockPanels,
  dockPanelsVersion,
  panelIcon,
  panelLabel,
  registerDockPanel,
  subscribeDockPanels,
  type DockPanelDefinition,
} from "@prismshadow/penguin-library-session/web/dock/panel-registry";

/** The registry is module-level: each test takes back everything it registered. */
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function register(definition: DockPanelDefinition): () => void {
  const unregister = registerDockPanel(definition);
  cleanups.push(unregister);
  return unregister;
}

function panel(
  id: string,
  order: number,
  extra: Partial<DockPanelDefinition> = {},
): DockPanelDefinition {
  return {
    id,
    label: () => `Label of ${id}`,
    icon: FolderIcon,
    order,
    Body: () => null,
    ...extra,
  };
}

const listedIds = (): string[] => dockPanels().map((definition) => definition.id);

describe("the panel registry", () => {
  it("offers a member's local tool only in the bound Session", () => {
    const local = panel("test.local-browser", 10, {
      offered: () => true,
      availableFromAppCenter: ({ isAdmin }) => isAdmin,
    });
    register(local);
    expect(dockPanels({ isAdmin: false, localSession: true })).toContain(local);
    expect(dockPanels({ isAdmin: false })).not.toContain(local);
    expect(dockPanels({ isAdmin: false, localSession: false })).not.toContain(local);
    expect(dockPanels({ isAdmin: true })).toContain(local);
  });

  it("registers a panel, replaces it by id, and unregisters it", () => {
    const first = panel("acme.kanban", 10);
    register(first);
    expect(dockPanelDefinition("acme.kanban")).toBe(first);

    const second = panel("acme.kanban", 10, { label: () => "Board" });
    const unregister = register(second);
    expect(dockPanelDefinition("acme.kanban")).toBe(second);
    expect(listedIds()).toEqual(["acme.kanban"]);

    unregister();
    expect(dockPanelDefinition("acme.kanban")).toBeUndefined();
    expect(listedIds()).toEqual([]);
  });

  it("lists the offered panels by order, then id", () => {
    register(panel("test.gamma", 20));
    register(panel("test.beta", 10));
    register(panel("test.alpha", 20));
    register(panel("test.hidden", 5, { offered: () => false }));
    expect(listedIds()).toEqual(["test.beta", "test.alpha", "test.gamma"]);
  });

  it("notifies subscribers on a registration and on an offered change", () => {
    const offeredListeners = new Set<() => void>();
    let offered = true;
    register(
      panel("test.web", 10, {
        offered: () => offered,
        subscribeOffered: (listener) => {
          offeredListeners.add(listener);
          return () => offeredListeners.delete(listener);
        },
      }),
    );
    const listener = vi.fn();
    cleanups.push(subscribeDockPanels(listener));

    register(panel("test.other", 20));
    expect(listener).toHaveBeenCalled();

    listener.mockClear();
    const before = dockPanelsVersion();
    offered = false;
    for (const notifyOffered of [...offeredListeners]) notifyOffered();
    expect(listener).toHaveBeenCalled();
    expect(dockPanelsVersion()).not.toBe(before);
    expect(listedIds()).toEqual(["test.other"]);
  });

  it("names an unregistered id by the id itself, and gives it no glyph of its own", () => {
    register(panel("test.known", 10, { label: () => "Known", icon: GlobeIcon }));
    expect(panelLabel("test.known")).toBe("Known");
    expect(panelIcon("test.known")).toBe(GlobeIcon);
    expect(panelLabel("acme.kanban")).toBe("acme.kanban");
    // The tab draws it as an app: the running app's icon, else the default one (dock-tab-icon.tsx).
    expect(panelIcon("acme.kanban")).toBeUndefined();
  });

  it("names a docked page's tab after its tool, or as an app, and never by its key", () => {
    register(panel("terminal", 10, { label: () => "Terminal", icon: SquareTerminalIcon }));
    const tool = ":app:session-tool/terminal/default_project/QS7J4YVgSovi-Z2c/session-1";
    expect(panelLabel(tool)).toBe("Terminal");
    expect(panelIcon(tool)).toBe(SquareTerminalIcon);
    expect(panelLabel(":app:penguin-support")).toBe(S.dock.appTab);
    expect(panelIcon(":app:penguin-support")).toBeUndefined();
  });
});
