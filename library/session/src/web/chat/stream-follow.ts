/**
 * Follow-decision logic for auto-stick-to-bottom in the message stream (pure logic,
 * unit-testable; issue #75).
 *
 * "Exiting follow" and "resuming follow" are two independent judgments:
 * - Exit: any user intent to scroll up takes effect immediately — detected from the input event
 *   itself for wheel-up / touch-drag-down (even if position doesn't change, e.g. already at the
 *   top), and from a scrollTop regression for scrollbar-drag-up / keyboard. This doesn't rely on
 *   an "80px from bottom" threshold — otherwise a short scroll area with less than 80px of
 *   scrollable slack could never exit, and streaming updates would keep fighting the upward
 *   gesture back and forth.
 * - Resume: only resumes once the user's own scroll down brings the viewport back near the bottom
 *   (within 80px). A scroll event that moved nothing changes nothing: a programmatic snap's own
 *   event arrives a frame later with the position the snap already reported, and the user may
 *   have started scrolling up in between, so reading it as "near the bottom" would undo that
 *   intent and let the next streaming update snap the view back down under the gesture. Nor does
 *   one in which the content grew and the view went down by as much: something above the reader got
 *   its height (a picture), and the browser scrolled after the text. Content shrinking (e.g. a group collapsing) that clamps scrollTop downward while still touching the
 *   bottom (≤1px) doesn't count as scrolling up.
 * - A change of the transcript's width (a side panel or the sidebar dragged, a window resized)
 *   wraps the same text anew. The browser can lay out more than one width before the page hears
 *   of any: a wide one, shorter, pulls the offset down to its own end, and the narrow one that
 *   stays is taller. The offset is then lower and short of the end, and no one scrolled: positions
 *   at two widths are not compared, and a following view goes on following.
 * - The first scroll event has no direction to judge from, so it initializes from position
 *   (≥80px from bottom is treated as being at a historical position, i.e. not following) — this
 *   doesn't depend on the call-ordering guarantee of "must stick to bottom programmatically right
 *   after mount." Programmatic sticks therefore go through stickToBottom, which reports the
 *   landed position synchronously: the snap's own scroll event only arrives at the next
 *   rendering update, and content growing in between (an image decoding, a font swap) would
 *   otherwise make that first event look like a historical position and wrongly exit follow.
 * - Live reading: the browser can move the view before it dispatches the scroll event that
 *   reports the move (a key, the scrollbar, a find or outline jump), so a streaming snap first
 *   judges the live position the way that event will (`observed`, via `followToBottom`) and
 *   never undoes a move it has not been told about yet.
 * - Hold: something anchored to the content can hold the view still — the selection menu hangs
 *   off a point in the stream, and a snap would move that point out from under it. A hold only
 *   defers acting on the intent (`snaps`); it never changes the intent (`stick`), so the user's
 *   own scrolling still exits or resumes follow during a hold, and releasing it lets a view that
 *   was following catch up with whatever arrived meanwhile.
 * - Layout, not the reader: with no input since the view was put at its end (`beforeInput`), a
 *   move up that comes with a change of height is the browser's. In the second after a glide has
 *   landed, and in the few frames after a message or its answer has come in (`settling`), so is one
 *   without: rows are measured around the end then, and the view can stand higher with no height
 *   changed by the time the browser reports the move.
 */
export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  /** Left out where the caller does not know it: the width is then taken as unchanged. */
  clientWidth?: number;
}

