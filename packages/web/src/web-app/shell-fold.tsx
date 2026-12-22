/**
 * The page's side of the sidebar's fold. The fold is one number, `--fold` (window-chrome.css: 1
 * open, 0 folded), which moves the content card's edge over the sidebar's labels. Two things keep
 * its frames short, whatever is on the page:
 *
 * - The press is answered by the card and the sidebar alone: the frame it lands in sets the state
 *   those two follow, and nothing of the page. The page over the card takes its final width in the
 *   next frame, in one go, so a long transcript is laid out once, and not on the frame that answers.
 * - What that puts elsewhere is then carried from where it stood (fold-carry.ts), with a
 *   `translate` on the card's own curve and clock, which the compositor plays. A fold turned back
 *   halfway starts from where everything stands on screen.
 */
import { useLayoutEffect, useRef } from "react";
import { useSidebar } from "@prismshadow/penguin-kit";
import { carry, edgeOf, snapshot, type Carried } from "./fold-carry.js";

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** One shell's fold. `turn` starts it, or turns a running one back. */
class Fold {
  private carried: Carried | null = null;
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
      const edge = this.carried && edgeOf(this.card);
      if (edge !== null) this.carried?.turn(edge);
      this.frame = requestAnimationFrame(() => this.follow(turn));
    });
  }

  /** The page's turn: its final width, and what it shows on its way there. */
  private follow(turn: number): void {
    const edge = edgeOf(this.card);
    if (edge === null) {
      this.rest();
      this.place();
      return;
    }
    const before = snapshot(this.shell);
    this.carried?.end();
    this.shell.setAttribute("data-folding", "page");
    this.place();
    this.carried = carry(before, edge);
    void edge.animation.finished.then(
      () => this.turns === turn && this.rest(),
      // Cancelled: turned back, or the card is gone. What did that has seen to the rest.
      () => undefined,
    );
  }

  /** Everything is where it belongs. */
  private rest(): void {
    this.shell.removeAttribute("data-folding");
    this.carried?.end();
    this.carried = null;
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
