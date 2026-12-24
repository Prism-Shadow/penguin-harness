// @vitest-environment jsdom
/**
 * Sending takes the reader to their own message (own-send.ts with MessageStream), read off the
 * scroll position of every animation frame:
 * - Given a transcript scrolled up, when a message is sent and appears, the view goes down to the
 *   end without ever moving back, and then keeps up with the reply.
 * - Given a transcript of many tall messages, no row joins above the screen on the way down, where
 *   it would push back what glides past.
 * - Given steering or a queued message, which appears later, the view goes to the end once the
 *   server has taken it.
 * - Given a send that is refused, or a message sent from somewhere else, the view stays.
 * - Given the reader goes up while the message is on its way, by the wheel, or by a key, the
 *   scrollbar or a jump (of which the page hears only the scroll), the view stays; given they do so
 *   on the way down or while the reply streams, it stops there and stays.
 * - Given the transcript scrolls itself meanwhile, to keep what is in view where it is, that is not
 *   the reader, and the view goes to the message. Nor is it when the browser pulls the view up a
 *   little because rows around the end are measured, on the way down or just after: the view ends
 *   at the end. Given the reader takes the scrollbar just then, or on the way down and still holds
 *   it, it stays where they put it.
 * - Given a view at its end, and the browser pulls it up as a message or its answer comes in, it goes
 *   back to its end and keeps up; given the reader has just taken the scrollbar, it stays.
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

  it("passes a long transcript without rows joining above the screen on the way", async () => {
    const long = Array.from({ length: 30 }, (_, i): ChatItem => ({
      kind: "user_text",
      id: 100 + i,
      text: `${i} `.padEnd(680, "word "),
    }));
    const firstRow = () =>
      Number(
        scroller.current!.querySelector<HTMLElement>("[data-outline-anchor]")!.dataset
          .outlineAnchor,
      );
    rowHeight = 276;
    await grow(long, 30 * 276);
    await pass(64);
    await act(async () => {
      await ownSend(scroller, async () => true)();
    });
    await grow([...long, { ...MINE, id: 200 }], 31 * 276);
    const first: number[] = [];
    for (let i = 0; i < 100 && top < end(); i++) {
      first.push(firstRow());
      await pass(16);
    }
    expect(top).toBe(end());
    expect(first).toEqual([...first].sort((a, b) => a - b));
    expect(first.at(-1)).toBeGreaterThan(first[0]!);
  });

  it("goes to the end also for steering, whose message appears after the running turn", async () => {
    await act(async () => {
      await ownSend(scroller, async () => "queued" as const)();
    });
    await pass(LANDING_WAIT_MS + 1000);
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

describe("a view that moves by itself", () => {
  it("still goes to the message when what stood above shrank while it was on its way", async () => {
    await act(async () => {
      await ownSend(scroller, async () => true)();
    });
    await act(async () => {
      above = -300;
      top = 900;
      scroller.current!.dispatchEvent(new Event("scroll"));
    });
    await grow([...HISTORY, MINE], 2800);
    await pass(1000);
    expect(top).toBe(end());
  });
});

describe("rows measured around the end", () => {
  /** What the page hears when the view was clamped against a height that is gone again. */
  const pulledUp = async () => {
    await act(async () => {
      top -= 40;
      scroller.current!.dispatchEvent(new Event("scroll"));
    });
  };
  const sendAndLand = async () => {
    await act(async () => {
      await ownSend(scroller, async () => true)();
    });
    await grow([...HISTORY, MINE], 3100);
    for (let i = 0; i < 100 && top !== end(); i++) await pass(16);
    await pass(16);
  };

  it("do not stop the view on its way down", async () => {
    await act(async () => {
      await ownSend(scroller, async () => true)();
    });
    await grow([...HISTORY, MINE], 3100);
    await pass(64);
    await pulledUp();
    await pass(1000);
    expect(top).toBe(end());
  });

  it("do not take the view from the end just after it arrived", async () => {
    await sendAndLand();
    await pulledUp();
    expect(top).toBe(end());
    await grow([...HISTORY, MINE], 3400);
    await pass(100);
    expect(top).toBe(end());
  });

  it("do not hold back a reader who takes the scrollbar just then", async () => {
    await sendAndLand();
    scroller.current!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await pulledUp();
    const left = end() - 40;
    await grow([...HISTORY, MINE], 3400);
    await pass(100);
    expect(top).toBe(left);
  });

  it("do not hold back a reader who took the scrollbar on the way down", async () => {
    await act(async () => {
      await ownSend(scroller, async () => true)();
    });
    await grow([...HISTORY, MINE], 3100);
    await pass(64);
    scroller.current!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    for (let i = 0; i < 100 && top !== end(); i++) await pass(16);
    await pass(16);
    await pulledUp();
    const left = end() - 40;
    await grow([...HISTORY, MINE], 3400);
    await pass(100);
    expect(top).toBe(left);
  });
});

describe("a message that comes in under a view at its end", () => {
  const REPLY: ChatItem = { kind: "assistant_text", id: 4, text: "Yes", streaming: true };
  /** As far as a queued row is high, with no height changed that anyone could have seen. */
  const pulledUp = () =>
    act(async () => {
      top -= 37;
      scroller.current!.dispatchEvent(new Event("scroll"));
    });
  beforeEach(async () => {
    await act(async () => {
      await ownSend(scroller, async () => true)();
    });
    await grow([...HISTORY, MINE], 3100);
    await pass(5000);
    expect(top).toBe(end());
    running = true;
  });

  it.each([
    ["the message", [MINE]],
    ["its answer", [MINE, REPLY]],
  ])("ends at the end when the browser pulls it up with %s", async (_, more) => {
    await grow([...HISTORY, MINE], 3100);
    if (more.length > 1) {
      await pass(5000);
      await grow([...HISTORY, ...more], 3100);
    }
    await pulledUp();
    expect(top).toBe(end());
    await grow([...HISTORY, MINE, REPLY], 3400);
    await pass(100);
    expect(top).toBe(end());
  });

  it("stays where a screen reader puts it a moment later, with no input behind it", async () => {
    await grow([...HISTORY, MINE], 3100);
    await pass(200);
    await pulledUp();
    const left = end() - 37;
    await grow([...HISTORY, MINE, REPLY], 3400);
    await pass(100);
    expect(top).toBe(left);
  });

  it("stays where a reader puts it who takes the scrollbar just then", async () => {
    await grow([...HISTORY, MINE], 3100);
    scroller.current!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await pulledUp();
    const left = end() - 37;
    await grow([...HISTORY, MINE, REPLY], 3400);
    await pass(100);
    expect(top).toBe(left);
  });
});

describe("a reader who scrolls up again", () => {
  it.each([
    ["a little, by a key or the scrollbar", 800],
    ["far, by the outline or find", 100],
  ])("keeps their place when they went up %s before the message appears", async (_, to) => {
    await act(async () => {
      await ownSend(scroller, async () => true)();
    });
    await act(async () => {
      top = to;
      scroller.current!.dispatchEvent(new Event("scroll"));
    });
    await grow([...HISTORY, MINE], 3100);
    await pass(LANDING_WAIT_MS + 500);
    expect(top).toBe(to);
  });

  it("keeps their place when they do it before the message appears", async () => {
    await act(async () => {
      await ownSend(scroller, async () => true)();
    });
    await wheelUp();
    await grow([...HISTORY, MINE], 3100);
    await pass(LANDING_WAIT_MS + 500);
    expect(top).toBe(1080);
  });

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
