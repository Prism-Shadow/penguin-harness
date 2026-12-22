// @vitest-environment jsdom
/**
 * The docks of a conversation that is fading out (chat/session/main-chat-dock.tsx). The dock store
 * follows the route, so it is on a page without docks before the conversation has gone:
 * - Given it hosts an app (its slot keeps it in the workspace it was shown in), its docks stay as
 *   they were.
 * - Given it hosts none, or another conversation took over, its docks follow the store.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMainChatDock } from "../chat/session/main-chat-dock";
import { openPanel, setDockScope } from "../dock/dock-state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let docks: ReturnType<typeof useMainChatDock>;
function Chat({ hostsAppPanel }: { hostsAppPanel: boolean }) {
  docks = useMainChatDock({ hostsAppPanel, navigate() {} } as never);
  return null;
}
const render = (hostsAppPanel: boolean) =>
  act(() => root.render(h(MemoryRouter, null, h(Chat, { hostsAppPanel }))));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  root = createRoot(document.createElement("div"));
  setDockScope("s1");
  openPanel("workspace", "right");
});
afterEach(() => {
  act(() => root.unmount());
  setDockScope(null);
  vi.unstubAllGlobals();
});

it("keeps the docks of a conversation leaving with its app", () => {
  render(true);
  expect(docks.rightMount.open).toBe(true);
  setDockScope(null);
  render(true);
  expect(docks.rightMount.open).toBe(true);
  expect(docks.rightMount.view?.tabs).toHaveLength(1);
});

it("lets the docks go with no app beside the conversation", () => {
  render(false);
  expect(docks.rightMount.open).toBe(true);
  setDockScope(null);
  render(false);
  expect(docks.rightMount.open).toBe(false);
});

it("follows the store to another conversation", () => {
  render(true);
  setDockScope("s2");
  render(true);
  expect(docks.rightMount.open).toBe(false);
});
