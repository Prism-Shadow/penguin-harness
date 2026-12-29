/**
 * An open app's row in the hand: the sidebar drags it, and the page area takes it onto a
 * conversation's dock. The two are drawn by different modules, so the area says here that it takes
 * pages, and the sidebar tells it where the hand is.
 */
export interface PageDropArea {
  /**
   * The hand is at a point of the window with `under` as the topmost element there: whether the page
   * is taken when it is let go now.
   */
  over(id: string, x: number, y: number, under: Element | null): boolean;
  /** Let go where `over` was last told, and said yes. */
  drop(): void;
  /** The place drawn for it, once it is drawn. */
  place(): Element | null;
  /** The drag is over, dropped or not. */
  end(): void;
}

let area: PageDropArea | null = null;

export const pageDropArea = (): PageDropArea | null => area;

/** Takes the pages for as long as the area is there; returns the way out. */
export function takePages(next: PageDropArea): () => void {
  area = next;
  return () => {
    if (area === next) area = null;
  };
}
