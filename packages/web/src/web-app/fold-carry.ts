/**
 * Carries what a page shows from where it stood to where it stands, while the sidebar folds.
 *
 * The page takes its final width in the fold's first frame, so a long transcript is laid out once.
 * Whatever that puts somewhere else would jump there: a column, the buttons at a row's end, the
 * second card of a row. `snapshot` reads where every part on screen stands, `carry` compares after
 * the commit and gives each part that stands elsewhere the way back as a `translate`, on the fold's
 * own timing. It starts at the page and stops at every box that is as large as it was, so a part
 * moves with the box it is in and only what moved differently is animated.
 *
 * A box one sees (a border, a fill) whose width changed keeps its old width too, and grows or
 * shrinks to the new one: a message box beside a dock, the cards of a row. What it holds is laid
 * out with it, so only small boxes do that, and none in a transcript.
 */

/** Where a part stood: its box and, for a part that holds text, where the text begins. */
interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
  text: number | null;
  /** A scroller that reached back for a fold now turned back: it is not where it stands. */
  reached: boolean;
}
export type Snapshot = Map<HTMLElement, Place>;
const PAGE = '[data-slot="page-bar-content"], [data-shell-notices]';
/** What finds its place by itself: by the fold's rules (window-chrome.css), or by measuring. */
const OWN =
  '[data-top-row] > :first-child, [data-fullscreen] [data-slot="dock-header"], [data-slot="floating-ball-wrapper"]';
const TRANSCRIPT = '[data-slot="message-scroller-content"]';
/** Boxes that place themselves by measuring the page, some frames late; what holds one is not moved. */
const PLACED = '[data-pane="right"], [data-fullscreen="full"] > *';
const LATE_FRAMES = 6;
/** What draws itself anew for every width it is given, however few elements it holds. */
const DRAWN = "iframe, canvas, .recharts-wrapper";
/** The most elements a box may hold to be laid out on every frame. */
const SMALL = 400;
/** How many boxes deep the ones that keep their old width may stand. */
const ROUNDS = 3;
const STILL = 0.5;

const ownText = (el: Element) =>
  [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim());

function placeOf(el: HTMLElement): Place {
  const { left, top, width, height } = el.getBoundingClientRect();
  let text = null;
  if (ownText(el)) {
    const range = document.createRange();
    range.selectNodeContents(el);
    text = range.getBoundingClientRect().left;
  }
  return { x: left, y: top, width, height, text, reached: el.hasAttribute("data-fold-reach") };
}

/** The children to look at; an icon is one part, not its paths. */
function* partsOf(el: HTMLElement): Generator<HTMLElement> {
  if (el instanceof HTMLElement)
    for (const child of el.children)
      if (child instanceof HTMLElement || child instanceof SVGSVGElement)
        if (!child.matches(OWN)) yield child as HTMLElement;
}

/** Where every part of the pages on screen stands, in tree order. */
export function snapshot(shell: HTMLElement): Snapshot {
  const places: Snapshot = new Map();
  const read = (el: HTMLElement) => {
    const at = placeOf(el);
    if (at.width > 0 || at.height > 0) {
      if (at.x > innerWidth || at.y > innerHeight || at.x + at.width < 0 || at.y + at.height < 0)
        return;
    } else if (getComputedStyle(el).display !== "contents") return;
    places.set(el, at);
    for (const part of partsOf(el)) read(part);
  };
  for (const page of shell.querySelectorAll<HTMLElement>(PAGE))
    if (page.checkVisibility({ visibilityProperty: true })) read(page);
  return places;
}

interface Move {
  el: HTMLElement;
  x: number;
  y: number;
}
interface Resize {
  el: HTMLElement;
  from: number;
  to: number;
}

const painted = (style: CSSStyleDeclaration) =>
  !/(, 0|\/ 0)\)$/.test(style.backgroundColor) ||
  style.boxShadow !== "none" ||
  [style.borderTopWidth, style.borderBottomWidth, style.borderLeftWidth].some((w) => w !== "0px");

