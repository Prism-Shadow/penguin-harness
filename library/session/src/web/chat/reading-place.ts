/**
 * Where the reader is, kept across a commit that changes what stands above: elements on screen and
 * how far each is below the top. A transcript read again keeps its elements, so one of them says
 * how far the text went.
 */
export type ReadingPlace = readonly { el: HTMLElement; top: number }[];

const topIn = (scroller: HTMLElement, el: Element): number =>
  el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

/** In the flow of the text: a head pinned to the top of the screen says nothing about the text. */
const inFlow = (el: Element): boolean =>
  !["sticky", "absolute", "fixed"].includes(getComputedStyle(el).position);

/** The best first: the innermost element at the top, those it is in, then the other rows. */
export function readingPlace(scroller: HTMLElement): ReadingPlace {
  const mark = (el: Element) => ({ el: el as HTMLElement, top: topIn(scroller, el) });
  const reaches = (el: Element) => {
    const { height, bottom } = el.getBoundingClientRect();
    return height > 0 && bottom > scroller.getBoundingClientRect().top + 1 && inFlow(el);
  };
  // Of the messages alone: the line over them, and the room of those not drawn, stay at the top.
  const rows = [...scroller.querySelectorAll("[data-stream-block]")];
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
