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
 * - A tool call waits for the reader's approval while the reply goes on below it: the view stops
 *   with the question in sight and goes to the bottom once it is answered; it opens there too
 *   when the conversation is entered meanwhile, and the next question is shown in its turn. What
 *   folds or loads above, and a window made taller, do not lose the question.
 * - A reader who scrolls down from the question is left where they read, and one at the bottom
 *   follows it. Asked while the reader is elsewhere, it never pulls them back.
 * - While held (the selection menu is open) the view does not snap, the user's own scrolling
 *   still decides the intent, and the release catches a following view up.
 */
import { describe, expect, it } from "vitest";
import {
  createStreamFollow,
  followToBottom,
  stickToBottom,
} from "@prismshadow/penguin-library-session/web/chat/stream-follow";
import type {
  StreamFollow,
  WaitingQuestion,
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

  it("the first scroll event already at a historical position (≥ 80px from bottom): initialized as not following by position", () => {
    const f = createStreamFollow();
    // The first event has no direction to judge from (e.g. a restored scroll position),
    // and is 540px from the bottom: it shouldn't wait for a subsequent scroll-up to exit.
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

describe("a tool call waiting for approval", () => {
  const first = { key: "first", scrollTop: 1850 };

  /** A view following a reply whose call, at the bottom, now waits; then 2000px of text arrive. */
  function askedThenMoreText() {
    const f = createStreamFollow();
    const el = fakeContainer(2000, 460);
    stickToBottom(el, f);
    followToBottom(el, f, first);
    grow(el, f, 2000, first);
    return { f, el };
  }

  /** The reply grows by `px`, the view follows, and the snap's own scroll event arrives. */
  function grow(
    el: ReturnType<typeof fakeContainer>,
    f: StreamFollow,
    px: number,
    question: WaitingQuestion | null,
  ) {
    el.scrollHeight += px;
    followToBottom(el, f, question);
    f.scrolled(el.metrics());
  }

  it("stays in sight while the reply goes on, and the answer takes the view to the bottom", () => {
    const { f, el } = askedThenMoreText();
    expect(el.scrollTop).toBe(1850);
    expect(f.atQuestion).toBe(true);

    followToBottom(el, f, null);
    expect(el.scrollTop).toBe(3540);
    expect(f.atQuestion).toBe(false);
  });

  it("a conversation entered while it waits opens at the question", () => {
    const f = createStreamFollow();
    const el = fakeContainer(4000, 460);
    followToBottom(el, f, first);
    f.scrolled(el.metrics());
    expect(el.scrollTop).toBe(1850);
    expect(f.stick).toBe(true);
  });

  it("the next question is shown too, though the text below the first has carried it out of sight", () => {
    const { f, el } = askedThenMoreText();
    followToBottom(el, f, null);
    expect(el.scrollTop).toBe(3540);
    grow(el, f, 300, { key: "second", scrollTop: 2400 });
    expect(el.scrollTop).toBe(2400);
    expect(f.atQuestion).toBe(true);
  });

  it("keeps its place when what stands above it folds or loads", () => {
    const { f, el } = askedThenMoreText();
    grow(el, f, -200, { ...first, scrollTop: 1650 });
    expect(el.scrollTop).toBe(1650);
    grow(el, f, 900, { ...first, scrollTop: 2550 });
    expect(el.scrollTop).toBe(2550);
    expect(f.atQuestion).toBe(true);
  });

  it("is not lost when the view is for a moment tall enough for all of the reply", () => {
    const { f, el } = askedThenMoreText();
    el.clientHeight = 2300; // the window grows: the browser clamps the view to the new bottom
    el.scrollTop += 0;
    followToBottom(el, f, first);
    f.scrolled(el.metrics());
    el.clientHeight = 460;
    grow(el, f, 300, first);
    expect(el.scrollTop).toBe(1850);
  });

  it("leaves a reader who scrolls down from the question to read where they are", () => {
    const { f, el } = askedThenMoreText();
    el.scrollTop = 2300;
    f.scrolled(el.metrics());
    grow(el, f, 300, first);
    expect(el.scrollTop).toBe(2300);
    expect(f.stick).toBe(false);
  });

  it("follows the bottom for a reader who went there, by hand or with the button", () => {
    const byHand = askedThenMoreText();
    byHand.el.scrollTop = 3540;
    byHand.f.scrolled(byHand.el.metrics());
    grow(byHand.el, byHand.f, 300, first);
    expect(byHand.el.scrollTop).toBe(3840);

    const byButton = askedThenMoreText();
    byButton.f.resume();
    stickToBottom(byButton.el, byButton.f);
    grow(byButton.el, byButton.f, 300, first);
    expect(byButton.el.scrollTop).toBe(3840);
  });

  it("asked while the reader is elsewhere, it does not pull them back once they reach the bottom", () => {
    const f = createStreamFollow();
    const el = fakeContainer(2000, 460);
    stickToBottom(el, f);
    f.wheel(-3);
    el.scrollTop = 300;
    f.scrolled(el.metrics());
    grow(el, f, 2000, first);
    expect(el.scrollTop).toBe(300);
    el.scrollTop = 3540;
    f.scrolled(el.metrics());
    grow(el, f, 300, first);
    expect(el.scrollTop).toBe(3840);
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
