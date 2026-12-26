// @vitest-environment jsdom
/**
 * The spacers of a long transcript take exactly the room of the rows they stand for
 * (`TranscriptRows`), read off a pretend layout in which margins collapse as in a browser: a reply
 * stands closer to a spacer than to the question above it.
 *
 * - Given a reader at the end, when they leave it or come back, rows go and come in far above, and
 *   the page stays as tall and the text where it was.
 * - Given a picture arrives above the text, in a message further up or in the same one, the text
 *   stays on its pixel, though the browser scrolls after it by whole pixels only.
 * - Given every row was once on the page, each stands where it does with all of them mounted, at
 *   every place on the way down and up.
 */
import { act, createElement as h, useRef, type RefObject } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  TranscriptRows,
  type TranscriptRow,
} from "@prismshadow/penguin-library-session/web/chat/transcript-rows";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const VIEW = 700;
const PADDING = 20;
const COUNT = 60;
const question = (i: number) => i % 2 === 0;
/** What a row is taller by than when it came in: its picture has arrived. */
let late: Map<number, number>;
const heightOf = (i: number) =>
  (late.get(i) ?? 0) + (question(i) ? 60 + (i % 5) * 22.4 : 90 + ((i * 137) % 900) + 0.375);
const rows: TranscriptRow[] = Array.from({ length: COUNT }, (_, i) => ({
  key: `row-${i}`,
  estHeight: 300,
  estChars: 100,
  render: () =>
    h("div", { key: `row-${i}`, "data-stream-block": `row-${i}` }, question(i) ? null : REPLY),
}));
/** A reply's two parts: a picture comes in the first, the second is as tall as the first was. */
const REPLY = h("div", { className: "pk-typography" }, h("p"), h("p"));

let scroller: HTMLElement;
let top: number;
let following: boolean;
let frames: FrameRequestCallback[];

/** Height and margins of a child of the content. */
function box(el: HTMLElement) {
  const key = el.dataset["streamBlock"];
  if (key === undefined) {
    const { height, marginTop, marginBottom } = el.style;
    return [height, marginTop, marginBottom].map((px) => parseFloat(px) || 0);
  }
  const i = Number(key.slice(4));
  return [heightOf(i), question(i) ? 17.9063 : 13.4375, 17.9063];
}
/** Where each child of the content starts, and how tall the content is. */
function layout() {
  const starts = new Map<Element, number>();
  let y = PADDING;
  let below = 0;
  for (const el of scroller.firstElementChild!.children) {
    const [height, over, under] = box(el as HTMLElement);
    y += Math.max(below, over!);
    starts.set(el, y);
    y += height!;
    below = under!;
  }
  return { starts, height: y + below + PADDING };
}
/** Where a part of a reply starts, and its height. */
function partOf(el: HTMLElement) {
  const row = el.closest<HTMLElement>("[data-stream-block]")!;
  const second = el.previousElementSibling !== null;
  const half = (box(row)[0]! - (late.get(Number(row.dataset["streamBlock"]!.slice(4))) ?? 0)) / 2;
  const height = second ? half : box(row)[0]! - half;
  return { at: layout().starts.get(row)! + (second ? box(row)[0]! - half : 0), height };
}
const end = () => layout().height - VIEW;
/** Where the last row starts, from the top of the content: it is on the page near the end. */
const lastRow = () => layout().starts.get(scroller.querySelector(`[data-stream-block="row-59"]`)!);

function Page() {
  const ref = useRef<HTMLDivElement>(null);
  return h(
    "div",
    { ref, id: "scroller" },
    h(
      "div",
      { style: { paddingTop: `${PADDING}px` } },
      h(TranscriptRows, {
        blocks: rows,
        showAll: false,
        scrollRef: ref as RefObject<HTMLDivElement | null>,
        isFollowing: () => following,
        savedHeights: null,
        initialAnchorKey: null,
        initialAnchorOffsetPx: 0,
        hasPendingAnchorRestore: () => false,
        restoreEpoch: 0,
        preparePrependAnchor: () => {},
        filledAbove: () => {},
        evenOutRef: { current: null },
      }),
    ),
  );
}

/** The view goes to `to`, by whole pixels as in a browser, and the page hears of it. */
async function scrollTo(to: number): Promise<void> {
  await act(async () => {
    top = Math.round(to);
    scroller.dispatchEvent(new Event("scroll"));
  });
  for (let n = 0; n < 5 && frames.length > 0; n += 1)
    await act(async () => frames.splice(0).forEach((frame) => frame(0)));
}

