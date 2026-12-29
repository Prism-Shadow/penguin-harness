// @vitest-environment jsdom
/**
 * A tab whose dock changes from the right to the bottom keeps its panel (dock/dock-panel-
 * bodies.tsx): mounted once, or unsaved text would go, and scrolled where it was.
 */
import { act, createElement as h, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  DockPanelArea,
  NativePanelSlot,
} from "@prismshadow/penguin-library-session/web/dock/dock-panel-bodies";
import type { DockView } from "@prismshadow/penguin-library-session/web/dock/dock-state";
import type { DockMount } from "@prismshadow/penguin-library-session/web/dock/use-dock-mount";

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
