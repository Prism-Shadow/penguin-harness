/**
 * The page's side of the sidebar's fold. The fold is one number, `--fold` (window-chrome.css: 1
 * open, 0 folded), which moves the content card's edge over the sidebar's labels. Two things keep
 * its frames short, whatever is on the page:
 *
 * - The press is answered by the card and the sidebar alone: the frame it lands in sets the state
 *   those two follow, and nothing of the page. The page over the card takes its final width in the
 *   next frame, in one go, so a long transcript is laid out once, and not on the frame that answers.
 * - Its columns are then carried from where they stood to where they stand now with a `translate`
 *   on the card's own curve and clock, which the compositor plays: no frame of it restyles, lays out
 *   or paints the page. What the page keeps at its end (a scrollbar, a dock, the dock's
 *   floating button) is no column and stays. A fold turned back halfway starts from where the
 *   columns stand on screen.
 */
import { useLayoutEffect, useRef } from "react";
import { useSidebar } from "@prismshadow/penguin-kit";

const PAGE = '[data-slot="page-bar"]';
const PAGE_CONTENT = ':scope > [data-slot="page-bar-content"]';
/** What stands on the page's start edge or in its middle, and so moves as that edge does. */
const COLUMN =
  '[data-fold-column], [data-slot="page-frame-content"], [data-slot="message-scroller-content"]';
/** What a dock grown over the page places where it measured itself to be: some frames late. */
const LATE = '[data-pane="right"], [data-fullscreen]';
const LATE_FRAMES = 6;
/** A bottom dock's buttons stand at its end, which is still, so they take its shift back. */
const DOCK_ACTIONS = ".pk-dock[data-side=bottom] .pk-dock-actions";

interface Stood {
  column: HTMLElement;
  left: number;
}

const leftOf = (el: HTMLElement) => el.getBoundingClientRect().left;
const shown = (el: HTMLElement) => el.checkVisibility?.({ visibilityProperty: true }) !== false;
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The card's fold while it runs: from where to where, and where it stands now (1 open, 0 folded). */
interface Edge {
  animation: Animation;
  from: number;
  to: number;
  now: number;
}

function edgeOf(card: HTMLElement): Edge | null {
  const animation = card
    .getAnimations?.()
    .find((running) => (running as Partial<CSSTransition>).transitionProperty === "--fold");
  const effect = animation?.effect as KeyframeEffect | null | undefined;
  if (animation === undefined || !effect) return null;
  const [from, to] = effect.getKeyframes().map((frame) => Number(frame["--fold"]));
  if (from === undefined || to === undefined) return null;
  const now = from + (to - from) * (effect.getComputedTiming().progress ?? 1);
  return { animation, from, to, now };
}

/** A column on its way: `perFold` px aside for each part of the fold still between it and `rest`. */
interface Glide {
  el: HTMLElement;
  perFold: number;
  rest: number;
  running: Animation;
}

/** Moves an element with the card's edge, on the edge's own curve and clock. */
function glide(el: HTMLElement, perFold: number, rest: number, edge: Edge): Glide {
  const { duration, easing } = edge.animation.effect!.getTiming();
  const aside = (fold: number) => `${perFold * (fold - rest)}px`;
  const running = el.animate(
    { translate: [aside(edge.from), aside(edge.to)] },
    { duration, easing },
  );
  // Started when the edge was, so the two never part, whenever this one gets to run.
  if (edge.animation.startTime === null) running.currentTime = edge.animation.currentTime;
  else running.startTime = edge.animation.startTime;
  return { el, perFold, rest, running };
}

/** The columns the fold carries: each page's outermost ones, or the whole page if it has none. */
function columnsIn(shell: HTMLElement): HTMLElement[] {
  return [...shell.querySelectorAll<HTMLElement>(PAGE)].filter(shown).flatMap((page) => {
    const columns = [...page.querySelectorAll<HTMLElement>(COLUMN)].filter(
      (el) => shown(el) && !el.parentElement?.closest(COLUMN),
    );
    if (columns.length > 0) return columns;
    const content = page.querySelector<HTMLElement>(PAGE_CONTENT);
    return content === null ? [] : [content];
  });
}

/** The page's scrollers, which would cut these columns at its start edge, with their own insets. */
function cutters(columns: HTMLElement[]): { el: HTMLElement; inset: string }[] {
  const found = new Map<HTMLElement, string>();
  for (const column of columns) {
    for (let el = column.parentElement; el !== null && !el.matches(PAGE); el = el.parentElement) {
      if (found.has(el)) break;
      const style = getComputedStyle(el);
      if (
        style.overflowX === "auto" ||
        style.overflowX === "hidden" ||
        style.overflowX === "scroll"
      )
        found.set(el, style.paddingInlineStart);
    }
  }
  return [...found].map(([el, inset]) => ({ el, inset }));
}

/** One shell's fold. `turn` starts it, or turns a running one back. */
class Fold {
  private moving: HTMLElement[] = [];
  private glides: Glide[] = [];
  private reaching: HTMLElement[] = [];
  private frame = 0;
  /** Counts the turns, so what an earlier one still waits for is known to be over. */
  private turns = 0;

  constructor(
    private readonly shell: HTMLElement,
    private readonly card: HTMLElement,
    private folded: boolean,
    private alone: boolean,
  ) {
    this.place();
  }

  /** A full page stands beside neither the sidebar nor its rail. */
  setAlone(alone: boolean): void {
    this.alone = alone;
    this.place();
  }

  /** Puts the page beside the sidebar or its rail, at its final width. */
  private place(): void {
    if (this.alone) this.shell.removeAttribute("data-page-beside");
    else this.shell.setAttribute("data-page-beside", this.folded ? "rail" : "sidebar");
  }