/**
 * What puts everything in `roots` back where it stood in `before`: the parts to move, each on top
 * of its parent's move, the boxes to give their old width (those in `resized` have it already),
 * and the scrollers a moved part would be cut by.
 */
function compare(before: Snapshot, roots: HTMLElement[], resized: ReadonlySet<HTMLElement>) {
  const moves: Move[] = [];
  const resizes: Resize[] = [];
  const cutters: HTMLElement[] = [];
  const holding = new Set<Element>();
  const hold = (el: Element) => {
    for (let at: Element | null = el; at !== null && !holding.has(at); at = at.parentElement)
      holding.add(at);
  };
  for (const el of before.keys()) if (el.matches(PLACED) && !roots.includes(el)) hold(el);
  for (const root of roots) for (const el of root.querySelectorAll(OWN)) hold(el);
  // Where the page starts, as it was and as it is. A box that starts there is the page's frame (its
  // scroller, a row's ground): it stays, so its scrollbar does, and what is in it is carried.
  let [startWas, startNow] = [NaN, NaN];
  const visit = (el: HTMLElement, x: number, y: number, live: boolean) => {
    const was = before.get(el);
    if (was === undefined || !el.isConnected) return;
    const now = placeOf(el);
    const wider = Math.abs(now.width - was.width) >= STILL;
    let dx = was.x - now.x - x;
    let dy = was.y - now.y - y;
    let inside = wider || resized.has(el) || Math.abs(now.height - was.height) >= STILL;
    const frame =
      was.text === null && Math.abs(was.x - startWas) < 1 && Math.abs(now.x - startNow) < 1;
    if (was.reached || (wider && frame)) {
      if (startWas < startNow && getComputedStyle(el).overflowX !== "visible") cutters.push(el);
      [dx, dy, inside] = [0, 0, true];
    } else if (holding.has(el) || (now.width === 0 && now.height === 0)) {
      [dx, dy, inside] = [0, 0, true];
    } else if (wider && !resized.has(el)) {
      const style = getComputedStyle(el);
      const clips = style.overflowX !== "visible";
      if (
        live &&
        !el.matches(DRAWN) &&
        (clips || painted(style) || style.display === "table") &&
        el.getElementsByTagName("*").length <= SMALL &&
        el.querySelector(DRAWN) === null
      ) {
        resizes.push({ el, from: was.width, to: now.width });
        inside = false;
      } else if (was.text !== null && now.text !== null) {
        dx = was.text - now.text - x;
        inside = false;
      }
    }
    if (Math.abs(dx) < STILL && Math.abs(dy) < STILL) [dx, dy] = [0, 0];
    else moves.push({ el, x: dx, y: dy });
    if (inside)
      for (const part of partsOf(el)) visit(part, x + dx, y + dy, live && !el.matches(TRANSCRIPT));
  };
  for (const root of roots) {
    if (root.matches(PAGE))
      [startWas, startNow] = [before.get(root)!.x, root.getBoundingClientRect().x];
    visit(root, 0, 0, true);
  }
  return { moves, resizes, cutters };
}

/** The card's fold while it runs: from where to where, and where it stands now (1 open, 0 folded). */
export interface Edge {
  animation: Animation;
  from: number;
  to: number;
  now: number;
}

/** Null once the card has arrived, and in a theme or a system without motion. */
export function edgeOf(card: HTMLElement): Edge | null {
  const animation = card
    .getAnimations?.()
    .find((running) => (running as Partial<CSSTransition>).transitionProperty === "--fold");
  const effect = animation?.effect as KeyframeEffect | null | undefined;
  if (animation === undefined || !effect) return null;
  const [from, to] = effect.getKeyframes().map((frame) => Number(frame["--fold"]));
  if (from === undefined || to === undefined) return null;
  const now = from + (to - from) * (effect.getComputedTiming().progress ?? 1);
  return Math.abs(now - to) < 0.001 ? null : { animation, from, to, now };
}

/** A part on its way: `at` is how it is drawn with the card's edge at a given `--fold`. */
interface Part {
  el: HTMLElement;
  at: (fold: number) => Record<string, string>;
  running: Animation;
}

