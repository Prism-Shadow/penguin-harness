// @vitest-environment jsdom
/**
 * Only a scroll the reader makes ends following (MessageStream over a faked layout: jsdom has none,
 * so the transcript's scroller answers from a height the test sets and clamps scrollTop to it, as a
 * browser does).
 *
 * A code block redrawn in its colours can stand shorter for a moment inside one layout pass. The
 * browser clamps the view to the shorter content, the block grows back, and all the page hears is
 * one scroll event far above the bottom, with no resize.
 *
 * - Given a view at the bottom and such a redraw, the view is back at the bottom, and it goes on
 *   following what arrives later.
 * - Given a reader who presses a key, or holds the scrollbar, while the content is redrawn, the
 *   view stays where the reader took it.
 * - Given a view moved up with nothing redrawn and no press (a screen reader), it stays there.
 * - Given a reader who had scrolled up before, a redraw does not bring the view down.
 */
import { act, createElement } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";

const VIEW = 800;
const TALL = 5000;
/** Where the redraw left the view: the bottom of the content while it was 1600 shorter. */
const CLAMPED = TALL - 1600 - VIEW;

let height = TALL;
let top = 0;
const scrollTops = {
  scrollHeight: { get: () => height },
  clientHeight: { get: () => VIEW },
  scrollTop: {
    get: () => top,
    set: (v: number) => {
      top = Math.max(0, Math.min(v, height - VIEW));
    },
  },
};
const isScroller = (el: Element) => el.getAttribute("data-find-region") === "main";
const native = new Map<string, PropertyDescriptor>();

beforeEach(() => {
  height = TALL;
  top = 0;
  for (const [name, fake] of Object.entries(scrollTops)) {
    const own = Object.getOwnPropertyDescriptor(Element.prototype, name)!;
    native.set(name, own);
    Object.defineProperty(Element.prototype, name, {
      configurable: true,
      get(this: Element) {
        return isScroller(this) ? fake.get() : own.get!.call(this);
      },
      set(this: Element, v: number) {
        if (isScroller(this)) "set" in fake && fake.set(v);
        else own.set?.call(this, v);
      },
    });
  }
});
afterEach(async () => {
  await unmountAll();
  for (const [name, own] of native) Object.defineProperty(Element.prototype, name, own);
});

const items: ChatItem[] = [
  { kind: "assistant_text", id: 1, text: "A long reply.", streaming: false },
];

const scroller = () => document.querySelector<HTMLElement>('[data-find-region="main"]')!;
const bottom = () => height - VIEW;

async function openConversation() {
  await mount(
    createElement(
      MemoryRouter,
      null,
      createElement(MessageStream, {
        items,
        version: 1,
        ctx: {
          pendingApprovals: new Map(),
          onApprove: async () => {},
          origin: [],
          taskRunning: false,
        },
        findRegion: "main",
        onAddExcerpt: () => {},
      }),
    ),
  );
  expect(scroller().scrollTop).toBe(bottom());
  await quiet();
}

/** Long enough for the frames in which a redraw may still move the view. */
const quiet = () => act(async () => await new Promise((done) => setTimeout(done, 150)));

/** The reply's block is drawn anew. */
const redraw = () =>
  act(async () => {
    scroller().querySelector("p")!.append(document.createElement("span"));
  });

/** The browser puts the view at `to` and tells the page. */
const moved = (to: number) =>
  act(async () => {
    scroller().scrollTop = to;
    scroller().dispatchEvent(new Event("scroll"));
  });

describe("what ends following", () => {
  it("a view the layout pushed up is back at the bottom, and still follows", async () => {
    await openConversation();
    await redraw();
    await moved(CLAMPED);
    expect(scroller().scrollTop).toBe(bottom());

    await quiet();
    height += 300;
    await redraw();
    await moved(CLAMPED);
    expect(scroller().scrollTop).toBe(bottom());
  });

  it("a reader who presses a key while the content is redrawn stays where the key led", async () => {
    await openConversation();
    await redraw();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", bubbles: true }));
    await moved(CLAMPED);
    expect(scroller().scrollTop).toBe(CLAMPED);
  });

  it("a reader holding the scrollbar stays where it is dragged, however long that takes", async () => {
    await openConversation();
    scroller().dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await act(async () => await new Promise((done) => setTimeout(done, 1200)));
    await redraw();
    await moved(CLAMPED);
    expect(scroller().scrollTop).toBe(CLAMPED);
  });

  it("a view moved up with nothing redrawn stays there", async () => {
    await openConversation();
    await moved(CLAMPED);
    expect(scroller().scrollTop).toBe(CLAMPED);
  });

  it("a reader who scrolled up earlier is not brought down by a redraw", async () => {
    await openConversation();
    await moved(3000);
    await redraw();
    await moved(2000);
    expect(scroller().scrollTop).toBe(2000);
  });
});
