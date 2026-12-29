/**
 * Following the bottom of a streaming transcript (features/chat/stream-follow.ts, issue #75).
 */
import { describe, expect, it } from "vitest";
import {
  createStreamFollow,
  followToBottom,
  holdPlace,
  placeOf,
  stickToBottom,
} from "@prismshadow/penguin-library-session/web/chat/stream-follow";

/** Short scroll area: content 500px, viewport 460px, scrollable slack only 40px (always under the 80px threshold). */
const SHORT = { scrollHeight: 500, clientHeight: 460 };

describe("createStreamFollow", () => {
  it("short scroll area: wheel-up exits following immediately, even at the top (position no longer changes)", () => {
    const f = createStreamFollow();
    expect(f.stick).toBe(true);
    f.scrolled({ ...SHORT, scrollTop: 40 }); // scroll event from the program sticking to bottom: still following.
    expect(f.stick).toBe(true);
    f.wheel(-3);
    expect(f.stick).toBe(false);
  });

  it("the user scrolling back near the bottom (within 80px) resumes following", () => {
    const f = createStreamFollow();
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 1540 });
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 800 }); // dragged up, exits.
    expect(f.stick).toBe(false);
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 1470 }); // back to 70px from bottom.
    expect(f.stick).toBe(true);
  });

  it("keeps the bottom edge when the viewport grows before a late block arrives", () => {
    const f = createStreamFollow();
    f.scrolled({ scrollHeight: 2198, clientHeight: 487, scrollTop: 1711 });
    // The composer shrank by 53px. The browser clamped the scroll offset before
    // the reply grew another 91px, all before it delivered a scroll event.
    f.observed({ scrollHeight: 2289, clientHeight: 540, scrollTop: 1658 });
    expect(f.snaps).toBe(true);
  });

  describe("a transcript whose width changes", () => {
    // Dragged wider and back narrower before the page heard of either: the wide layout is shorter
    // and pulls the offset down to its own end, and the narrow one stands taller below it.
    const before = { scrollHeight: 5191, clientHeight: 760, clientWidth: 850, scrollTop: 4431 };
    const after = { scrollHeight: 5522, clientHeight: 760, clientWidth: 740, scrollTop: 4143 };

    it("keeps following, whether a scroll event or a snap reads it first", () => {
      for (const read of ["scrolled", "observed"] as const) {
        const f = createStreamFollow();
        f.scrolled(before);
        f[read](after);
        expect(f.stick, read).toBe(true);
      }
    });

    it("does not take a reader near the end for one who came back to it", () => {
      const f = createStreamFollow();
      f.scrolled(before);
      f.wheel(-3);
      f.scrolled({ ...before, scrollTop: 4391 });
      // Wrapped to fewer lines, and more of them above the reader's line than below it.
      f.scrolled({ ...before, clientWidth: 1100, scrollHeight: 5270, scrollTop: 4510 });
      expect(f.stick).toBe(false);
    });

    const wide = { ...before, clientWidth: 1100, scrollHeight: 5270 };

    it("follows a reader who jumps from the top to the end, at once or later", () => {
      for (const isLaidOut of [false, true]) {
        const f = createStreamFollow();
        f.scrolled(before);
        f.scrolled({ ...before, scrollTop: 0 });
        if (isLaidOut) f.placed({ ...wide, scrollTop: 0 });
        f.scrolled({ ...wide, scrollTop: 4510 });
        expect(f.stick, `laid out: ${isLaidOut}`).toBe(true);
      }
    });

    it("follows a reader near the end who goes there once the new width stands", () => {
      const f = createStreamFollow();
      f.scrolled(before);
      f.scrolled({ ...before, scrollTop: 4131 });
      f.placed({ ...wide, scrollTop: 4131 });
      expect(f.stick).toBe(false);
      f.scrolled({ ...wide, scrollTop: 4500 });
      expect(f.stick).toBe(true);
    });
  });
});

