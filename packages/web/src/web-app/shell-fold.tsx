/**
 * The page's side of the sidebar's fold. The fold is one number, `--fold` (window-chrome.css: 1
 * open, 0 folded), which moves the content card's edge over the sidebar's labels. Two things keep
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
import { carry, snapshot, type Carried, type Snapshot } from "./fold-carry";
import { begunNow, edgeNow, edgeOf, type Edge } from "./fold-edge";
import { runParts } from "./fold-parts";

/** With less than this part of the edge's way left, the page takes its own time. */
const LATE = 0.5;
/** The foot's buttons, which stand in another place in each state. */
const FOOT = ".sidebar-foot > [data-only], .sidebar-foot-rail";

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** One shell's fold. `turn` starts it, or turns a running one back. */
class Fold {
  private edge: Edge | null = null;
  private parts: Animation[] = [];
  private carried: Carried | null = null;
  /** The page came late and is on a clock of its own. */
  private late = false;
  /** Where everything on the page stood when the press was answered. */
  private before: Snapshot | null = null;
  private frame = 0;
  private task = 0;
  /** What had the focus before the sidebar folded, and what has it since. */
  private left: HTMLElement | null = null;
  private kept: HTMLElement | null = null;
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
    this.stop();
    // At once with the page that brings the sidebar back (app-layout.tsx), too.
    if (reducedMotion() || this.shell.hasAttribute("data-column-at-once")) {
      this.rest();
      this.place();
      return;
    }
    this.shell.setAttribute("data-folding", "");
    this.oneFoot(folded ? "open" : "rail");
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
        this.task = window.setTimeout(() => (this.before = snapshot(this.shell)));
    });
  }

  /** The page's turn: its final width, and what it shows on its way there. */
  private follow(turn: number): void {
    clearTimeout(this.task);
    // Nothing is read here before the page is turned, so its style is worked out once.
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
      () => this.turns === turn && this.later(() => this.rest()),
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
   * The keyboard's focus is in a part that is about to be hidden. It goes on to the same control
   * where the other state has it too (the foot's buttons). From the list, which only the open
   * sidebar has, it waits on the row itself, if the rail keeps that, or on the rail's way back to a
   * conversation, and returns once the sidebar is open.
   */
  private passFocus(): void {
    const at = document.activeElement as HTMLElement | null;
    const back = this.folded ? null : this.left;
    const waited = at !== null && at === this.kept;
    if (!this.folded) this.left = this.kept = null;
    // The row may have left the list by now, or stand in it as a deleted one (inert): it takes no
    // focus then, and the search below finds a place.
    if (back !== null && waited) {
      back.focus({ preventScroll: true });
      if (document.activeElement === back) return;
    }
    const [hides, shows] = this.folded ? ["open", "rail"] : ["rail", "open"];
    const going = at?.closest(`.pk-sidebar-container [data-only="${hides}"]`);
    if (!at || !going || !this.shell.contains(going)) return;
    const others = [
      ...this.shell.querySelectorAll<HTMLElement>(
        `.pk-sidebar-container [data-only="${shows}"] button`,
      ),
    ];
    const name = at.getAttribute("aria-label");
    const row = at
      .closest('[data-sidebar="menu-item"]')
      ?.querySelector<HTMLElement>(".sidebar-row");
    const next =
      (row && !going.contains(row) ? row : undefined) ??
      others.find((other) => name !== null && other.getAttribute("aria-label") === name) ??
      others.find((other) => other.hasAttribute("data-active")) ??
      others[0];
    if (next === undefined) return;
    if (this.folded) [this.left, this.kept] = [at, next];
    next.focus({ preventScroll: true });
  }

  /**
   * On the way the foot's buttons are seen in both their places, and either takes a press. The
   * keyboard and a screen reader have those that stay, not those that are `going`.
   */
  private oneFoot(going: "open" | "rail" | null): void {
    for (const set of this.shell.querySelectorAll<HTMLElement>(FOOT)) {
      const goes = set.dataset.only === going;
      if (goes) set.setAttribute("aria-hidden", "true");
      else set.removeAttribute("aria-hidden");
      for (const button of set.querySelectorAll("button")) button.tabIndex = goes ? -1 : 0;
    }
  }

  /** Everything is where it belongs. */
  private rest(): void {
    this.passFocus();
    this.shell.removeAttribute("data-folding");
    this.oneFoot(null);
    this.shell.removeAttribute("data-page-folding");
    for (const part of this.parts) part.cancel();
    this.parts = [];
    this.carried?.end();
    this.carried = null;
    this.late = false;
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
      data-beside-sidebar=""
      data-recessed={recessed ? "" : undefined}
      className="shell-card rounded-xl bg-background shadow-sheet ring-1 ring-edge-soft"
    />
  );
}
