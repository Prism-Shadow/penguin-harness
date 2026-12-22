/**
 * The page's side of the sidebar's fold. The fold is one number, `--fold` (window-chrome.css: 1
 * open, 0 folded), which moves the content card's edge over the sidebar's labels. The page over
 * the card takes its final width in the first frame, so a long transcript is laid out once, not on
 * every frame; `FoldMotion` then carries each of its columns from where it stood with a
 * `translate` driven by the same number. What the page keeps at its end (a scrollbar, a dock, the
 * dock's floating button) is no column and stays. A fold turned back halfway starts from where the
 * columns stand on screen.
 */
import { Component, createRef, type ReactNode } from "react";

const PAGE = '[data-slot="page-bar"]';
const PAGE_CONTENT = ':scope > [data-slot="page-bar-content"]';
/** What stands on the page's start edge or in its middle, and so moves as that edge does. */
const COLUMN =
  '[data-fold-column], [data-slot="page-frame-content"], [data-slot="message-scroller-content"]';
/** What a dock grown over the page places where it measured itself to be: some frames late. */
const LATE = '[data-pane="right"], [data-fullscreen]';
const LATE_FRAMES = 6;

interface Before {
  /** The fold's value on screen as it turned. */
  fold: number;
  lefts: { column: HTMLElement; left: number }[];
}

const leftOf = (el: HTMLElement) => el.getBoundingClientRect().left;
const shown = (el: HTMLElement) => el.checkVisibility?.({ visibilityProperty: true }) !== false;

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

export class FoldMotion extends Component<{ folded: boolean; recessed?: boolean }> {
  private readonly card = createRef<HTMLDivElement>();
  private shell: HTMLElement | null = null;
  private moving: HTMLElement[] = [];
  private reaching: HTMLElement[] = [];

  override getSnapshotBeforeUpdate(previous: { folded: boolean }): Before | null {
    const card = this.card.current;
    if (card === null || previous.folded === this.props.folded) return null;
    const shell = card.closest<HTMLElement>('[data-slot="app-shell"]');
    const fold = Number.parseFloat(getComputedStyle(card).getPropertyValue("--fold"));
    if (shell === null || !Number.isFinite(fold)) return null;
    this.shell = shell;
    return { fold, lefts: columnsIn(shell).map((column) => ({ column, left: leftOf(column) })) };
  }

  override componentDidUpdate(_: unknown, __: unknown, before?: Before | null): void {
    if (!before) return;
    this.rest();
    const running = this.card.current?.getAnimations?.() ?? [];
    const way = Math.abs(before.fold - (this.props.folded ? 0 : 1));
    // Nothing runs under reduced motion: everything is where it belongs already.
    if (running.length === 0 || way < 0.001) return;
    this.shell?.setAttribute("data-folding", "");
    const late = before.lefts.filter(({ column }) => column.closest(LATE) !== null);
    this.carry(
      before.lefts.filter((move) => !late.includes(move)),
      way,
    );
    const moved = this.moving;
    if (late.length > 0) this.await(late, way, LATE_FRAMES);
    void Promise.allSettled(running.map((animation) => animation.finished)).then(() => {
      if (this.moving === moved) this.rest();
    });
  }

  /** Carries these columns as soon as they stand elsewhere, if they do within these frames. */
  private await(lefts: Before["lefts"], way: number, frames: number): void {
    const moving = this.moving;
    requestAnimationFrame(() => {
      if (this.moving !== moving || frames === 0) return;
      const placed = lefts.filter(({ column, left }) => Math.abs(left - leftOf(column)) >= 0.5);
      this.carry(placed, way);
      const rest = lefts.filter((move) => !placed.includes(move));
      if (rest.length > 0) this.await(rest, way, frames - 1);
    });
  }

  /** Lets these columns move with the edge from where they stood to where they stand now. */
  private carry(lefts: Before["lefts"], way: number): void {
    const moves = lefts
      .map(({ column, left }) => ({ column, by: left - leftOf(column) }))
      .filter(({ by }) => Math.abs(by) >= 0.5);
    const reaching = this.props.folded ? [] : cutters(moves.map(({ column }) => column));
    for (const { el, inset } of reaching) {
      el.style.setProperty("--fold-inset", inset);
      el.setAttribute("data-fold-reach", "");
      this.reaching.push(el);
    }
    for (const { column, by } of moves) {
      column.style.setProperty("--fold-shift", `${by / way}px`);
      column.setAttribute("data-fold-moving", "");
      this.moving.push(column);
    }
  }

  override componentWillUnmount(): void {
    this.rest();
  }

  private rest(): void {
    this.shell?.removeAttribute("data-folding");
    for (const column of this.moving) {
      column.removeAttribute("data-fold-moving");
      column.style.removeProperty("--fold-shift");
    }
    this.moving = [];
    for (const el of this.reaching) {
      el.removeAttribute("data-fold-reach");
      el.style.removeProperty("--fold-inset");
    }
    this.reaching = [];
  }

  /** The content card's surface: the page is laid over it, so its edges move without the page's. */
  override render(): ReactNode {
    return (
      <div
        ref={this.card}
        aria-hidden="true"
        data-slot="shell-card"
        data-recessed={this.props.recessed ? "" : undefined}
        className="shell-card rounded-xl bg-background shadow-sheet ring-1 ring-edge-soft"
      />
    );
  }
}
