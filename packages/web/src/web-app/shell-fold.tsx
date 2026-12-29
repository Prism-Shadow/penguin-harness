/**
 * The page's side of the sidebar's fold: the content card's start edge is over the sidebar's column
 * of icons, or beside the open sidebar (window-chrome.css). The page takes its final width in one
 * go, so a long transcript is laid out once, and keeps the line one reads where it is.
 */
import { useLayoutEffect, useRef } from "react";
import { AppShellSurface, useSidebar } from "@prismshadow/penguin-kit";

/** The top row's button that shows and hides the sidebar. */
const TOGGLE = ".shell-nav-line [data-sidebar-toggle]";
const LISTS = '.pk-sidebar-container [data-slot="sidebar-content"]';

/** One shell's fold. */
class Fold {
  /** What had the focus before the sidebar folded, and what has it since. */
  private left: HTMLElement | null = null;
  private kept: HTMLElement | null = null;
  constructor(
    private readonly shell: HTMLElement,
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

  /** The state has turned (`data-sidebar`), and the card and the sidebar with it: the page goes along. */
  turn(folded: boolean): void {
    this.folded = folded;
    this.passFocus();
    this.listPlace();
    this.place();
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
    fold.current = new Fold(shell, was.current.folded, was.current.alone);
    return () => {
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
