/**
 * The page's side of the sidebar's fold. The fold is one number, `--fold` (window-chrome.css: 1
 * open, 0 folded), which moves the content card's edge over the sidebar's labels. The page under
 * the card takes its final width in the first frame, so a long transcript is laid out once, not on
 * every frame; `FoldMotion` then carries it from where it stood with a `translate` driven by the
 * same number. A fold turned back halfway starts from where the page stands on screen.
 */
import { Component, createRef, type ReactNode } from "react";

/** A page's own box under its top row, and inside it the column whose edge the eye follows. */
const BODY = "[data-fold-body]";
const PAGE = '[data-slot="page-bar"]';
const PAGE_CONTENT = ':scope > [data-slot="page-bar-content"]';
const COLUMN = '[data-fold-column], [data-slot="page-frame-content"]';

interface Stand {
  body: HTMLElement;
  column: HTMLElement;
  left: number;
}
interface Before {
  /** The fold's value on screen as it turned. */
  fold: number;
  stands: Stand[];
}

const leftOf = (el: HTMLElement) => el.getBoundingClientRect().left;

/** The boxes the fold carries: one for each page on screen. */
function bodiesIn(shell: HTMLElement): HTMLElement[] {
  return [...shell.querySelectorAll<HTMLElement>(PAGE)].flatMap((page) => {
    const body = page.querySelector<HTMLElement>(BODY) ?? page.querySelector<HTMLElement>(PAGE_CONTENT);
    return body !== null && body.checkVisibility?.({ visibilityProperty: true }) !== false
      ? [body]
      : [];
  });
}

export class FoldMotion extends Component<{ folded: boolean }> {
  private readonly card = createRef<HTMLDivElement>();
  private moving: HTMLElement[] = [];

  override getSnapshotBeforeUpdate(previous: { folded: boolean }): Before | null {
    const card = this.card.current;
    if (card === null || previous.folded === this.props.folded) return null;
    const shell = card.closest<HTMLElement>('[data-slot="app-shell"]');
    if (shell === null || typeof getComputedStyle !== "function") return null;
    const fold = Number.parseFloat(getComputedStyle(card).getPropertyValue("--fold"));
    if (!Number.isFinite(fold)) return null;
    return {
      fold,
      stands: bodiesIn(shell).map((body) => {
        const column = body.querySelector<HTMLElement>(COLUMN) ?? body;
        return { body, column, left: leftOf(column) };
      }),
    };
  }

  override componentDidUpdate(_: unknown, __: unknown, before?: Before | null): void {
    if (!before) return;
    this.rest();
    const card = this.card.current;
    const running = card?.getAnimations?.() ?? [];
    // Nothing runs under reduced motion: the page is where it belongs already.
    if (running.length === 0) return;
    const way = Math.abs(before.fold - (this.props.folded ? 0 : 1));
    if (way < 0.001) return;
    const moves = before.stands.map(({ body, column, left }) => ({ body, by: left - leftOf(column) }));
    for (const { body, by } of moves) {
      if (Math.abs(by) < 0.5) continue;
      body.style.setProperty("--fold-shift", `${by / way}px`);
      body.setAttribute("data-fold-moving", "");
      this.moving.push(body);
    }
    const moved = this.moving;
    void Promise.allSettled(running.map((animation) => animation.finished)).then(() => {
      if (this.moving === moved) this.rest();
    });
  }

  override componentWillUnmount(): void {
    this.rest();
  }

  private rest(): void {
    for (const body of this.moving) {
      body.removeAttribute("data-fold-moving");
      body.style.removeProperty("--fold-shift");
    }
    this.moving = [];
  }

  /** The content card's surface: the page is laid over it, so its edges move without the page's. */
  override render(): ReactNode {
    return <div ref={this.card} aria-hidden="true" data-slot="shell-card" className="shell-card bg-background rounded-xl shadow-sheet ring-1 ring-edge-soft" />;
  }
}