/** Fake scroll container: clamps scrollTop into [0, scrollHeight - clientHeight] like a real element. */
function fakeContainer(scrollHeight: number, clientHeight: number) {
  let top = 0;
  return {
    scrollHeight,
    clientHeight,
    get scrollTop() {
      return top;
    },
    set scrollTop(v: number) {
      top = Math.max(0, Math.min(v, this.scrollHeight - this.clientHeight));
    },
    metrics() {
      return { scrollTop: top, scrollHeight: this.scrollHeight, clientHeight: this.clientHeight };
    },
  };
}

describe("stickToBottom", () => {
  it("entry race: growth landing between the mount snap and its async scroll event keeps follow (and the next snap reaches the new bottom)", () => {
    const f = createStreamFollow();
    const el = fakeContainer(2000, 460);
    // Entering a conversation: the mount layout effect snaps and reports synchronously.
    stickToBottom(el, f);
    expect(el.scrollTop).toBe(1540);
    expect(f.stick).toBe(true);
    // An image finishes decoding before the browser dispatches the snap's scroll event:
    // content grows 300px below the viewport, scrollTop stays put.
    el.scrollHeight += 300;
    // The delayed scroll event reads LIVE metrics — 300px above the bottom. Before the fix
    // this was the FIRST scrolled() call, so the position initialization treated it as a
    // historical position and exited follow; with the snap reported first it takes the
    // ordinary path (scrollTop unchanged = no upward intent) and follow survives.
    f.scrolled(el.metrics());
    expect(f.stick).toBe(true);
    // The ResizeObserver re-snap on that growth then lands the view at the new bottom.
    stickToBottom(el, f);
    expect(el.scrollTop).toBe(1840);
    expect(f.stick).toBe(true);
  });
});

describe("a gesture starting between a snap and its scroll event", () => {
  it("a wheel-up after the snap stays in force when the snap's own scroll event arrives", () => {
    const f = createStreamFollow();
    const el = fakeContainer(2000, 460);
    // A streaming commit snaps the view; the browser dispatches its scroll event a frame later.
    stickToBottom(el, f);
    // The reader's first upward tick reaches the page before that event does.
    f.wheel(-3);
    // The snap's event reads the position the snap already reported: nothing moved.
    f.scrolled(el.metrics());
    expect(f.stick).toBe(false);
    // So the next streaming update does not snap the view back down under the gesture.
    expect(f.snaps).toBe(false);
  });
});

describe("followToBottom", () => {
  it("leaves a view the browser moved up, before reporting it, where it is and stops following", () => {
    const f = createStreamFollow();
    const el = fakeContainer(2000, 460);
    stickToBottom(el, f);
    // A key, the scrollbar or a find jump moved the view; its scroll event has not arrived.
    el.scrollTop = 1200;
    el.scrollHeight += 300; // a streaming commit grows the reply below
    followToBottom(el, f);
    expect(el.scrollTop).toBe(1200);
    expect(f.stick).toBe(false);
  });
});

describe("hold", () => {
  it("defers the snap without touching the intent, and the release catches a following view up", () => {
    const f = createStreamFollow();
    const el = fakeContainer(2000, 460);
    stickToBottom(el, f);
    expect(f.snaps).toBe(true);
    // The selection menu opens during a live reply: nothing may snap now.
    f.hold(true);
    expect(f.snaps).toBe(false);
    // Chunks grow the content below the view; the view stays put, and staying put is not an
    // upward scroll, so the intent to follow survives the hold.
    el.scrollHeight += 300;
    f.scrolled(el.metrics());
    expect(f.stick).toBe(true);
    expect(f.snaps).toBe(false);
    expect(el.scrollTop).toBe(1540);
    // The menu closes: the view snaps again, straight to the new bottom.
    f.hold(false);
    expect(f.snaps).toBe(true);
    stickToBottom(el, f);
    expect(el.scrollTop).toBe(1840);
    expect(f.stick).toBe(true);
  });
});

