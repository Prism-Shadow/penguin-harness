/**
 * Where the reader is in a transcript, kept across a commit that changes what stands above: the
 * elements on screen and how far below the top of the scroll container each one is. A transcript
 * read again keeps the elements of everything it had (its items keep their ids), so one of them
 * says how far the text went.
 */
export type ReadingPlace = readonly { el: HTMLElement; top: number }[];

const topIn = (scroller: HTMLElement, el: Element): number =>
  el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

/** In the flow of the text: a head pinned to the top of the screen says nothing about the text. */
const inFlow = (el: Element): boolean =>
  !["sticky", "absolute", "fixed"].includes(getComputedStyle(el).position);

/**
 * The marks of the place, the best first: the innermost element at the top of the screen, those it
 * is in, then the other rows, from the nearest below to the furthest above.
 */
export function readingPlace(scroller: HTMLElement): ReadingPlace {
  const mark = (el: Element) => ({ el: el as HTMLElement, top: topIn(scroller, el) });
  const reaches = (el: Element) => {
    const { height, bottom } = el.getBoundingClientRect();
    return height > 0 && bottom > scroller.getBoundingClientRect().top + 1 && inFlow(el);
  };
  const rows = [...(scroller.firstElementChild?.children ?? [])];
  const first = rows.findIndex(reaches);
  if (first < 0) return rows.reverse().map(mark);
  const inner: Element[] = [];
  for (
    let el: Element | undefined = rows[first];
    el !== undefined;
    el = [...el.children].find(reaches)
  )
    inner.unshift(el);
  return [...inner, ...rows.slice(first + 1), ...rows.slice(0, first).reverse()].map(mark);
}

/** How far the text went down the screen since; 0 where nothing of it is left. */
export function movedSince(scroller: HTMLElement, place: ReadingPlace): number {
  const mark = place.find(({ el }) => scroller.contains(el));
  return mark === undefined ? 0 : topIn(scroller, mark.el) - mark.top;
}
