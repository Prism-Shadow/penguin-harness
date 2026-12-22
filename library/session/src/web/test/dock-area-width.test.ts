// @vitest-environment jsdom
/**
 * The dock area measures itself and hands its width down outside React's state
 * (dock/dock-panel-bodies.tsx): the width changes on every move of a drag, and what it holds is the
 * whole conversation.
 *
 * - A component that asks for a right dock's width renders again when that width changes (the area
 *   became too narrow for it), and not for each px the area itself gains or loses.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  DockPanelArea,
  rightDockWidth,
  useDockAreaWidth,
} from "@prismshadow/penguin-library-session/web/dock/dock-panel-bodies";
import { setPanelWidth } from "@prismshadow/penguin-library-session/web/dock/use-panel-width";

const observed: (() => void)[] = [];
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1600 });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        observed.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => act(() => root.unmount()));

it("renders what it holds for a changed dock width, not for a changed area", () => {
  setPanelWidth(500);
  const seen: number[] = [];
  function Side() {
    seen.push(useDockAreaWidth(rightDockWidth(500)));
    return null;
  }
  const container = document.createElement("div");
  root = createRoot(container);
  act(() =>
    root.render(
      h(DockPanelArea, {
        mounts: null,
        sessionId: null,
        Body: () => null,
        toolbar: null,
        right: h(Side),
        children: null,
      }),
    ),
  );
  const area = container.querySelector<HTMLElement>("[data-dock-area]")!;
  const resize = (width: number) => {
    Object.defineProperty(area, "clientWidth", { configurable: true, value: width });
    act(() => observed.forEach((measure) => measure()));
  };
  resize(1300);
  const settled = seen.length;
  for (const width of [1290, 1200, 1100]) resize(width);
  expect(seen).toHaveLength(settled);
  expect(area.dataset.rightDockWidth).toBe("500");
  resize(900);
  expect(seen.at(-1)).toBe(900 - 480 - 6);
  expect(area.dataset.rightDockWidth).toBe(String(900 - 480 - 6));
});
