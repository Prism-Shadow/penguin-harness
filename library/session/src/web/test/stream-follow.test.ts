/**
 * Following the bottom of a streaming transcript (features/chat/stream-follow.ts, issue #75).
 *
 * - In a short scroll area, any upward move (wheel, scrollbar, keyboard, a touch pull-down)
 *   exits following at once; pushing up with a finger does not.
 * - At a historical position, streaming growth never overrides the user's intent; scrolling
 *   back near the bottom resumes following, and content shrinking under the view is not read
 *   as scrolling up. A first scroll event already far from the bottom starts not following.
 * - The back-to-bottom button re-enters follow, and its jump keeps it stuck.
 * - A programmatic snap reports where it landed at once, so growth racing its scroll event
 *   (entering a conversation, back-to-bottom) keeps follow; content that fits clamps to 0; a
 *   real upward scroll right after still exits.
 * - The reader starts wheeling up between a snap and that snap's own delayed scroll event: the
 *   event moved nothing, so follow stays off and the next streaming update does not snap.
 * - A streaming snap reads the live position first: a view the browser moved up without a
 *   scroll event yet is left where it is and stops following; a view at the old bottom snaps
 *   to the new one; before any position was reported (entering a conversation) the reading
 *   decides nothing and the view still lands at the bottom.
 * - A transcript whose width changed is another layout of the same text: a position lower than the
 *   last one is that layout's doing, and following goes on. A move up at the new width exits.
 * - While held (the selection menu is open) the view does not snap, the user's own scrolling
 *   still decides the intent, and the release catches a following view up.
 * - A notice above the transcript comes or goes: what is being read stays where it is on the
 *   screen, over all the frames of the closing too, and the reader is not taken to follow by it.
 *   A transcript that moves as a whole, or changes at its bottom edge, keeps its position; near
 *   its top it goes as far as it can. A notice that goes at once, taller than what is left below
 *   the reader, moves nothing either, though the browser pulls the position to the new end first.
 * - Whatever fraction its rows' heights add up to, a followed transcript is whole pixels high.
 */
import { describe, expect, it, vi } from "vitest";
import {
  createStreamFollow,
  fillUpToPixel,
  followToBottom,
  holdPlace,
  placeOf,
  scrollToFraction,
  stickToBottom,
} from "@prismshadow/penguin-library-session/web/chat/stream-follow";

it.each([1, 1.25, 1.5, 2])("fills a transcript up to whole pixels of a %sx screen", (scale) => {
  vi.stubGlobal("devicePixelRatio", scale);
  const content = { style: { marginTop: "" } } as HTMLElement;
  for (const height of [2616.046875, 2290.21875, 2181.609375, 2074]) {
    fillUpToPixel(content, height, 800);
    const margin = parseFloat(content.style.marginTop);
    expect(margin).toBeGreaterThanOrEqual(0);
    expect(margin * scale).toBeLessThan(1);
    const pixels = (height + margin) * scale;
    expect(Math.abs(pixels - Math.round(pixels))).toBeLessThan(0.005);
  }
  vi.unstubAllGlobals();
});

it.each([1, 1.25, 1.5, 2])("text comes back to the fraction it was left at, at %sx", (scale) => {
  vi.stubGlobal("devicePixelRatio", scale);
  for (const filled of ["", "0.3281px", "0.4px"])
    for (const top of [0, 2845.328125, 2845.671875, 2846, 3056.4]) {
      const content = { style: { marginTop: filled } } as HTMLElement;
      const el = { scrollTop: 0, scrollHeight: 5058, clientHeight: 501 };
      scrollToFraction(el, content, top);
      const margin = parseFloat(content.style.marginTop);
      expect(margin).toBeGreaterThanOrEqual(0);
      expect(margin * scale).toBeLessThan(1);
      expect(el.scrollTop * scale).toBeCloseTo(Math.round(el.scrollTop * scale), 6);
      const moved = margin - el.scrollTop - ((parseFloat(filled) || 0) - top);
      expect(Math.abs(moved)).toBeLessThan(0.005);
    }
  vi.unstubAllGlobals();
});