/** Moves a part with the card's edge, on the edge's own curve and clock. */
function run(el: HTMLElement, at: Part["at"], edge: Edge): Part {
  const { duration, easing } = edge.animation.effect!.getTiming();
  const running = el.animate([at(edge.from), at(edge.to)], { id: "fold", duration, easing });
  // Started when the edge was, so the two never part, whenever this one gets to run.
  if (edge.animation.startTime === null) running.currentTime = edge.animation.currentTime;
  else running.startTime = edge.animation.startTime;
  return { el, at, running };
}

/** What `carry` has under way. */
export interface Carried {
  /** The card has turned back: every part turns with it, in the page as it is laid out now. */
  turn(edge: Edge): void;
  /** Lets go of every part. */
  end(): void;
}

/**
 * Moves everything in `before` from where it stood to where it stands now, with the card's running
 * fold. Called once the page has its new width, in the same frame.
 */
export function carry(before: Snapshot, edge: Edge): Carried {
  const { to: rest, now } = edge;
  let parts: Part[] = [];
  const reaching = new Set<HTMLElement>();
  /** How far off a part is with the edge at `fold`, if it is `off` now. */
  const aside = (off: number, fold: number) => (off * (fold - rest)) / (now - rest);
  const apply = (roots: HTMLElement[]) => {
    const resized = new Set<HTMLElement>();
    let found = compare(before, roots, resized);
    // Again after each round: a box inside may have a width of its own, which has changed too.
    for (let round = 0; found.resizes.length > 0 && round < ROUNDS; round++) {
      const ends = found.resizes.map(({ el }) => getComputedStyle(el).marginInlineEnd);
      found.resizes.forEach(({ el, from, to }, i) => {
        // Its place in the layout stays the final one: what the box lacks or has over is margin.
        const at = (fold: number) => {
          const off = aside(from - to, fold);
          const width = `${to + off}px`;
          return {
            minWidth: width,
            maxWidth: width,
            marginInlineEnd: `calc(${ends[i]} - ${off}px)`,
          };
        };
        parts.push(run(el, at, edge));
        resized.add(el);
      });
      found = compare(before, roots, resized);
    }
    const insets = found.cutters.map((el) => getComputedStyle(el).paddingInlineStart);
    const own = found.moves.map(({ el }) => getComputedStyle(el).translate);
    found.moves.forEach(({ el, x, y }, i) => {
      const [ownX = "0px", ownY = "0px"] = own[i] === "none" ? [] : own[i]!.split(" ");
      const at = (fold: number) => ({
        translate: `calc(${ownX} + ${aside(x, fold)}px) calc(${ownY} + ${aside(y, fold)}px)`,
      });
      parts.push(run(el, at, edge));
    });
    found.cutters.forEach((el, i) => {
      el.style.setProperty("--fold-inset", insets[i]!);
      el.setAttribute("data-fold-reach", "");
      reaching.add(el);
    });
    return found.moves.length + resized.size > 0;
  };
  const roots = [...before.keys()].filter((el) => !before.has(el.parentElement!));
  // After every other observer's turn in this frame: a dock that takes its width by measuring the
  // page has it by then.
  const settled = new ResizeObserver(() => {
    settled.disconnect();
    apply(roots);
  });
  for (const root of roots.slice(0, 1)) settled.observe(root);

  let late = [...before.keys()].filter((el) => el.matches(PLACED));
  let frames = LATE_FRAMES;
  let waiting = 0;
  const wait = () => {
    late = late.filter((el) => !apply([el]));
    if (late.length > 0 && frames-- > 0) waiting = requestAnimationFrame(wait);
  };
  if (late.length > 0) waiting = requestAnimationFrame(wait);
  const stop = () => {
    settled.disconnect();
    cancelAnimationFrame(waiting);
  };

  return {
    turn(back) {
      stop();
      const turned = parts.map(({ el, at }) => run(el, at, back));
      for (const { running } of parts) running.cancel();
      parts = turned;
    },
    end() {
      stop();
      for (const { running } of parts) running.cancel();
      for (const el of reaching) {
        el.removeAttribute("data-fold-reach");
        el.style.removeProperty("--fold-inset");
      }
    },
  };
}
