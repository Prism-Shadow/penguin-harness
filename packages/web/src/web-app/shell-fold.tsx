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
import { AppShellSurface, useSidebar } from "@prismshadow/penguin-kit";
import { carry, type Carried } from "./fold-carry";
import { GROWN } from "./fold-compare";
import { begunNow, edgeNow, edgeOf, type Edge } from "./fold-edge";
import { runParts } from "./fold-parts";
import { holdPlaces, holdReading, snapshot, type Snapshot } from "./fold-snapshot";

/** With less than this part of the edge's way left, the page takes its own time. */
const LATE = 0.5;
/** A panel in full screen begins right at the edge, where a gap would be seen: it goes on with the edge
 * however late it is, and with less than this left it has its place at once. */
const THERE = 0.01;
/** The top row's button that shows and hides the sidebar. */
const TOGGLE = ".shell-nav-line [data-sidebar-toggle]";
/** The foot's buttons, which stand in another place in each state. */
const FOOT = '[data-slot="sidebar-split-row"] > [data-only], .sidebar-foot-rail';
const LISTS = '.pk-sidebar-container [data-slot="sidebar-content"]';

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** One shell's fold. `turn` starts it, or turns a running one back. */
class Fold {
  private edge: Edge | null = null;
  private parts: Animation[] = [];
  private carried: Carried | null = null;
  /** The page came late and is on a clock of its own. */
  private late = false;
  /** A panel in full screen covers the page. */
  private grown = false;
  /** The edge and its parts wait for the page. */
  private waits = false;
  /** The page stands, and the fold is let go of in a moment. */
  private arrived = false;
  /** Where everything on the page stood when the press was answered. */
  private before: Snapshot | null = null;
  /** How wide the window was then. */
  private beforeWidth = 0;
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
    // The attribute goes before any style is read: what holds the page's parts still would put a
    // dock that comes back with this turn in its place at once.
    if (this.arrived) {
      this.shell.removeAttribute("data-page-folding");
      this.rest();
    }
    this.folded = folded;
    if (!folded) this.listPlace();
    // At once with the page that brings the sidebar back (app-layout.tsx), too.
    const atOnce = this.shell.hasAttribute("data-column-at-once");
    if (atOnce || reducedMotion()) {
      this.rest();
      const hold = atOnce ? null : holdReading(this.shell, (el) => el.checkVisibility());
      this.place();
      hold?.();
      return;
    }
    this.mark(true);
    this.oneFoot(folded ? "open" : "rail");
    const edge = (this.edge = edgeOf(this.card));
    // Turned back before the card had left its place, it has no way to go: what the page is carried by
    // would go on alone.
    if (edge === null && this.carried !== null) return this.settle();
    // The card's motion is cancelled when it turns back, which is another turn, and when the card is
    // hidden (a window made as narrow as a phone's) or gone: then the fold is over.
    edge?.animation.finished.catch(() => {
      if (this.turns === turn) this.settle();
    });
    const before = this.parts;
    this.parts = edge === null ? [] : runParts(this.shell, this.card, edge);
    for (const part of before) part.cancel();
    // A panel in full screen begins right at the edge: a page that follows a frame or two later would
    // leave a gap beside it, or lie over the sidebar. There all of it begins with the page.
    this.grown = [...this.shell.querySelectorAll(GROWN)].some((el) => el.checkVisibility());
    // Its row of tabs is one of the edge's parts, and stands by the page's place: it stays at the end
    // of its way until the page has turned, also where a short way back is over before that.
    if (this.grown) for (const part of this.parts) part.effect!.updateTiming({ fill: "forwards" });
    this.waits = edge !== null && this.carried === null && this.grown;
    // Held at the start: a pause alone takes hold a frame later, with the edge on its way by then.
    if (this.waits)
      for (const one of [edge!.animation, ...this.parts]) {
        one.pause();
        one.currentTime = 0;
      }
    if (this.late) this.carried?.hold();
    else if (edge !== null) this.carried?.turn(edge);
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
    if (this.waits) {
      this.waits = false;
      for (const one of [edge!.animation, ...this.parts])
        one.startTime = document.timeline.currentTime;
    }
    const at = edge === null ? null : edgeNow(edge);
    const left = at === null ? 0 : (at.now - at.to) / (at.from - at.to);
    if (edge === null || (this.grown && left < THERE)) return this.settle();
    const before = this.before ?? snapshot(this.shell);
    this.before = null;
    this.carried?.end();
    this.shell.setAttribute("data-page-folding", "");
    this.place();
    this.late = left < LATE && !this.grown;
    const way = this.late || at === null ? begunNow(edge) : at;
    this.carried = carry(before, way);
    void way.animation.finished.then(
      // Everything stands where it belongs; the frame after next has the time to let go of it.
      () => {
        if (this.turns !== turn) return;
        this.arrived = true;
        this.later(() => this.rest());
      },
      // Cancelled: `turn` sees to that.
      () => undefined,
    );
  }

  /** On the shell for the app's own rules, and on the kit's column: it shows both its states then. */
  private mark(folding: boolean): void {
    for (const el of [this.shell, this.shell.querySelector('[data-slot="sidebar-column"]')])
      el?.toggleAttribute("data-folding", folding);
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
   * The keyboard's focus is in a part that is about to be hidden. It goes on to the row that part
   * belongs to, or to the same control where the other state has it too (the foot's buttons, but in a low window). From
   * the list of conversations, which only the open sidebar has, it waits on the button that brings
   * the list back, and returns with it.
   */
  private passFocus(): void {
    const at = document.activeElement as HTMLElement | null;
    const back = this.folded ? null : this.left;
    const waited = at !== null && at === this.kept;
    if (!this.folded) this.left = this.kept = null;
    // The row may have left the list by now, or stand in it as a deleted one (inert): it takes no
    // focus then.
    if (back !== null && waited) {
      back.focus({ preventScroll: true });
      if (document.activeElement === back) return;
    }
    const [hides, shows] = this.folded ? ["open", "rail"] : ["rail", "open"];
    const going = at?.closest(`.pk-sidebar-container [data-only="${hides}"]`);
    if (!at || !going || !this.shell.contains(going)) return;
    const name = at.getAttribute("aria-label");
    const row = at
      .closest('[data-sidebar="menu-item"]')
      ?.querySelector<HTMLElement>("[data-icon-cell]");
    const twin = [
      ...this.shell.querySelectorAll<HTMLElement>(
        `.pk-sidebar-container [data-only="${shows}"] button`,
      ),
    ].find(
      (other) =>
        name !== null && other.getAttribute("aria-label") === name && other.checkVisibility(),
    );
    const next =
      (row && !going.contains(row) ? row : undefined) ??
      twin ??
      this.shell.querySelector<HTMLElement>(TOGGLE);
    if (next === null) return;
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

  /**
   * The conversations scroll in one box with the open apps, whose icons stay. Folded, the box is at
   * its top, where they are; its place in the list is kept on it (sidebar/main-frame.tsx reads it
   * too) and is there again before the open sidebar's first frame.
   */
  private listPlace(): void {
    const box = this.shell.querySelector<HTMLElement>(LISTS);
    if (box?.querySelector("[data-list]") == null) return;
    const { place } = box.dataset;
    if (this.folded && place === undefined) {
      box.dataset.place = String(box.scrollTop);
      box.scrollTop = 0;
    } else if (!this.folded && place !== undefined) {
      box.scrollTop = Number(place);
      delete box.dataset.place;
    }
  }

  /** Ends the fold here and now, with the page at its final width. */
  private settle(): void {
    this.stop();
    this.rest();
    this.place();
  }

  /** Everything is where it belongs. */
  private rest(): void {
    this.passFocus();
    if (this.folded) this.listPlace();
    this.mark(false);
    this.oneFoot(null);
    this.shell.removeAttribute("data-page-folding");
    for (const part of this.parts) part.cancel();
    this.parts = [];
    if (this.carried !== null) {
      this.carried.end();
      holdPlaces(this.shell);
    }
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
export function ShellCard({ alone }: { alone: boolean }) {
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
  return <AppShellSurface ref={ref} data-slot="shell-card" className="shell-card" />;
}

/**
 * The surface the whole window has while the sidebar is hidden. After the sidebar and before the
 * page: it comes up over the card and the leaving sidebar, whose own fills would stand out of it.
 */
export function ShellGround() {
  return <AppShellSurface whole data-slot="shell-ground" className="shell-ground" />;
}