it("a transcript that fits its view stands where it stood, also once it no longer needs filling", () => {
  vi.stubGlobal("devicePixelRatio", 2);
  const content = { style: { marginTop: "" } } as HTMLElement;
  fillUpToPixel(content, 412.2, 800);
  expect(content.style.marginTop).toBe("");
  fillUpToPixel(content, 812.2, 800);
  expect(content.style.marginTop).toBe("0.3px");
  fillUpToPixel(content, 412.2, 800);
  expect(content.style.marginTop).toBe("");
  vi.unstubAllGlobals();
});

it("a following view half a pixel short of its end goes to it", () => {
  // Two device pixels to one of the page: the end can move by half a pixel.
  const el = {
    top: 2999.5,
    get scrollTop() {
      return this.top;
    },
    set scrollTop(top: number) {
      this.top = Math.min(top, 3000);
    },
    scrollHeight: 3460,
    clientHeight: 460,
  };
  const follow = createStreamFollow();
  followToBottom(el, follow);
  expect(el.scrollTop).toBe(3000);
  expect(follow.stick).toBe(true);
});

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

  it("short scroll area: scrollbar/keyboard up-moves (scrollTop decreasing) exit too", () => {
    const f = createStreamFollow();
    f.scrolled({ ...SHORT, scrollTop: 40 });
    f.scrolled({ ...SHORT, scrollTop: 20 }); // moved up, 20px from bottom (> the 1px clamp margin).
    expect(f.stick).toBe(false);
  });

  it("touch pull-down (finger moving down) exits; pushing up does not", () => {
    const f = createStreamFollow();
    f.touchStart(100);
    f.touchMove(90); // finger pushes up = content scrolls down, stays following.
    expect(f.stick).toBe(true);
    f.touchMove(120); // finger pulls down = content scrolls up, exits.
    expect(f.stick).toBe(false);
    f.touchEnd();
  });

  it("staying at a historical position: streaming increments (scrollTop unchanged, content taller) do not change the intent", () => {
    const f = createStreamFollow();
    f.scrolled({ ...SHORT, scrollTop: 40 });
    f.wheel(-3);
    f.scrolled({ ...SHORT, scrollTop: 0 }); // scrolled up to the top.
    expect(f.stick).toBe(false);
    // Content keeps growing while the user's position stays put: as long as scrollTop
    // doesn't change, following isn't mistakenly resumed.
    f.scrolled({ scrollHeight: 900, clientHeight: 460, scrollTop: 0 });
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

  it("content shrink clamping scrollTop down (still at the bottom) does not count as scrolling up", () => {
    const f = createStreamFollow();
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 1540 }); // stuck to bottom, following.
    // Group collapse shrinks content height; the browser clamps scrollTop to the new
    // bottom: it moved up, but it's still 0px from the bottom.
    f.scrolled({ scrollHeight: 1500, clientHeight: 460, scrollTop: 1040 });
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

  it("still honors upward motion beyond a resize and an explicit wheel pause", () => {
    for (const wheel of [false, true]) {
      const f = createStreamFollow();
      f.scrolled({ scrollHeight: 2198, clientHeight: 487, scrollTop: 1711 });
      if (wheel) f.wheel(-1);
      f.scrolled({ scrollHeight: 2289, clientHeight: 540, scrollTop: wheel ? 1658 : 1650 });
      expect(f.stick).toBe(false);
    }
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

    it("comes to its end at the new width", () => {
      const f = createStreamFollow();
      f.scrolled(before);
      const el = Object.assign(fakeContainer(after.scrollHeight, 760), { clientWidth: 740 });
      el.scrollTop = after.scrollTop;
      followToBottom(el, f);
      expect(el.scrollTop).toBe(5522 - 760);
      expect(f.stick).toBe(true);
    });

    it("exits on a move up at the new width, and stays out where the reader had left", () => {
      const moved = createStreamFollow();
      moved.scrolled(before);
      moved.scrolled(after);
      moved.scrolled({ ...after, scrollTop: 4000 });
      expect(moved.stick).toBe(false);

      const left = createStreamFollow();
      left.scrolled(before);
      left.wheel(-3);
      left.scrolled(after);
      expect(left.stick).toBe(false);
    });
  });

  it("follows through multiple initial layout passes before the first user input", () => {
    let untouched = true;
    const f = createStreamFollow(() => untouched);
    f.scrolled({ scrollTop: 567, clientHeight: 539, scrollHeight: 1106 });
    f.scrolled({ scrollTop: 567, clientHeight: 539, scrollHeight: 1133 });
    f.scrolled({ scrollTop: 467, clientHeight: 593, scrollHeight: 1261 });
    expect(f.snaps).toBe(true);
    f.scrolled({ scrollTop: 668, clientHeight: 593, scrollHeight: 1261 });
    untouched = false;
    f.observed({ scrollTop: 600, clientHeight: 593, scrollHeight: 1352 });
    expect(f.stick).toBe(false);
  });

  it("distinguishes initial reflow from an early scroll at constant size", () => {
    const f = createStreamFollow(() => true);
    f.scrolled({ scrollTop: 2461, clientHeight: 277, scrollHeight: 2738 });
    f.observed({ scrollTop: 2440, clientHeight: 277, scrollHeight: 2808 });
    expect(f.snaps).toBe(true);
    f.scrolled({ scrollTop: 2400, clientHeight: 277, scrollHeight: 2808 });
    expect(f.stick).toBe(false);
  });

  it("just after a glide landed, takes a move up at constant size for the browser's too", () => {
    let settling = true;
    const f = createStreamFollow(
      () => true,
      () => settling,
    );
    f.scrolled({ scrollTop: 2461, clientHeight: 277, scrollHeight: 2738 });
    f.scrolled({ scrollTop: 2420, clientHeight: 277, scrollHeight: 2738 });
    expect(f.stick).toBe(true);
    settling = false;
    f.scrolled({ scrollTop: 2400, clientHeight: 277, scrollHeight: 2738 });
    expect(f.stick).toBe(false);
  });

  it("respects a selection hold, a wheel pause and callers without initial follow", () => {
    const held = createStreamFollow(() => true);
    held.scrolled({ scrollHeight: 2738, clientHeight: 277, scrollTop: 2461 });
    held.hold(true);
    held.scrolled({ scrollHeight: 2808, clientHeight: 277, scrollTop: 2440 });
    expect(held.stick).toBe(false);

    const wheeled = createStreamFollow(() => true);
    wheeled.scrolled({ scrollHeight: 2738, clientHeight: 277, scrollTop: 2461 });
    wheeled.wheel(-1);
    wheeled.scrolled({ scrollHeight: 2808, clientHeight: 277, scrollTop: 2440 });
    expect(wheeled.stick).toBe(false);

    const defaulted = createStreamFollow();
    defaulted.scrolled({ scrollHeight: 2738, clientHeight: 277, scrollTop: 2461 });
    defaulted.scrolled({ scrollHeight: 2808, clientHeight: 277, scrollTop: 2440 });
    expect(defaulted.stick).toBe(false);
  });

  it("the first scroll event already at a historical position (≥ 80px from bottom): initialized as not following by position", () => {
    const f = createStreamFollow();
    // The first event has no direction to judge from (e.g. a restored scroll position),
    // and is 540px from the bottom: it shouldn't wait for a subsequent scroll-up to exit.
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 1000 });
    expect(f.stick).toBe(false);
  });

  it("before user input, an initial or post-resume scroll event far from bottom keeps following", () => {
    let untouched = true;
    const f = createStreamFollow(() => untouched);
    // An async layout clamp fires a scroll event before ResizeObserver/rAF snaps to bottom.
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 1400 });
    expect(f.stick).toBe(true);
    // After resume on Activity reveal, an early clamped scroll event also keeps following until user acts.
    f.resume();
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 1450 });
    expect(f.stick).toBe(true);
    untouched = false;
    f.resume();
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 1000 });
    expect(f.stick).toBe(false);
  });

  it("resume (back-to-bottom button) re-enters follow, and the programmatic jump to the bottom keeps it stuck", () => {
    const f = createStreamFollow();
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 1540 });
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 200 }); // dragged far up, exits.
    expect(f.stick).toBe(false);
    f.resume();
    expect(f.stick).toBe(true);
    // The caller sets scrollTop = scrollHeight right after; the resulting scroll event lands
    // at the bottom and must not be judged against the stale scrollTop=200 as "moved down then
    // wherever" — following continues, and streaming growth keeps sticking.
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 1540 });
    expect(f.stick).toBe(true);
    f.scrolled({ scrollHeight: 2400, clientHeight: 460, scrollTop: 1940 }); // next streamed stick.
    expect(f.stick).toBe(true);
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

  it("content that fits the viewport: snap clamps to 0 and stays following", () => {
    const f = createStreamFollow();
    const el = fakeContainer(300, 460);
    stickToBottom(el, f);
    expect(el.scrollTop).toBe(0);
    expect(f.stick).toBe(true);
  });

  it("a real upward scroll right after the reported snap still exits immediately", () => {
    const f = createStreamFollow();
    const el = fakeContainer(2000, 460);
    stickToBottom(el, f);
    el.scrollTop = 1200; // scrollbar drag up
    f.scrolled(el.metrics());
    expect(f.stick).toBe(false);
  });

  it("back-to-bottom (resume + snap): growth before the jump's scroll event keeps follow too", () => {
    const f = createStreamFollow();
    const el = fakeContainer(2000, 460);
    stickToBottom(el, f);
    el.scrollTop = 200; // dragged far up, exits.
    f.scrolled(el.metrics());
    expect(f.stick).toBe(false);
    // The jump button: resume() forgets lastTop, then the snap re-seeds it — so growth
    // racing the jump's scroll event can't re-trigger the first-event misread either.
    f.resume();
    stickToBottom(el, f);
    el.scrollHeight += 300;
    f.scrolled(el.metrics());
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

  it("snaps a view still at the old bottom to the new bottom", () => {
    const f = createStreamFollow();
    const el = fakeContainer(2000, 460);
    stickToBottom(el, f);
    el.scrollHeight += 300;
    followToBottom(el, f);
    expect(el.scrollTop).toBe(1840);
    expect(f.stick).toBe(true);
  });

  it("lands a conversation opened above its bottom at the bottom: the first reading decides nothing", () => {
    const f = createStreamFollow();
    // Entering a long conversation: the transcript mounts at the top, no position reported yet.
    const el = fakeContainer(2000, 460);
    followToBottom(el, f);
    expect(el.scrollTop).toBe(1540);
    expect(f.stick).toBe(true);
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

  it("lets the user's own upward scroll during a hold exit follow, so the release leaves the view there", () => {
    const f = createStreamFollow();
    const el = fakeContainer(2000, 460);
    stickToBottom(el, f);
    f.hold(true);
    f.wheel(-3);
    el.scrollTop = 900;
    f.scrolled(el.metrics());
    f.hold(false);
    expect(f.stick).toBe(false);
    expect(f.snaps).toBe(false);
  });

  it("lets the user's own return to the bottom during a hold resume follow, which the release acts on", () => {
    const f = createStreamFollow();
    const el = fakeContainer(2000, 460);
    stickToBottom(el, f);
    el.scrollTop = 900; // parked above the bottom before the menu opened
    f.scrolled(el.metrics());
    f.hold(true);
    el.scrollTop = 1500; // scrolled back within 80px of the bottom
    f.scrolled(el.metrics());
    expect(f.snaps).toBe(false);
    f.hold(false);
    expect(f.snaps).toBe(true);
  });

  it("releases a view that was not following to not following", () => {
    const f = createStreamFollow();
    f.scrolled({ scrollHeight: 2000, clientHeight: 460, scrollTop: 1000 });
    f.hold(true);
    f.hold(false);
    expect(f.stick).toBe(false);
    expect(f.snaps).toBe(false);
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

  it("keeps it through the last frames too, in which the notice goes by less than a pixel each", () => {
    const t = transcript({ top: 100, bottom: 700 }, 800);
    const before = t.line();
    for (const top of [80, 68, 63.5, 62.6, 61.8, 61.2, 60.7, 60.4, 60.2, 60.1, 60]) {
      t.to({ top });
      expect(Math.abs(t.line() - before), `at ${top}`).toBeLessThanOrEqual(0.5);
    }
    expect(t.el.scrollTop).toBe(760);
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

  it("keeps the line where it is when the panel under it gives way for a moment as well", () => {
    const t = transcript({ top: 60, bottom: 460 }, 800);
    const before = t.line();
    t.to({ top: 105, bottom: 478 });
    t.to({ bottom: 460 });
    expect(t.line()).toBe(before);
    t.to({ top: 60, bottom: 442 });
    t.to({ bottom: 460 });
    expect(t.line()).toBe(before);
  });

  it("keeps the line where it is when the panel gives way by all of it and takes it back", () => {
    const t = transcript({ top: 60, bottom: 260 }, 800);
    const before = t.line();
    // Both layouts are of one frame: the reader sees neither the first nor a jump.
    t.to({ top: 105, bottom: 305 }, 1);
    t.to({ bottom: 260 }, 1);
    expect(t.line()).toBe(before);
    t.to({ top: 60, bottom: 215 }, 2);
    t.to({ bottom: 260 }, 2);
    expect(t.line()).toBe(before);
    // Laid out once more at the same place, and back again: nothing is moved twice.
    t.to({ top: 105 }, 3);
    t.to({}, 3);
    t.to({ top: 60 }, 3);
    expect(t.line()).toBe(before);
  });

  it("leaves a container alone that moved as a whole, however many layouts that took", () => {
    const t = transcript({ top: 60, bottom: 460 }, 800);
    t.to({ top: 105, bottom: 480 }, 1);
    t.to({ bottom: 505 }, 1);
    expect(t.el.scrollTop).toBe(800);
    // Drawn there, it is where the next change starts from.
    t.to({ bottom: 460 }, 2);
    expect(t.el.scrollTop).toBe(800);
  });

  it("goes on from where the reader scrolled in the meantime", () => {
    const t = transcript({ top: 60, bottom: 700 }, 800);
    t.to({ top: 150 });
    t.el.scrollTop = 300;
    const reading = t.line();
    t.to({ top: 60 });
    expect(t.line()).toBe(reading);
  });

  it("does not start to follow a reader parked just above the end", () => {
    const t = transcript({ top: 60, bottom: 700 }, 1320);
    t.to({ top: 150 });
    t.scrolled();
    expect(t.follow.stick).toBe(false);
  });

  it("keeps the line, and does not follow, when a notice taller than what is left below goes at once", () => {
    for (const left of [10, 29, 49]) {
      const t = transcript({ top: 114, bottom: 700 }, 2000 - 586 - left);
      const before = t.line();
      t.to({ top: 60 });
      t.scrolled();
      expect(t.line(), `${left} px above the end`).toBe(before);
      expect(t.follow.stick, `${left} px above the end`).toBe(false);
    }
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

  it("does not take a transcript that got shorter for the reader's way back to the end", () => {
    const f = createStreamFollow();
    f.scrolled({ scrollTop: 1400, scrollHeight: 2000, clientHeight: 600 });
    f.wheel(-1);
    f.scrolled({ scrollTop: 1360, scrollHeight: 2000, clientHeight: 600 });
    f.scrolled({ scrollTop: 1300, scrollHeight: 1900, clientHeight: 600 });
    expect(f.stick).toBe(false);
    f.scrolled({ scrollTop: 1200, scrollHeight: 1900, clientHeight: 600 });
    f.scrolled({ scrollTop: 1290, scrollHeight: 1900, clientHeight: 600 });
    expect(f.stick).toBe(true);
  });

  it("leaves the position alone when the whole transcript moves, or its bottom edge does", () => {
    const t = transcript({ top: 60, bottom: 700 }, 800);
    t.to({ top: 100, bottom: 740 });
    t.to({ bottom: 500 });
    expect(t.el.scrollTop).toBe(800);
  });

  it("goes as far as it can near the top", () => {
    const t = transcript({ top: 150, bottom: 700 }, 30);
    t.to({ top: 60 });
    expect(t.el.scrollTop).toBe(0);
  });
});