  /** The state has turned (`data-sidebar`), and the card and the sidebar with it: the page is next. */
  turn(folded: boolean): void {
    const turn = ++this.turns;
    this.folded = folded;
    cancelAnimationFrame(this.frame);
    if (reducedMotion()) {
      this.rest();
      this.place();
      return;
    }
    if (!this.shell.hasAttribute("data-folding")) this.shell.setAttribute("data-folding", "");
    // The first callback runs in the frame that answers the press, the second in the next.
    this.frame = requestAnimationFrame(() => {
      // Turned back before the card had left: there is no edge to go with, so the page is there.
      if (this.glides.length > 0 && !this.turnBack()) this.follow(turn);
      else this.frame = requestAnimationFrame(() => this.follow(turn));
    });
  }

  /** Turned back halfway, the columns turn with the edge, still in the page as it was laid out. */
  private turnBack(): boolean {
    const edge = edgeOf(this.card);
    if (edge === null) return false;
    const turned = this.glides.map(({ el, perFold, rest }) => glide(el, perFold, rest, edge));
    for (const { running } of this.glides) running.cancel();
    this.glides = turned;
    return true;
  }

  /** The page's turn: its final width, and its columns on their way there. */
  private follow(turn: number): void {
    const edge = edgeOf(this.card);
    // A theme without motion has nothing running: everything is where it belongs already.
    if (edge === null || Math.abs(edge.now - edge.to) < 0.001) {
      this.rest();
      this.place();
      return;
    }
    // Every read before the first write, so the page is laid out once more and no oftener.
    const stood = columnsIn(this.shell).map((column) => ({ column, left: leftOf(column) }));
    this.release();
    this.shell.setAttribute("data-folding", "page");
    this.place();
    const late = stood.filter(({ column }) => column.closest(LATE) !== null);
    this.carry(
      stood.filter((move) => !late.includes(move)),
      edge,
    );
    if (late.length > 0) this.await(late, turn, LATE_FRAMES);
    void edge.animation.finished.then(
      () => this.turns === turn && this.rest(),
      // Cancelled: turned back, or the card is gone. What did that has seen to the rest.
      () => undefined,
    );
  }

  /** Carries these columns as soon as they stand elsewhere, if they do within these frames. */
  private await(stood: Stood[], turn: number, frames: number): void {
    requestAnimationFrame(() => {
      const edge = edgeOf(this.card);
      if (this.turns !== turn || frames === 0 || edge === null) return;
      const placed = stood.filter(({ column, left }) => Math.abs(left - leftOf(column)) >= 0.5);
      this.carry(placed, edge);
      const rest = stood.filter((move) => !placed.includes(move));
      if (rest.length > 0) this.await(rest, turn, frames - 1);
    });
  }

  /** Lets these columns move with the edge from where they stood to where they stand now. */
  private carry(stood: Stood[], edge: Edge): void {
    const moves = stood
      .map(({ column, left }) => ({ column, by: left - leftOf(column) }))
      .filter(({ by }) => Math.abs(by) >= 0.5);
    const reaching = this.folded ? [] : cutters(moves.map(({ column }) => column));
    for (const { el, inset } of reaching) {
      el.style.setProperty("--fold-inset", inset);
      el.setAttribute("data-fold-reach", "");
      this.reaching.push(el);
    }
    const ahead = edge.now - edge.to;
    if (Math.abs(ahead) < 0.001) return;
    for (const { column, by } of moves) {
      column.setAttribute("data-fold-moving", "");
      this.moving.push(column);
      this.glides.push(glide(column, by / ahead, edge.to, edge));
      for (const actions of column.querySelectorAll<HTMLElement>(DOCK_ACTIONS))
        this.glides.push(glide(actions, -by / ahead, edge.to, edge));
    }
  }

  /** Lets go of the columns. */
  private release(): void {
    for (const { running } of this.glides) running.cancel();
    this.glides = [];
    for (const el of this.moving) el.removeAttribute("data-fold-moving");
    this.moving = [];
    for (const el of this.reaching) {
      el.removeAttribute("data-fold-reach");
      el.style.removeProperty("--fold-inset");
    }
    this.reaching = [];
  }

  /** Everything is where it belongs. */
  private rest(): void {
    this.shell.removeAttribute("data-folding");
    this.release();
  }

  /** The card is gone, and the fold with it. */
  end(): void {
    this.turns++;
    cancelAnimationFrame(this.frame);
    this.rest();
  }
}

/**
 * The content card's surface: the page is laid over it, so its edges move without the page's.
 * `alone`: a full page, with no sidebar beside it.
 */
export function ShellCard({ recessed, alone }: { recessed: boolean; alone: boolean }) {
  const folded = useSidebar().state === "collapsed";
  const ref = useRef<HTMLDivElement>(null);
  const fold = useRef<Fold | null>(null);
  const was = useRef({ folded, alone });
  useLayoutEffect(() => {
    const card = ref.current;
    const shell = card?.closest<HTMLElement>('[data-slot="app-shell"]') ?? null;
    if (card === null || shell === null) return;
    const own = (fold.current = new Fold(shell, card, was.current.folded, was.current.alone));
    return () => {
      own.end();
      fold.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    const before = was.current;
    was.current = { folded, alone };
    if (before.alone !== alone) fold.current?.setAlone(alone);
    if (before.folded !== folded) fold.current?.turn(folded);
  }, [folded, alone]);
  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-slot="shell-card"
      data-recessed={recessed ? "" : undefined}
      className="shell-card rounded-xl bg-background shadow-sheet ring-1 ring-edge-soft"
    />
  );
}
