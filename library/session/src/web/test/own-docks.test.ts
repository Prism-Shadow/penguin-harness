// @vitest-environment jsdom
/**
 * Given another conversation has come on screen, the one before keeps the docks it had (dock/use-
 * dock-mount.ts): the store holds those of the one on screen alone.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMainChatDock } from "../chat/session/main-chat-dock";
import { openPanel, setDockScope } from "../dock/dock-state";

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