export interface StreamFollow {
  /** Whether the user's intent is to follow: auto-stick to bottom on streaming updates. */
  readonly stick: boolean;
  /** Whether a streaming update may snap the view to the bottom right now: following, and not held. */
  readonly snaps: boolean;
  /** Whether the view is held where it is. */
  readonly held: boolean;
  /** Hold the view where it is (true) or release it (false); see the header for what a hold leaves alone. */
  hold(held: boolean): void;
  /** wheel: deltaY < 0 is scroll-up intent, exits follow immediately. */
  wheel(deltaY: number): void;
  touchStart(clientY: number): void;
  /** Touch drag: finger moving down = content scrolling up, exits follow. */
  touchMove(clientY: number): void;
  touchEnd(): void;
  /** scroll event (user scrolling and programmatic stick-to-bottom share this path): moving up exits; moving down to near the bottom resumes; an event that moved nothing changes nothing; the first event initializes from position. */
  scrolled(m: ScrollMetrics): void;
  /**
   * A live reading of the position taken right before a snap, judged as its scroll event will
   * be. With no position reported yet there is nothing to judge it against, and it is ignored:
   * only a real scroll event or a snap may seed the model.
   */
  observed(m: ScrollMetrics): void;
  /** The app moved the view itself to keep what is being read in place (`holdPlace`): its scroll event says nothing about the intent. */
  placed(m: ScrollMetrics): void;
  /** Explicit re-entry (the back-to-bottom button): resumes follow immediately — the caller scrolls to the bottom right after, and the resulting scroll event sees a bottom position, keeping it stuck. */
  resume(): void;
}

export function createStreamFollow(
  beforeInput?: () => boolean,
  settling?: () => boolean,
): StreamFollow {
  let stick = true;
  let held = false;
  let lastTop: number | null = null;
  let lastHeight = 0;
  let lastWidth: number | undefined;
  let lastDist = 0;
  let lastContentHeight = 0;
  let touchY: number | null = null;
  const scrolled = (m: ScrollMetrics) => {
    const dist = m.scrollHeight - m.scrollTop - m.clientHeight;
    const prev = lastTop;
    const prevHeight = lastHeight;
    const prevDist = lastDist;
    const regrown = lastContentHeight !== m.scrollHeight;
    const resized = prevHeight !== m.clientHeight || regrown;
    const rewrapped =
      m.clientWidth !== undefined && lastWidth !== undefined && m.clientWidth !== lastWidth;
    lastWidth = m.clientWidth ?? lastWidth;
    lastContentHeight = m.scrollHeight;
    lastTop = m.scrollTop;
    lastHeight = m.clientHeight;
    lastDist = dist;
    if (prev === null) {
      if (!beforeInput?.()) stick = dist < 80;
      return;
    }
    if (m.scrollTop < prev && dist > 1) {
      if (rewrapped) return;
      // During initial layout, fonts, the composer and Markdown may all reflow
      // between scroll events. The browser can clamp against an intermediate
      // height we never observed. Once the reader acts, respect their position.
      if (stick && !held && (settling?.() || (resized && beforeInput?.()))) return;
      // Viewport growth while following at bottom clamps scrollTop down with the same bottom edge;
      // same-frame content growth can still leave dist > 1 even though the user did not scroll up.
      const viewportClamp =
        stick &&
        prevDist <= 1 &&
        m.clientHeight > prevHeight &&
        Math.abs(m.scrollTop + m.clientHeight - (prev + prevHeight)) <= 1;
      if (!viewportClamp) stick = false;
      return;
    }
    // Only the way down: a lower position at the end is the browser's, for a transcript with less to scroll.
    // So is one no nearer to the end, with content that grew above the text. The browser follows the
    // text by whole pixels, so it may come nearer by a fraction of one.
    const nearer = !regrown || dist <= 1 || dist < prevDist - 1;
    if (dist < 80 && m.scrollTop > prev && nearer) stick = true;
  };
  return {
    get stick() {
      return stick;
    },
    get held() {
      return held;
    },
    get snaps() {
      return stick && !held;
    },
    hold(next) {
      held = next;
    },
    wheel(deltaY) {
      if (deltaY < 0) stick = false;
    },
    touchStart(clientY) {
      touchY = clientY;
    },
    touchMove(clientY) {
      if (touchY !== null && clientY > touchY) stick = false;
      touchY = clientY;
    },
    touchEnd() {
      touchY = null;
    },
    scrolled,
    observed(m) {
      if (lastTop !== null) scrolled(m);
    },
    placed(m) {
      if (lastTop === null) return;
      lastTop = m.scrollTop;
      lastHeight = m.clientHeight;
      lastDist = m.scrollHeight - m.scrollTop - m.clientHeight;
      lastContentHeight = m.scrollHeight;
    },
    resume() {
      stick = true;
      // Forget the last position: the caller jumps to the bottom right after, and that large
      // downward scroll must not be judged against a stale historical scrollTop.
      lastTop = null;
    },
  };
}

