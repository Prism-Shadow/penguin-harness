// @vitest-environment jsdom
/**
 * Sending takes the reader to their own message (own-send.ts with MessageStream), read off the
 * scroll position of every animation frame.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { LocaleProvider, type ChatItem } from "@prismshadow/penguin-web/internal";
import {
  MessageStream,
  type StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { LANDING_WAIT_MS, ownSend } from "@prismshadow/penguin-library-session/web/chat/own-send";
import { mount, unmountAll, type Mounted } from "@prismshadow/penguin-web/test-helpers/dom";

const VIEW = 500;
const ctx: StreamRenderContext = {
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning: false,
};
const HISTORY: ChatItem[] = [
  { kind: "user_text", id: 1, text: "First question" },
  { kind: "assistant_text", id: 2, text: "First answer", streaming: false },
];
const MINE: ChatItem = { kind: "user_text", id: 3, text: "Second question" };

const scroller = { current: null as HTMLDivElement | null };
let view: Mounted;
let height = 0;
let top = 0;
let tops: number[] = [];
let version = 1;
/** How far down the rows begin: less than 0 once what stood above them shrank. */
let above = 0;
let rowHeight = 1000;
let running = false;

const stream = (items: ChatItem[]) =>
  h(
    LocaleProvider,
    null,
    h(
      MemoryRouter,
      null,
      h(MessageStream, {
        items,
        version,
        ctx: { ...ctx, taskRunning: running },
        scrollElRef: scroller,
        onAddExcerpt: () => {},
      }),
    ),
  );
/** The transcript now holds `items` and is `next` px tall. */
async function grow(items: ChatItem[], next: number): Promise<void> {
  height = next;
  version += 1;
  await view.rerender(stream(items));
}
/** Lets `ms` pass, a frame at a time, noting where the view stands in each. */
async function pass(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 16) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16);
      scroller.current!.dispatchEvent(new Event("scroll"));
    });
    tops.push(top);
  }
}
async function wheelUp(): Promise<void> {
  await act(async () => {
    scroller.current!.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
    top -= 120;
    scroller.current!.dispatchEvent(new Event("scroll"));
  });
}
const end = () => height - VIEW;
const steady = () => tops.every((t, i) => i === 0 || t >= tops[i - 1]!);

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  height = 3000;
  top = 0;
  above = 0;
  rowHeight = 1000;
  running = false;
  version = 1;
  // Rows a thousand px tall, one under the other, in a view at the top of the page. The spacer for
  // those that are not mounted is as tall as it says.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const content = scroller.current?.firstElementChild;
    if (content == null || this.parentElement !== content)
      return { top: 0, bottom: VIEW } as DOMRect;
    const heightOf = (el: Element) => parseFloat((el as HTMLElement).style.height) || rowHeight;
    let at = above - top;
    for (const el of content.children) {
      if (el === this) break;
      at += heightOf(el);
    }
    return { top: at, bottom: at + heightOf(this), height: heightOf(this) } as DOMRect;
  });
  view = await mount(stream(HISTORY));
  Object.defineProperties(scroller.current!, {
    scrollHeight: { configurable: true, get: () => height },
    clientHeight: { configurable: true, get: () => VIEW },
    scrollTop: {
      configurable: true,
      get: () => top,
      set: (v: number) => {
        top = Math.max(0, Math.min(v, height - VIEW));
      },
    },
  });
  // At the end first, then up to where the reader is reading.
  top = end();
  await pass(32);
  await wheelUp();
  top = 1200;
  await pass(32);
  tops = [];
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("a message sent while scrolled up", () => {
  it("takes the reader down to it in one movement, and then along with the reply", async () => {
    await act(async () => {
      await ownSend(scroller, async () => true)();
    });
    await grow([...HISTORY, MINE], 3100);
    await pass(1000);
    expect(top).toBe(end());
    expect(steady()).toBe(true);
    await grow(
      [...HISTORY, MINE, { kind: "assistant_text", id: 4, text: "…", streaming: true }],
      3400,
    );
    await pass(100);
    expect(top).toBe(end());
    expect(steady()).toBe(true);
  });

  it("leaves the view where it is when the send is refused or the message is somebody else's", async () => {
    await act(async () => {
      await ownSend(scroller, async () => false)();
      await ownSend(scroller, async () => "not_running" as const)();
      await ownSend(scroller, () => Promise.reject(new Error("offline")))().catch(() => {});
    });
    await grow([...HISTORY, MINE], 3100);
    await pass(LANDING_WAIT_MS + 500);
    expect(top).toBe(1200);
  });
});

describe("a reader who scrolls up again", () => {
  it("is left alone on the way down and while the reply streams", async () => {
    await act(async () => {
      await ownSend(scroller, async () => true)();
    });
    await grow([...HISTORY, MINE], 3100);
    await pass(64);
    expect(top).toBeGreaterThan(1200);
    expect(top).toBeLessThan(end());
    await wheelUp();
    const kept = top;
    for (let i = 1; i <= 5; i++) {
      await grow(
        [...HISTORY, MINE, { kind: "assistant_text", id: 4, text: "…", streaming: true }],
        3100 + i * 200,
      );
      await pass(100);
    }
    expect(top).toBe(kept);
  });
});
