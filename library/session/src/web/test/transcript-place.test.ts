/** @vitest-environment jsdom */
/**
 * Where a conversation opens that was visited before.
 *
 * - Left further up, its text is where it was, to the fraction of a pixel, also when something above
 *   has got another height since. Left at its end, it opens at its end.
 * - The message it was left at is waited for, for as long as no message is there. When it is not among
 *   those that come, it opens at the latest one.
 * - A reader who scrolls before that has the view.
 */
import { createElement as h, act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { LocaleProvider, S, type ChatItem } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { MessageStream } from "../chat/message-stream";
import {
  SessionUiStateProvider,
  ensureSessionUiSnapshot,
  readSessionUiSnapshot,
  resetAllSessionUiSnapshots,
} from "../chat/session-ui-state";

const ITEMS = [1, 3, 5].flatMap((id): ChatItem[] => [
  { kind: "user_text", id, text: `Prompt ${id}` },
  { kind: "assistant_text", id: id + 1, text: `Answer ${id}`, streaming: false },
]);
const ctx = {
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning: false,
};
const SCREEN = 400;
/** Each row's height. */
let heights: Record<string, number>;
let observers: ResizeObserverCallback[];

const scroller = () => document.querySelector<HTMLElement>("[data-find-region]")!;
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-stream-block]")];
const heightOf = (row: HTMLElement) => heights[row.dataset.streamBlock!]!;
const sum = (list: HTMLElement[]) => list.reduce((all, row) => all + heightOf(row), 0);

beforeEach(() => {
  heights = {
    "anchor-1": 100,
    "turn-2": 300.4,
    "anchor-3": 100,
    "turn-4": 400,
    "anchor-5": 100,
    "turn-6": 400,
  };
  observers = [];
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"],
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(hear: ResizeObserverCallback) {
        observers.push(hear);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(() => sum(rows()));
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(SCREEN);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const list = rows();
    const at = list.indexOf(this as HTMLElement);
    const top = at < 0 ? 0 : sum(list.slice(0, at)) - scroller().scrollTop;
    const height = at < 0 ? SCREEN : heightOf(list[at]!);
    return new DOMRect(0, top, 800, height);
  });
});
afterEach(async () => {
  await unmountAll();
  resetAllSessionUiSnapshots();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const page = (items: ChatItem[]) =>
  h(
    MemoryRouter,
    null,
    h(
      LocaleProvider,
      null,
      h(
        SessionUiStateProvider,
        { scopeKey: "here", sessionId: "s" },
        h(MessageStream, { items, version: items.length, ctx }),
      ),
    ),
  );
/** Laid out: the page hears of its rows' heights. */
const laidOut = () => act(async () => observers.forEach((hear) => hear([], {} as ResizeObserver)));
const scrollTo = (top: number) =>
  act(async () => {
    scroller().scrollTop = top;
    scroller().dispatchEvent(new Event("scroll"));
  });
const toLatest = () => document.querySelector(`button[aria-label="${S.chat.jumpToLatest}"]`);
const leftAt = (anchorBlockKey: string, anchorOffsetPx: number) => {
  ensureSessionUiSnapshot("here", "s")!.scroll = {
    following: false,
    anchorBlockKey,
    anchorOffsetPx,
  };
};

it("opens where it was left, to the fraction, though something above has grown", async () => {
  const visit = await mount(page(ITEMS));
  await laidOut();
  await act(async () => {
    scroller().dispatchEvent(new WheelEvent("wheel", { deltaY: -60, bubbles: true }));
  });
  await scrollTo(540);
  await visit.unmount();

  heights["turn-2"]! += 250;
  await mount(page(ITEMS));
  await laidOut();
  expect(scroller().scrollTop).toBeCloseTo(790);
  expect(toLatest()).not.toBeNull();
});

it("opens at its end when it was left there", async () => {
  const visit = await mount(page(ITEMS));
  await laidOut();
  await visit.unmount();
  heights["turn-6"] = 900;
  await mount(page(ITEMS));
  await laidOut();
  expect(scroller().scrollTop).toBe(scroller().scrollHeight);
  expect(toLatest()).toBeNull();
});

it("opens at its end when the message it was left at is not there", async () => {
  leftAt("anchor--5", 0);
  const visit = await mount(page(ITEMS));
  await laidOut();
  expect(scroller().scrollTop).toBe(scroller().scrollHeight);
  expect(toLatest()).toBeNull();
  await visit.unmount();
  expect(readSessionUiSnapshot("here", "s")!.scroll!.following).toBe(true);
});

it("waits for the first messages however long they take", async () => {
  leftAt("turn-4", -19.6);
  const visit = await mount(page([]));
  await act(async () => vi.advanceTimersByTime(5000));
  await visit.rerender(page(ITEMS));
  await laidOut();
  expect(scroller().scrollTop).toBeCloseTo(520);
});

it("leaves the view to a reader who scrolls first", async () => {
  leftAt("turn-4", -40);
  await mount(page(ITEMS));
  await scrollTo(120);
  await laidOut();
  expect(scroller().scrollTop).toBe(120);
});
