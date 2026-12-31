/**
 * Copies of what is no longer where it stood, or not at all, once a page takes its width for the
 * fold. Each fades away where the thing itself was: fold-grid.ts (the cards of a grid that changes
 * its columns), fold-forms.ts (what a page has only at one of its widths).
 */
/** Where a part stood: its box and, for a part that holds text, where the text begins. */
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
  text: number | null;
  /** A scroller that reached back for a fold now turned back: it is not where it stands. */
  reached: boolean;
}

/** How much one sees of a thing that is fading in, and of the copy of it that is fading out. */
export interface Seen {
  own: number;
  copy: number;
}

/** Fades something from `from` to `to`, while what is left of the way goes from `begin` to `end`. */
export interface Fade {
  el: HTMLElement;
  from: number;
  to: number;
  begin: number;
  end: number;
}

/** What is left of the way when the first things have gone, and when the last ones have come. */
export const EARLY = 0.8;
export const LATE = 0.25;

export const WHOLE: Seen = { own: 1, copy: 0 };

export const COPY = "data-fold-copy";
/** The thing a copy is of, what says in its place what is there now, and whether the first fades in
 * elsewhere. */
export interface Copied {
  of: HTMLElement;
  on?: { el: HTMLElement; words: HTMLElement | undefined } | undefined;
  comes?: boolean;
}
const copies = new WeakMap<Element, Copied>();

/** A copy of `el`, out of the page's flow. */
export function copyOf(
  el: Element,
  copied: Copied,
  style: Partial<CSSStyleDeclaration>,
): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement;
  for (const named of [copy, ...copy.querySelectorAll("[id]")]) named.removeAttribute("id");
  copy.inert = true;
  copy.setAttribute(COPY, "");
  // Once it has faded, until everything is let go of.
  Object.assign(copy.style, { position: "absolute", opacity: "0", ...style });
  copies.set(copy, copied);
  return copy;
}

/** How much one sees now of what the copies in `shell` are of. */
export function readSeen(shell: HTMLElement): Map<HTMLElement, Seen> {
  const seen = new Map<HTMLElement, Seen>();
  const of = (el: HTMLElement) => {
    if (!seen.has(el)) seen.set(el, { ...WHOLE });
    return seen.get(el)!;
  };
  for (const copy of shell.querySelectorAll(`[${COPY}]`)) {
    const { of: el, on, comes } = copies.get(copy)!;
    const left = Number(getComputedStyle(copy).opacity);
    of(el).copy = left;
    if (on !== undefined)
      of(on.el).own = on.words ? Number(getComputedStyle(on.words).opacity) : 1 - left;
    if (comes) of(el).own = Number(getComputedStyle(el).opacity);
  }
  return seen;
}
