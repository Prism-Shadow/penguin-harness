// @vitest-environment jsdom
/**
 * The dock area measures itself and hands its width down outside React's state
 * (dock/dock-panel-bodies.tsx): the width changes on every move of a drag, and what it holds is the
 * whole conversation.
 *
 * - A component that asks for a right dock's width renders again when that width changes (the area
 *   became too narrow for it), and not for each px the area itself gains or loses.
 * - Given a tab whose dock changes from the right to the bottom, while the right one still closes,
 *   its panel is the same one there: mounted once, told of its new dock, scrolled where it was.
 */
import { act, createElement as h, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  DockPanelArea,
  NativePanelSlot,
  rightDockWidth,
  useDockAreaWidth,
} from "@prismshadow/penguin-library-session/web/dock/dock-panel-bodies";
import type { DockView } from "@prismshadow/penguin-library-session/web/dock/dock-state";
import type { DockMount } from "@prismshadow/penguin-library-session/web/dock/use-dock-mount";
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

it("moves a tab's panel to the other dock as it is", () => {
  const mounted = vi.fn();
  function Body({ id, position, active }: { id: string; position: string; active: boolean }) {
    useEffect(() => mounted(id), [id]);
    return h("div", { "data-panel": `${id} ${position} ${active}` });
  }
  const tabs: DockView["tabs"] = [{ kind: "panel", panel: "workspace" }];
  const view = (position: DockView["position"], open: boolean): DockMount => ({
    view: { position, merged: false, tabs, activeKey: "workspace" },
    open,
    animateEntrance: false,
  });
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  const draw = (right: boolean, bottom: boolean) =>
    act(() =>
      root.render(
        h(DockPanelArea, {
          mounts: [
            right || bottom
              ? view("right", right)
              : { view: null, open: false, animateEntrance: false },
            bottom ? view("bottom", true) : { view: null, open: false, animateEntrance: false },
          ],
          sessionId: null,
          Body,
          toolbar: null,
          right: h("div", { id: "right" }, h(NativePanelSlot, { id: "workspace" })),
          children: bottom && h("div", { id: "bottom" }, h(NativePanelSlot, { id: "workspace" })),
        }),
      ),
    );
  draw(true, false);
  const panel = container.querySelector<HTMLElement>("#right [data-panel]")!;
  expect(panel.dataset.panel).toBe("workspace right true");
  panel.scrollTop = 120;
  act(() => void panel.dispatchEvent(new Event("scroll")));
  // What a browser does to a box that is moved.
  panel.scrollTop = 0;
  draw(false, true);
  expect(container.querySelector("#bottom [data-panel]")).toBe(panel);
  expect(container.querySelector("#right [data-panel]")).toBeNull();
  expect(panel.dataset.panel).toBe("workspace bottom true");
  expect(panel.scrollTop).toBe(120);
  expect(mounted).toHaveBeenCalledTimes(1);
  container.remove();
});
