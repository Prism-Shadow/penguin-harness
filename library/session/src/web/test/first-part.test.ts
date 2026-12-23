// @vitest-environment jsdom
/**
 * A conversation's first part (chat/first-part.tsx): where it is when it is first seen.
 *
 * - Given it fills the window, it shows in its first layout and what stood in for it goes.
 * - Given it is shorter and older messages are coming, it stays out of sight and what stands in for
 *   it stays, the same element, until the window is full or nothing more is coming.
 * - Given a second has passed since the page began to load, or the page never loaded (a return), it
 *   shows at the foot of the window, so that what joins above it does not move it.
 */
import { act, Activity, createElement as h, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createOpening, StandIn, useFirstPart } from "../chat/first-part";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let laidOut: () => void;
let opening: ReturnType<typeof createOpening>;

function Stream({ coming }: { coming: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  laidOut = useFirstPart(ref, opening, coming);
  return h(
    "div",
    { "data-part": "" },
    h("div", { ref }, h("div", null, h("div", { "data-history-line": "" }), h("p", null))),
  );
}
function Page({ read, coming }: { read: boolean; coming: boolean }) {
  return h(
    "div",
    null,
    h(StandIn, {
      opening,
      waiting: !read,
      filling: read && coming,
      children: h("p", { "data-lines": "" }),
    }),
    read && h(Stream, { coming }),
  );
}
/** `away`: another page is on screen, and this one is kept behind it. */
const show = (read: boolean, coming = false, away = false) =>
  act(() =>
    root.render(h(Activity, { mode: away ? "hidden" : "visible" }, h(Page, { read, coming }))),
  );
/** Lays the messages out that tall in a window of 500 px, 40 px of room above the first. */
function layOut(messages: number) {
  const view = part().firstElementChild!;
  Object.defineProperty(view, "clientHeight", { configurable: true, value: 500 });
  const rect = (top: number) => () => ({ top, bottom: 40 + messages }) as DOMRect;
  view.firstElementChild!.getBoundingClientRect = rect(0);
  view.querySelector("p")!.getBoundingClientRect = rect(40);
  act(() => laidOut());
}
const lines = () => host.querySelector("[data-lines]");
const part = () => host.querySelector<HTMLElement>("[data-part]")!;
const unseen = () => part().style.visibility === "hidden";
const atFoot = () => (part().firstElementChild as HTMLElement).style.alignContent === "safe end";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  opening = createOpening();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("the first part of a conversation", () => {
  it("shows in its first layout when it fills the window", () => {
    show(false);
    expect(lines()).not.toBeNull();
    show(true, true);
    layOut(900);
    expect(unseen()).toBe(false);
    expect(atFoot()).toBe(false);
    expect(lines()).toBeNull();
  });

  it("waits out of sight, the skeleton in place, until older messages fill the window", () => {
    show(false);
    const stoodIn = lines();
    show(true, true);
    layOut(480);
    expect(unseen()).toBe(true);
    expect(lines()).toBe(stoodIn);
    layOut(620);
    expect(unseen()).toBe(false);
    expect(lines()).toBeNull();
  });

  it("shows a short conversation at the top once all of it is there", () => {
    show(false);
    show(true, true);
    layOut(200);
    show(true, false);
    expect(unseen()).toBe(false);
    expect(atFoot()).toBe(false);
    expect(lines()).toBeNull();
  });

  it("shows at the foot of the window when older messages take longer than a second", () => {
    show(false);
    act(() => vi.advanceTimersByTime(400));
    show(true, true);
    layOut(200);
    act(() => vi.advanceTimersByTime(599));
    expect(unseen()).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(unseen()).toBe(false);
    expect(atFoot()).toBe(true);
    expect(lines()).toBeNull();
  });

  it("waits again when the page is left and opened again within the second", () => {
    show(false);
    show(true, true);
    act(() => root.unmount());
    root = createRoot(host);
    show(true, true);
    layOut(200);
    expect(unseen()).toBe(true);
    expect(lines()).not.toBeNull();
  });

  it("is there when the page was put away while it waited", () => {
    show(false);
    show(true, true);
    layOut(200);
    show(true, true, true);
    act(() => vi.advanceTimersByTime(5000));
    show(true, false, true);
    show(true, false);
    expect(unseen()).toBe(false);
    expect(lines()).toBeNull();
  });

  it("stands at the foot at once on a return, which has nothing standing in", () => {
    show(true, true);
    layOut(200);
    expect(unseen()).toBe(false);
    expect(atFoot()).toBe(true);
    expect(lines()).toBeNull();
  });
});
