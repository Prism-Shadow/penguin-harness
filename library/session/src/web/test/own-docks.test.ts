// @vitest-environment jsdom
/**
 * A conversation's docks are its own (chat/session/main-chat-dock.tsx, dock/use-dock-mount.ts).
 * The dock store holds those of the conversation on screen, and every mounted conversation reads
 * it.
 * - Given a dock that is open, when its conversation comes on screen, then it is open, with no
 *   opening motion: the first time, and again after a dock was opened there by hand.
 * - Given another conversation has come on screen, the one before keeps the docks it had, open
 *   ones and none alike.
 * - Given a conversation on screen, opening and closing a dock there plays the motion.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMainChatDock } from "../chat/session/main-chat-dock";
import { openPanel, setDockScope, toggleDock } from "../dock/dock-state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const docks: Record<string, ReturnType<typeof useMainChatDock>["rightMount"]> = {};
function Chat({ id, shown }: { id: string; shown: boolean }) {
  docks[id] = useMainChatDock({
    routeSessionId: id,
    projectId: "p",
    paneFocused: shown,
    hostsAppPanel: false,
    navigate() {},
  } as never).rightMount;
  return null;
}
/** Both conversations stay mounted; the route is on `id`, and the store follows it. */
const show = (id: string) =>
  act(() => {
    setDockScope(id);
    root.render(
      h(
        MemoryRouter,
        null,
        ["files", "plain"].map((each) => h(Chat, { key: each, id: each, shown: each === id })),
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
