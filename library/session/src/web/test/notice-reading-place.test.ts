// @vitest-environment jsdom
/**
 * A notice above the conversation goes at once, as with reduced motion, and the reader has scrolled
 * up from the end by less than its height (`MessageStream` with `holdPlace`).
 *
 * - Given they scrolled since the page last changed its size, when the notice goes, the text stays
 *   where it is on the screen and the view does not follow, also when the browser reports first
 *   that it pulled the view to the nearer end.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { LocaleProvider, type ChatItem } from "@prismshadow/penguin-web/internal";
import {
  MessageStream,
  type StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { mount, unmountAll, type Mounted } from "@prismshadow/penguin-web/test-helpers/dom";

const ctx: StreamRenderContext = {
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning: false,
};
const ITEMS: ChatItem[] = [
  { kind: "user_text", id: 1, text: "A question" },
  { kind: "assistant_text", id: 2, text: "An answer", streaming: false },
];
/** The transcript's height, and the box it scrolls in, from under the notice to the composer. */
const HEIGHT = 5000;
let box = { top: 258, bottom: 700 };
let top = 0;

const scroller = { current: null as HTMLDivElement | null };
let observers: { hear: ResizeObserverCallback; els: Set<Element> }[];
let view: Mounted;

const stream = (version: number) =>
  h(
    LocaleProvider,
    null,
    h(
      MemoryRouter,
      null,
      h(MessageStream, { items: ITEMS, version, ctx, scrollElRef: scroller, onAddExcerpt() {} }),
    ),
  );
const end = () => HEIGHT - (box.bottom - box.top);
const line = () => box.top - top;
const scrolled = () => act(async () => void scroller.current!.dispatchEvent(new Event("scroll")));
/** The page hears that the box has another size. */
const resized = () =>
  act(async () => {
    const el = scroller.current!;
    const entry = { target: el, borderBoxSize: [{ blockSize: box.bottom - box.top }] };
    for (const { hear, els } of observers)
      if (els.has(el)) hear([entry] as never, {} as ResizeObserver);
  });

beforeEach(async () => {
  observers = [];
  box = { top: 258, bottom: 700 };
  top = 0;
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private els = new Set<Element>();
      constructor(hear: ResizeObserverCallback) {
        observers.push({ hear, els: this.els });
      }
      observe(el: Element) {
        this.els.add(el);
      }
      unobserve(el: Element) {
        this.els.delete(el);
      }
      disconnect() {
        this.els.clear();
      }
    },
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    // The scroller fills its frame, whose edges the stream reads.
    if (this === scroller.current || this === scroller.current?.parentElement)
      return { ...box, height: box.bottom - box.top, width: 390 } as DOMRect;
    return { top: line(), bottom: line() + HEIGHT, height: HEIGHT, width: 390 } as DOMRect;
  });
  view = await mount(stream(1));
  Object.defineProperties(scroller.current!, {
    scrollHeight: { configurable: true, get: () => HEIGHT },
    clientHeight: { configurable: true, get: () => box.bottom - box.top },
    scrollTop: {
      configurable: true,
      get: () => top,
      set: (to: number) => (top = Math.max(0, Math.min(to, end()))),
    },
  });
  await view.rerender(stream(2));
  await resized();
  await scrolled();
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([false, true])(
  "keeps the text in place; the browser's own scroll is reported first: %s",
  async (first) => {
    expect(top, "opened at the end").toBe(end());
    await act(async () => {
      scroller.current!.dispatchEvent(new WheelEvent("wheel", { deltaY: -30, bubbles: true }));
      top -= 30;
    });
    await scrolled();
    const stood = line();
    // The notice goes: the box is 204 px taller, and the browser pulls the view to its new end.
    box = { top: 54, bottom: 700 };
    top = Math.min(top, end());
    if (first) await scrolled();
    await resized();
    await scrolled();
    expect(line()).toBe(stood);
    // It does not follow: the next change of size leaves the text alone too.
    await resized();
    expect(line()).toBe(stood);
  },
);
