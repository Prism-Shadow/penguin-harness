/**
 * Whether a transcript follows its end, as a pure rule. A reader's move up ends it at once, however
 * small; it is taken from the input itself where there is one, and from the position otherwise.
 * Their own scroll to near the end (80 px) starts it again.
 * Not every move of the position is the reader's. An event for a move this page made says nothing
 * new. Content that gets shorter pulls the view up, and content that grows above it takes it along.
 * Positions at two widths can't be compared. With no input since the view was put at its end
 * (`beforeInput`), or while it settles there (`settling`), a move up is the browser's.
 * And the browser moves the view before it says so: each snap first judges the live position
 * (`observed`). `hold` keeps the view still for a menu that hangs from the text, and leaves the
 * intent alone.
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
  /** A scroll event, from the reader or from a snap. The first one sets where they are. */
  scrolled(m: ScrollMetrics): void;
  /**
   * The live position right before a snap, judged as its scroll event will be. Ignored before the
   * first one: there is nothing to compare it with.
   */
  observed(m: ScrollMetrics): void;
  /**
   * The page has put the view where the text stays in place, or found it there at a new width: the
   * event of that says nothing, and what the reader does next is judged from here.
   */
  placed(m: ScrollMetrics): void;
  /** The button back to the latest message: follows from here on. */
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
      // Fonts, Markdown and the message box settle between two scroll events, and the browser may
      // have held the view to a height nobody saw. Once the reader acts, their position counts.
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
    // Only the way down, and nearer to the end: content that grew above the text takes the view
    // along by whole pixels, so a fraction doesn't count. Nor does a new width, which can bring the
    // end up to a reader who has scrolled away from it, but not over more than a screen.
    const nearer = !regrown || dist <= 1 || dist < prevDist - 1;
    const isWrapping = rewrapped && prevDist <= m.clientHeight;
    if (dist < 80 && m.scrollTop > prev && nearer && !isWrapping) stick = true;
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
      lastWidth = m.clientWidth ?? lastWidth;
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
 * Puts the view at its end and tells the rule in the same moment. The scroll event comes a frame
 * later, and content that has grown meanwhile would make it look like a reader further up.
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
 * Fills the transcript up to a whole pixel of the screen, above its text: the browser scrolls whole
 * pixels, and the end would move by up to one as rows above come in. Not while a reply is written,
 * whose end moves anyway, and not where all of it fits.
 */
export function fillUpToPixel(content: HTMLElement, height: number, view: number): void {
  // A height that is whole already may come with a rounding error.
  const whole = Math.ceil(height * devicePixelRatio - 0.004) / devicePixelRatio;
  const margin = height <= view ? "" : `${+(whole - height).toFixed(4)}px`;
  if (content.style.marginTop !== margin) content.style.marginTop = margin;
}

/**
 * Puts the view at `top` to the fraction: the browser takes the next whole pixel, and what is too
 * far goes above the text. So words come back on the pixels they were left on.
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
 * What a view that follows does when the transcript has changed: judge the live position, then go
 * to the end if it still follows.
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
 * The place after a scroll. In a container of another height the position may be the browser's:
 * `holdPlace` hears of that next.
 */
export function scrolledPlace(el: ScrollContainer, place: Place | null): Place | null {
  if (place === null || el.scrollTop === place.took) return place;
  if (Math.abs(el.clientHeight - (place.bottom - place.top)) > 1) return place;
  return placeOf(el, place);
}

/**
 * How far the top edge went by itself. In a container that moved as a whole the bottom edge went
 * along; the last frames of a notice that goes are small, so more than half of the way counts.
 */
export function edgeShift(now: Edges, before: Edges): number {
  const moved = now.top - before.top;
  const apart = Math.abs(now.bottom - before.bottom - moved);
  return apart <= Math.min(1, Math.abs(moved) / 2) ? 0 : moved;
}

/**
 * Keeps the text where it is on the screen when something above the container takes room or gives
 * it back. One that moved as a whole, or that changed from below, is left alone.
 * `now` is compared with the last frame drawn (`frame` is the one being made): a page can be laid
 * out more than once before the reader sees it. Returns the place to compare the next change with,
 * with what was asked for and not what the browser rounded it to, or the text would creep.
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