/** Minimal mutable view of a scroll container (structurally satisfied by HTMLElement; fakeable in unit tests). */
export interface ScrollContainer {
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly clientWidth?: number;
}

/**
 * Programmatic stick-to-bottom: snap the container to its bottom AND synchronously report the
 * landed position to the follow model. The report is the point (the fix for entering a
 * conversation occasionally not landing at the bottom): the browser dispatches the snap's
 * scroll event asynchronously at the next rendering update, and late content growth (an image
 * finishing decode, a font swap, a code block settling) can land in between. That event then
 * reads a live position ≥80px above the new bottom with an unchanged scrollTop, and — as the
 * first scrolled() call — the position initialization would misread it as the user parked at a
 * historical position and exit follow; every later re-snap is gated on `stick`, so the view
 * stayed off-bottom until manual scrolling. Reporting synchronously seeds the model with the
 * snap itself, so the delayed event goes down the ordinary no-regression path and follow
 * survives (growth with an unchanged scrollTop never exits).
 */
export function stickToBottom(el: ScrollContainer, follow: StreamFollow): void {
  const scrollHeight = el.scrollHeight;
  const clientHeight = el.clientHeight;
  el.scrollTop = scrollHeight; // The browser clamps to the real bottom; read back the clamped value below.
  follow.scrolled({
    scrollTop: el.scrollTop,
    scrollHeight,
    clientHeight,
    clientWidth: el.clientWidth,
  });
}

/**
 * Fills a transcript's height up to a whole pixel of the screen, above its text. The rows' heights
 * have fractions and the browser scrolls whole pixels, so the end would stand up to one elsewhere each time
 * rows above it come in. Not for a reply being written: its end moves anyway, and each step would
 * lay the whole transcript out once more. And not for one that fits its `view`, which stands at the
 * top: it would move a little by whether its text changed its height after the first drawing.
 */
export function fillUpToPixel(content: HTMLElement, height: number, view: number): void {
  // A height that is whole already may come with a rounding error.
  const whole = Math.ceil(height * devicePixelRatio - 0.004) / devicePixelRatio;
  const margin = height <= view ? "" : `${+(whole - height).toFixed(4)}px`;
  if (content.style.marginTop !== margin) content.style.marginTop = margin;
}

/**
 * Puts a view at `top`, a place read from the layout, to the fraction. The browser takes whole pixels
 * of the screen, so it gets the next one, and what that is too far goes above the text: words come
 * back on the pixels they were left on. A transcript left with a filled height is drawn anew without.
 */
export function scrollToFraction(el: ScrollContainer, content: HTMLElement, top: number): void {
  // A place that is whole already may come with a rounding error.
  const whole = Math.ceil(top * devicePixelRatio - 0.004) / devicePixelRatio;
  const margin = (parseFloat(content.style.marginTop) || 0) + whole - top;
  // Two fractions can make more than a pixel, which the browser can scroll.
  const over = Math.floor(margin * devicePixelRatio + 0.004) / devicePixelRatio;
  content.style.marginTop = `${+Math.max(0, margin - over).toFixed(4)}px`;
  el.scrollTop = whole - over;
}

/**
 * The snap a following view takes when the transcript grows or resizes (a stream commit, a
 * resize, the selection menu letting go): the live position is judged first (`observed`), so a
 * move the browser has made but not reported yet exits follow instead of being undone, and the
 * view snaps only if it still follows after that.
 */