beforeEach(async () => {
  frames = [];
  late = new Map();
  following = true;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.tagName === "P") {
      const { at, height } = partOf(this as HTMLElement);
      return { top: at - top, bottom: at - top + height } as DOMRect;
    }
    const content = scroller.firstElementChild!;
    const { starts, height } = layout();
    const at = this === content ? 0 : starts.get(this);
    if (at === undefined) return { top: 0, bottom: VIEW } as DOMRect;
    const own = this === content ? height : box(this as HTMLElement)[0]!;
    return { top: at - top, bottom: at - top + own } as DOMRect;
  });
  await mount(h(Page));
  scroller = document.querySelector<HTMLElement>("#scroller")!;
  Object.defineProperties(scroller, {
    clientHeight: { configurable: true, get: () => VIEW },
    scrollHeight: { configurable: true, get: () => layout().height },
    scrollTop: { configurable: true, get: () => top, set: (to: number) => (top = to) },
  });
  await scrollTo(end());
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const mounted = () => scroller.querySelectorAll("[data-stream-block]").length;

it("keeps the page as tall and the text in place as the reader leaves the end and comes back", async () => {
  const before = { rows: mounted(), height: layout().height, last: lastRow()! };
  following = false;
  await scrollTo(end() - 60);
  await scrollTo(end() - 400);
  expect(mounted(), "rows far above were let go of").toBeLessThan(before.rows);
  expect(layout().height).toBeCloseTo(before.height, 3);
  expect(lastRow()).toBeCloseTo(before.last, 3);
  following = true;
  await scrollTo(end() - 40);
  expect(mounted(), "and came back").toBe(before.rows);
  expect(layout().height).toBeCloseTo(before.height, 3);
  expect(lastRow()).toBeCloseTo(before.last, 3);
});

/** Pictures the browser follows by 111 px: it may leave more than half of one. */
const PICTURES = [110.75, 110.1875];

it.each(PICTURES)(
  "keeps the text on its pixel when a picture of %s px above it arrives",
  async (picture) => {
    following = false;
    await scrollTo(end() - 3000);
    // Rows came in above, and this layout does not scroll after the text: read the screen again.
    await scrollTo(top);
    const onScreen = () =>
      [...scroller.querySelectorAll<HTMLElement>("[data-stream-block]")].find(
        (el) => el.getBoundingClientRect().bottom > 0,
      )!;
    const text = onScreen();
    const stood = text.getBoundingClientRect().top;
    const above = (text.previousElementSibling as HTMLElement).dataset["streamBlock"]!;
    late.set(Number(above.slice(4)), picture);
    // The browser follows the text by whole pixels, and says that it scrolled.
    await scrollTo(top + 111);
    expect(onScreen()).toBe(text);
    expect(text.getBoundingClientRect().top).toBeCloseTo(stood, 3);
  },
);

it.each(PICTURES)("does so when one of %s px arrives in the same reply", async (height) => {
  following = false;
  const row = 31;
  await scrollTo(end() - 9000);
  for (let n = 0; n < 40 && !scroller.querySelector(`[data-stream-block="row-${row}"]`); n += 1)
    await scrollTo(top - 300);
  const reply = scroller.querySelector<HTMLElement>(`[data-stream-block="row-${row}"]`)!;
  const [picture, text] = reply.querySelectorAll("p");
  // The picture's part is above the screen, the text reaches over its edge.
  await scrollTo(partOf(text!).at + 20);
  await scrollTo(partOf(text!).at + 20);
  expect(picture!.getBoundingClientRect().bottom).toBeLessThan(0);
  const stood = text!.getBoundingClientRect().top;
  late.set(row, height);
  await scrollTo(top + 111);
  expect(text!.getBoundingClientRect().top).toBeCloseTo(stood, 3);
});

it("has every row where it stands with all of them on the page, once each has been there", async () => {
  following = false;
  for (let to = end(); to > 0; to -= 300) await scrollTo(to);
  await scrollTo(0);
  const place: number[] = [];
  let y = PADDING + 17.9063;
  for (let i = 0; i < COUNT; i += 1) {
    place.push(y);
    y += heightOf(i) + 17.9063;
  }
  const off = new Set<string>();
  let most = 0;
  const look = () => {
    for (const [el, at] of layout().starts) {
      const key = (el as HTMLElement).dataset["streamBlock"];
      if (key === undefined) continue;
      const by = at - place[Number(key.slice(4))]!;
      if (Math.abs(by) > 0.001) off.add(`${key} by ${by.toFixed(2)} px, scrolled to ${top}`);
    }
    most = Math.max(most, mounted());
  };
  for (let to = 0; to < y - VIEW; to += 170) {
    await scrollTo(to);
    look();
  }
  for (let to = y - VIEW; to > 0; to -= 130) {
    await scrollTo(to);
    look();
  }
  expect([...off]).toEqual([]);
  expect(most).toBeLessThan(COUNT / 2);
});