describe("holdPlace", () => {
  /** A transcript 2000px long in a box from `top` to `bottom`, which rounds and limits positions as a browser does. */
  function transcript(edges: { top: number; bottom: number }, at: number) {
    let position = at;
    const box = { ...edges };
    const el = {
      get scrollTop() {
        return position;
      },
      set scrollTop(value: number) {
        const end = 2000 - (box.bottom - box.top);
        position = Math.min(Math.max(0, Math.round(value)), end);
      },
      scrollHeight: 2000,
      get clientHeight() {
        return box.bottom - box.top;
      },
    };
    const follow = createStreamFollow();
    follow.scrolled({ scrollTop: 1400, scrollHeight: 2000, clientHeight: 600 });
    follow.wheel(-1);
    let place = placeOf(el, box);
    return {
      follow,
      el,
      /** Where on the screen the transcript's first line stands. */
      line: () => box.top - position,
      to: (next: { top?: number; bottom?: number }, frame?: number) => {
        Object.assign(box, next);
        // The layout limits the position before the page hears that the box changed.
        position = Math.min(position, 2000 - (box.bottom - box.top));
        place = holdPlace(el, follow, box, place, frame);
      },
      scrolled: () =>
        follow.scrolled({ scrollTop: position, scrollHeight: 2000, clientHeight: el.clientHeight }),
    };
  }

  it("keeps the line where it is when a notice above comes, and through every frame in which it goes", () => {
    const t = transcript({ top: 60, bottom: 700 }, 800);
    const before = t.line();
    t.to({ top: 150 });
    expect(t.line()).toBe(before);
    for (const top of [146.4, 137.3, 126.6, 115.4, 104.2, 95.3, 88.1, 80.7, 60]) {
      t.to({ top });
      expect(Math.abs(t.line() - before)).toBeLessThanOrEqual(0.5);
    }
    expect(t.el.scrollTop).toBe(800);
  });

  it("goes along with a box that moves as a whole, in large steps and small ones", () => {
    const t = transcript({ top: 60, bottom: 700 }, 800);
    // The edges are measured one by one, and may differ by a rounding.
    for (const [top, bottom] of [
      [100, 740.6],
      [100.8, 741.2],
      [101.2, 741.6],
      [60, 700],
    ])
      t.to({ top, bottom });
    expect(t.el.scrollTop).toBe(800);
  });

  it("does not take a picture that arrives above for the reader's way back to the end", () => {
    const f = createStreamFollow();
    f.scrolled({ scrollTop: 1400, scrollHeight: 2000, clientHeight: 600 });
    f.wheel(-1);
    f.scrolled({ scrollTop: 1340, scrollHeight: 2000, clientHeight: 600 });
    // The browser goes after the text by whole pixels: 361 for 360.75.
    f.scrolled({ scrollTop: 1701, scrollHeight: 2360.75, clientHeight: 600 });
    expect(f.stick).toBe(false);
    // The reader goes down 40 px, while a line comes in below.
    f.scrolled({ scrollTop: 1741, scrollHeight: 2380.75, clientHeight: 600 });
    expect(f.stick).toBe(true);
  });
});

describe("a reader who left the end", () => {
  it("is not taken back by a picture that arrives above, and is by going down", () => {
    const f = createStreamFollow();
    f.scrolled({ scrollTop: 1400, scrollHeight: 2000, clientHeight: 600 });
    f.wheel(-1);
    f.scrolled({ scrollTop: 1340, scrollHeight: 2000, clientHeight: 600 });
    // The browser goes after the text by whole pixels: 361 for 360.75.
    f.scrolled({ scrollTop: 1701, scrollHeight: 2360.75, clientHeight: 600 });
    expect(f.stick).toBe(false);
    // The reader goes down 40 px, while a line comes in below.
    f.scrolled({ scrollTop: 1741, scrollHeight: 2380.75, clientHeight: 600 });
    expect(f.stick).toBe(true);
  });

  it("is not taken back by a transcript that got shorter", () => {
    const f = createStreamFollow();
    f.scrolled({ scrollTop: 1400, scrollHeight: 2000, clientHeight: 600 });
    f.wheel(-1);
    f.scrolled({ scrollTop: 1000, scrollHeight: 2000, clientHeight: 600 });
    f.scrolled({ scrollTop: 900, scrollHeight: 1500, clientHeight: 600 });
    expect(f.stick).toBe(false);
  });
});
