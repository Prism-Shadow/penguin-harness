/**
 * The page's side of the sidebar's fold. The fold is one number, `--fold` (window-chrome.css: 1
 * open, 0 hidden), which moves the content card's start edge over the sidebar. Two things keep
 * its frames short, whatever is on the page:
 *
 * - The press is answered by the card and the sidebar alone: the frame it lands in sets the state
 *   those two follow, and nothing of the page. The page over the card takes its final width in the
 *   next frame, in one go, so a long transcript is laid out once, and not on the frame that answers.
 * - What that puts elsewhere is then carried from where it stood (fold-carry.ts), with a
 *   `translate` on the card's own curve and clock, which the compositor plays. A page that gets its
 *   frame only when the card is nearly there goes the same way on a clock of its own. A fold turned
 *   back halfway starts from where everything stands on screen.
 */
import { useLayoutEffect, useRef } from "react";
import { useSidebar } from "@prismshadow/penguin-kit";
import { carry, holdReading, snapshot, type Carried, type Snapshot } from "./fold-carry";
import { begunNow, edgeNow, edgeOf, type Edge } from "./fold-edge";
import { runParts } from "./fold-parts";

/** With less than this part of the edge's way left, the page takes its own time. */
const LATE = 0.5;
/** The top row's button that shows and hides the sidebar. */
const TOGGLE = ".shell-nav-line [data-sidebar-toggle]";

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** One shell's fold. `turn` starts it, or turns a running one back. */
class Fold {
  private edge: Edge | null = null;
  private parts: Animation[] = [];
  private carried: Carried | null = null;
  /** The page came late and is on a clock of its own. */
  private late = false;
  /** The page stands, and the fold is let go of in a moment. */
  private arrived = false;
  /** Where everything on the page stood when the press was answered. */
  private before: Snapshot | null = null;
  /** How wide the window was then. */
  private beforeWidth = 0;
  private frame = 0;
  private task = 0;
  /** What had the focus in the sidebar before it was hidden. */
  private left: HTMLElement | null = null;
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

  /** A full page has no sidebar beside it, shown or hidden. */
  setAlone(alone: boolean): void {
    this.alone = alone;
    this.place();
  }

  /** Puts the page beside the sidebar or at the window's edge, at its final width. */
  private place(): void {
    if (this.alone) this.shell.removeAttribute("data-page-beside");
    else this.shell.setAttribute("data-page-beside", this.folded ? "window" : "sidebar");
  }

  /** The state has turned (`data-sidebar`), and the card and the sidebar with it: the page is next. */
  turn(folded: boolean): void {
    const turn = ++this.turns;
    this.stop();
    // Before any style is read: what holds the page's parts still would put a dock that comes back
    // with this turn in its place at once.
    if (this.arrived) this.rest();
    this.folded = folded;
    // At once with the page that brings the sidebar back (app-layout.tsx), too.
    const atOnce = this.shell.hasAttribute("data-column-at-once");
    if (atOnce || reducedMotion()) {
      this.rest();
      const hold = atOnce ? null : holdReading(this.shell, (el) => el.checkVisibility());
      this.place();
      hold?.();
      return;
    }
    this.shell.setAttribute("data-folding", "");
    const edge = (this.edge = edgeOf(this.card));
    const before = this.parts;
    this.parts = edge === null ? [] : runParts(this.shell, this.card, edge);
    for (const part of before) part.cancel();
    if (edge !== null && !this.late) this.carried?.turn(edge);
    // The first callback runs in the frame that answers the press, the second in the next. The page
    // is read in between, once that frame is drawn; one that is moving is read where it has come to.
    this.frame = requestAnimationFrame(() => {
      this.frame = requestAnimationFrame(() => this.follow(turn));
      if (this.carried === null && edge !== null)
        this.task = window.setTimeout(() => {
          this.before = snapshot(this.shell);
          this.beforeWidth = window.innerWidth;
        });
    });
  }

  /** The page's turn: its final width, and what it shows on its way there. */
  private follow(turn: number): void {
    clearTimeout(this.task);
    // Nothing is read here before the page is turned, so its style is worked out once. But for a
    // window that was dragged on since: what that step moved is not the fold's to carry.
    if (this.beforeWidth !== window.innerWidth) this.before = null;
    const edge = this.edge;
    if (edge === null) {
      this.rest();
      this.place();
      return;
    }
    const before = this.before ?? snapshot(this.shell);
    this.before = null;
    this.carried?.end();
    this.shell.setAttribute("data-page-folding", "");
    this.place();
    const now = edgeNow(edge);
    const onTime = now !== null && (now.now - now.to) / (now.from - now.to) >= LATE;
    this.late = !onTime;
    const way = onTime ? now : begunNow(edge);
    this.carried = carry(before, way);
    void way.animation.finished.then(
      // Everything stands where it belongs; the frame after next has the time to let go of it.
      () => {
        if (this.turns !== turn) return;
        this.arrived = true;
        this.later(() => this.rest());
      },
      // Cancelled: turned back, or the card is gone. What did that has seen to the rest.
      () => undefined,
    );
  }

  private later(then: () => void): void {
    this.frame = requestAnimationFrame(() => {
      this.frame = requestAnimationFrame(then);
    });
  }

  private stop(): void {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.task);
    this.before = null;
  }

  /**
   * The keyboard's focus is in a column that is about to be hidden: it waits on the button that
   * brings the column back, and returns with it.
   */
  private passFocus(): void {
    const at = document.activeElement as HTMLElement | null;
    const toggle = this.shell.querySelector<HTMLElement>(TOGGLE);
    if (this.folded) {
      if (at?.closest(".pk-sidebar-container") == null || !this.shell.contains(at)) return;
      this.left = at;
      toggle?.focus({ preventScroll: true });
    } else {
      // The row may have left the list by now: the button keeps the focus then.
      if (at !== null && at === toggle) this.left?.focus({ preventScroll: true });
      this.left = null;
    }
  }

  /** Everything is where it belongs. */
  private rest(): void {
    this.passFocus();
    this.shell.removeAttribute("data-folding");
    this.shell.removeAttribute("data-page-folding");
    for (const part of this.parts) part.cancel();
    this.parts = [];
    this.carried?.end();
    this.carried = null;
    this.late = false;
    this.arrived = false;
  }

  /** The card is gone, and the fold with it. */
  end(): void {
    this.turns++;
    this.stop();
    this.rest();
  }
}

/**
 * The content card's surface: the page is laid over it, so its edges move without the page's.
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
      data-beside-sidebar=""
      data-recessed={recessed ? "" : undefined}
      className="shell-card rounded-xl bg-background shadow-sheet ring-1 ring-edge-soft"
    />
  );
}

/**
 * The surface the whole window has while the sidebar is hidden. After the sidebar and before the
 * page: it comes up over the card and the leaving sidebar, whose own fills would stand out of it.
 */
export function ShellGround({ recessed }: { recessed: boolean }) {
  return (
    <div
      aria-hidden="true"
      data-slot="shell-ground"
      data-recessed={recessed ? "" : undefined}
      className="shell-ground"
    />
  );
}
