// @vitest-environment jsdom
/**
 * A conversation's docks are its own (chat/session/main-chat-dock.tsx, dock/use-dock-mount.ts).
 * The dock store holds those of the conversation on screen, and every mounted conversation reads
 * it.
 * - Given a dock that is open, when its conversation comes on screen, then it is open, with no
 *   opening motion: the first time, and again after a dock was opened there by hand.
 * - Given another conversation has come on screen, the one before keeps the docks it had, open
 *   ones and none alike. So it does when a page without docks takes over.
 * - Given a conversation on screen, opening and closing a dock there plays the motion.
 * - Given a conversation kept hidden while a page without docks was there, when it is back, then
 *   its docks are its own again, and the first press on one plays the motion.
 */
import { Activity, act, createElement as h, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMainChatDock } from "../chat/session/main-chat-dock";
import { openPanel, setDockScope, toggleDock } from "../dock/dock-state";
import { useDockChanges } from "../dock/use-dock-mount";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const docks: Record<string, ReturnType<typeof useMainChatDock>["rightMount"]> = {};
function Chat({ id, shown, host }: { id: string; shown: boolean; host: boolean }) {
  docks[id] = useMainChatDock({
    routeSessionId: id,
    projectId: "p",
    paneFocused: shown,
    hostsAppPanel: host,
    navigate() {},
  } as never).rightMount;
  return null;
}
/**
 * Both conversations stay mounted; the route is on `id` (null: a page without docks), and the store
 * follows it. `host` has an app docked beside it, which it keeps while it leaves.
 */
const show = (id: string | null, host?: string) =>
  act(() => {
    setDockScope(id);
    root.render(
      h(
        MemoryRouter,
        null,
        ["files", "plain"].map((each) =>
          h(Chat, { key: each, id: each, shown: each === id, host: each === host }),
        ),
      ),
    );
  });

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  root = createRoot(document.createElement("div"));
  setDockScope("files");
  openPanel("workspace", "right");
  setDockScope("plain");
});
afterEach(() => {
  act(() => root.unmount());
  setDockScope(null);
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("brings an open dock on screen with its conversation, without a motion", () => {
  show("files");
  expect(docks.files).toMatchObject({ open: true, animateEntrance: false });
  expect(docks.files!.view?.tabs).toHaveLength(1);
});

it("leaves each conversation the docks it had when another comes on screen", () => {
  show("files");
  show("plain");
  expect(docks.files).toMatchObject({ open: true, animateEntrance: false });
  expect(docks.files!.view?.tabs).toHaveLength(1);
  expect(docks.plain).toMatchObject({ open: false, view: null });
  show("files");
  expect(docks.files).toMatchObject({ open: true, animateEntrance: false });
  expect(docks.plain).toMatchObject({ open: false, view: null });
});

it("leaves a conversation its docks when a page without any takes over, with an app beside it too", () => {
  for (const host of [undefined, "files"]) {
    show("files", host);
    show(null, host);
    expect(docks.files).toMatchObject({ open: true, animateEntrance: false });
    expect(docks.files!.view?.tabs).toHaveLength(1);
  }
});

it("plays the motion for a dock closed and opened there, once", () => {
  show("files");
  act(() => toggleDock("right"));
  show("files");
  expect(docks.files).toMatchObject({ open: false, animateEntrance: true });
  act(() => toggleDock("right"));
  show("files");
  expect(docks.files).toMatchObject({ open: true, animateEntrance: true });
  show("plain");
  show("files");
  expect(docks.files).toMatchObject({ open: true, animateEntrance: false });
});

it("knows its docks once it is back from being hidden, and plays the first motion there", () => {
  let dock!: ReturnType<typeof useMainChatDock>;
  const Page = ({ shown }: { shown: boolean }) => {
    useDockChanges();
    dock = useMainChatDock({
      routeSessionId: "files",
      projectId: "p",
      paneFocused: shown,
      navigate() {},
    } as never);
    return null;
  };
  /** As DockScope does: the store follows the route in a layout effect. */
  const Route = ({ id }: { id: string | null }) => {
    useLayoutEffect(() => setDockScope(id), [id]);
    return null;
  };
  const go = (shown: boolean) =>
    act(() =>
      root.render(
        h(
          MemoryRouter,
          null,
          h(Route, { id: shown ? "files" : null }),
          h(Activity, { mode: shown ? "visible" : "hidden", children: h(Page, { shown }) }),
        ),
      ),
    );
  go(true);
  go(false);
  go(true);
  expect(dock.dockOwner.live).toBe(true);
  expect(dock.rightMount).toMatchObject({ open: true, animateEntrance: false });
  act(() => toggleDock("right"));
  expect(dock.rightMount).toMatchObject({ open: false, animateEntrance: true });
});
