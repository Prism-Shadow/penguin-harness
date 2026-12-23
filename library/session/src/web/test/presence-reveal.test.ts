// @vitest-environment jsdom
/**
 * What stands on a page that comes back on screen stands there from its first frame.
 *
 * A page the reader left is kept alive off screen (`<Activity mode="hidden">`), and its layout
 * effects run again when it is shown.
 *
 * - Given a notice that was up, or one that came or went while the page was off screen, when the
 *   page is shown, then nothing animates and the notice is there, or gone, at once.
 * - Given a page on screen, when a notice comes, then it enters with motion, and opens to the height
 *   it has with what its contents add as they are laid out.
 */
import { Activity, createElement as h, useLayoutEffect, useRef, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Presence, useSwapFade } from "@prismshadow/penguin-library-session/web/chat/presence";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const animate = HTMLElement.prototype.animate;
const ran = vi.fn();

beforeEach(() => {
  ran.mockClear();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const root = document.documentElement.style;
  for (const spring of ["effects-fast", "effects-default", "spatial-fast", "spatial-default"]) {
    root.setProperty(`--duration-spring-${spring}`, "200ms");
  }
  HTMLElement.prototype.animate = function (frames: unknown) {
    ran(frames);
    return { finished: new Promise(() => {}), cancel() {}, addEventListener() {} };
  } as unknown as typeof animate;
});

afterEach(async () => {
  await unmountAll();
  HTMLElement.prototype.animate = animate;
  document.documentElement.removeAttribute("style");
  vi.unstubAllGlobals();
});

const page = (shown: boolean, notice: boolean) =>
  h(Activity, {
    mode: shown ? "visible" : "hidden",
    children: h(Presence, { show: notice, children: h("p", { id: "notice" }, "Notice") }),
  });
const notice = () => document.getElementById("notice");

it("shows a notice that was up without an entrance when its page comes back", async () => {
  const view = await mount(page(true, true));
  await view.rerender(page(false, true));
  await view.rerender(page(true, true));
  expect(notice()).not.toBeNull();
  expect(ran).not.toHaveBeenCalled();
});

it("shows what came or went off screen as it stands, without motion", async () => {
  const view = await mount(page(true, false));
  await view.rerender(page(false, false));
  await view.rerender(page(false, true));
  await view.rerender(page(true, true));
  expect(notice()).not.toBeNull();
  await view.rerender(page(false, true));
  await view.rerender(page(false, false));
  await view.rerender(page(true, false));
  expect(notice()).toBeNull();
  expect(ran).not.toHaveBeenCalled();
});

it("enters with motion on a page that is on screen", async () => {
  const view = await mount(page(true, false));
  await view.rerender(page(true, true));
  expect(ran).toHaveBeenCalled();
});

it("opens to the height its contents have once they are laid out", async () => {
  // A box that adds a line under itself after it has measured its text.
  const Measured = () => {
    const [foot, setFoot] = useState(false);
    useLayoutEffect(() => setFoot(true), []);
    return h("p", null, "Text", foot && h("i"));
  };
  const box = (show: boolean) => h(Presence, { show, children: h(Measured) });
  const tall = vi.spyOn(Element.prototype, "getBoundingClientRect");
  tall.mockImplementation(function (this: Element) {
    return new DOMRect(0, 0, 100, this.querySelector("i") ? 140 : 100);
  });
  const view = await mount(box(false));
  await view.rerender(box(true));
  tall.mockRestore();
  expect(ran).toHaveBeenCalledWith({ height: ["0px", "140px"] });
});

it("fades a swap on screen, and not one made off screen", async () => {
  const Label = ({ name }: { name: string }) => {
    const ref = useRef<HTMLSpanElement>(null);
    useSwapFade(ref, name);
    return h("span", { ref }, name);
  };
  const label = (shown: boolean, name: string) =>
    h(Activity, { mode: shown ? "visible" : "hidden", children: h(Label, { name }) });
  const view = await mount(label(true, "one"));
  await view.rerender(label(false, "one"));
  await view.rerender(label(false, "two"));
  await view.rerender(label(true, "two"));
  expect(ran).not.toHaveBeenCalled();
  await view.rerender(label(true, "three"));
  expect(ran).toHaveBeenCalledTimes(1);
});
