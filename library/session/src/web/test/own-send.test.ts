// @vitest-environment jsdom
/**
 * Sending takes the reader to their own message (own-send.ts with MessageStream), read off the
 * scroll position of every animation frame:
 * - Given a transcript scrolled up, when a message is sent, the view goes down to the end without
 *   ever moving back, and then keeps up with the message and the reply.
 * - Given a message sent from somewhere else, the view stays.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { LocaleProvider, type ChatItem } from "@prismshadow/penguin-web/internal";
import {
  MessageStream,
  type StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { ownSend } from "@prismshadow/penguin-library-session/web/chat/own-send";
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

const stream = (items: ChatItem[]) =>
  h(
    LocaleProvider,
    null,
    h(
      MemoryRouter,
      null,
      h(MessageStream, { items, version, ctx, scrollElRef: scroller, onAddExcerpt: () => {} }),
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
  version = 1;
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
  scroller.current!.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
  top = 1200;
  await pass(32);
  tops = [];
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const send = () => act(async () => void (await ownSend(scroller, async () => true)()));
const reply = (id: number): ChatItem => ({
  kind: "assistant_text",
  id,
  text: "…",
  streaming: true,
});

it("takes the reader down in one movement, and then along with the message and the reply", async () => {
  await send();
  await pass(48);
  expect(top).toBeGreaterThan(1200);
  await grow([...HISTORY, MINE], 3100);
  await pass(1000);
  expect(top).toBe(end());
  await grow([...HISTORY, MINE, reply(4)], 3400);
  await pass(100);
  expect(top).toBe(end());
  expect(steady()).toBe(true);
});

it("leaves the view where it is for a message that was sent somewhere else", async () => {
  await grow([...HISTORY, MINE], 3100);
  await pass(500);
  expect(top).toBe(1200);
});
