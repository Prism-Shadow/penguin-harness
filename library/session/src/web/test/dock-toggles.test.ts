// @vitest-environment jsdom
/**
 * The two switches over a conversation (chat/dock-toggles.tsx).
 *
 * - Given a subagent waits for the person, when the switch of the dock that has the Agents panel is
 *   pressed while that dock is closed, then the question opens; an open dock closes, as ever.
 * - Given a dock this conversation has open is put away for want of room, then its switch says so.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { click, mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { S } from "@prismshadow/penguin-web/internal";
import { DockToggles } from "../chat/dock-toggles";
import * as dock from "../dock/dock-state";

let seq = 0;
beforeEach(() => {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
  dock.setDockScope(`toggles-${seq++}`);
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const toggle = (position: string) =>
  document.querySelector<HTMLElement>(`[data-testid="dock-toggle-${position}"]`)!;

it("opens the question of a subagent that waits", async () => {
  const onShow = vi.fn();
  await run(() => dock.openPanel("agents", "bottom"));
  await run(() => dock.toggleDock("bottom"));
  await mount(h(DockToggles, { agents: { onShow } as never }));
  expect(toggle("bottom").ariaLabel).toContain(S.dock.launcherPending);
  expect(toggle("right").ariaLabel).toBe(S.dock.rightDock);
  await click(toggle("bottom"));
  expect(onShow).toHaveBeenCalledTimes(1);
  expect(dock.isDockVisible("bottom")).toBe(false);

  await run(() => dock.toggleDock("bottom"));
  await click(toggle("bottom"));
  expect(onShow).toHaveBeenCalledTimes(1);
  expect(dock.isDockVisible("bottom")).toBe(false);
});

it("says that the right dock waits for room", async () => {
  // A window with no room for the sidebar and the right dock side by side.
  const end = dock.keepDockBack(() => ({ folds: false, fits: false }));
  await run(() => dock.openPanel("agents", "right"));
  await mount(h(DockToggles, { agents: null }));
  await run(() => dock.giveSidebarRoom());
  expect(toggle("right").ariaLabel).toContain(S.dock.rightDockKept);
  await click(toggle("right"));
  expect(dock.isDockVisible("right")).toBe(true);
  expect(toggle("right").ariaLabel).toBe(S.dock.rightDock);
  end();
});