export function followToBottom(el: ScrollContainer, follow: StreamFollow): void {
  if (!follow.snaps) return;
  const m = metricsOf(el);
  follow.observed(m);
  if (!follow.snaps) return;
  // Asked for each time: the two heights are rounded and the end is not, so they can't tell a view at
  // its end from one that is a device pixel short of it.
  el.scrollTop = m.scrollHeight;
  follow.scrolled({ ...m, scrollTop: el.scrollTop });
}

/** A scroll container's edges in the window. */
export interface Edges {
  top: number;
  bottom: number;
}

/** Where a scroll container stood, the position asked of it there, and the one it took. */
export interface Place extends Edges {
  asked: number;
  took: number;
  /** Where it stood in the frame drawn before `frame`, and how far the text was moved since. */
  drawn?: Edges & { frame: number; held: number };
}

export function placeOf(el: ScrollContainer, { top, bottom }: Edges): Place {
  return { top, bottom, asked: el.scrollTop, took: el.scrollTop };
}

/**
 * The place once the view has scrolled: it goes along, or a change that comes later would take the
 * reader back to where they were at the last one. A position in a container of another height than
 * the place's may be the browser's, which pulls it to a nearer end: `holdPlace` hears of that next.
 */
export function scrolledPlace(el: ScrollContainer, place: Place | null): Place | null {
  if (place === null || el.scrollTop === place.took) return place;
  if (Math.abs(el.clientHeight - (place.bottom - place.top)) > 1) return place;
  return placeOf(el, place);
}

/**
 * How far a container's top edge went by itself. One that moved as a whole takes its text along: its
 * bottom edge went the same way, but for a rounding. A notice that goes takes less than that in each
 * of its last frames, so there the bottom edge must have gone along by more than half.
 */
export function edgeShift(now: Edges, before: Edges): number {
  const moved = now.top - before.top;
  const apart = Math.abs(now.bottom - before.bottom - moved);
  return apart <= Math.min(1, Math.abs(moved) / 2) ? 0 : moved;
}

/**
 * Keeps what is being read where it is on the screen when something above the container takes room
 * or gives it back (a notice across the top of the page, the find bar's line in the header): its
 * top edge moves then, by more than its bottom edge does. A container that moved as a whole, or
 * that something below it made taller or shorter, is left alone, and so is its position. Near the
 * top of a transcript, and in one too short to scroll, there is less to scroll than the edge moved;
 * the rest moves with the edge.
 *
 * The page may be laid out more than once before a frame is drawn: a dock below gives its room up
 * to the header's new line, hears of that line, and takes it back. What the reader saw is the last
 * frame drawn, so `now` is compared with that (`frame` is the one being made; left out, it is
 * another one each time), and not with a layout nobody saw.
 *
 * Returns the place to compare the next change with. The browser rounds a position to device
 * pixels, so a height that closes over many frames goes on from what was asked, not from what the
 * container took; otherwise the text would creep. It also pulls the position back to the new end
 * before anyone hears of the change, when the container grew by more than there was left below: that
 * is not the reader's position either.
 */
export function holdPlace(
  el: ScrollContainer,
  follow: StreamFollow,
  now: Edges,
  before: Place | null,
  frame = Number.NaN,
): Place {
  if (before === null) return placeOf(el, now);
  const drawn =
    before.drawn?.frame === frame
      ? before.drawn
      : { top: before.top, bottom: before.bottom, frame, held: 0 };
  const left = edgeShift(now, drawn) - drawn.held;
  if (left === 0) return { ...placeOf(el, now), drawn };
  const end = el.scrollHeight - el.clientHeight;
  const pulledBack = before.took > end && el.scrollTop >= end - 1;
  const from = el.scrollTop === before.took || pulledBack ? before.asked : el.scrollTop;
  const asked = Math.max(0, from + left);
  el.scrollTop = asked;
  follow.placed(metricsOf(el));
  const held = drawn.held + asked - from;
  return {
    top: now.top,
    bottom: now.bottom,
    asked,
    took: el.scrollTop,
    drawn: { ...drawn, held },
  };
}

export function metricsOf(el: ScrollContainer): ScrollMetrics {
  return {
    scrollTop: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    clientWidth: el.clientWidth,
  };
}
