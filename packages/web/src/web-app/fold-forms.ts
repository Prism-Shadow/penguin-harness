/**
 * What a page has only at some of its widths: a table's further columns, the short form of a row.
 *
 * A class hides it, or it is not drawn at all (`data-fits`), and the page takes its final width in
 * the fold's first frame: a column would be gone, or there, from one frame to the next. So a copy of
 * what has gone fades out where it stood, and what has come fades in after that. The copy lies over
 * the page and not in its row, whose other parts may be told by which of them is the last.
 */
import { copyOf, EARLY, LATE, type Fade, type Place, type Seen } from "./fold-copy";

/** Drawn or not as the page's script finds the room, like the outline beside a document. */
const FITS = "[data-fits]";
/** Hidden by a class at a width. What fades by itself as it goes (`motion-fit`) is left alone. */
const FORMS = '[class*=":hidden"]:not(.motion-fit, [class*="transition-discrete"])';
/** A page that changes more than this on screen does so at once: each copy is laid out. */
const MOST = 40;
/** What a copy had from where it was. Not `font`: it reads as empty where figures are of one width. */
const INHERITED = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontVariantNumeric",
  "lineHeight",
  "color",
  "letterSpacing",
  "textAlign",
  "whiteSpace",
] as const;

/** How one of them was drawn. */
interface Form {
  opacity: number;
  display: string;
  inherited: Partial<CSSStyleDeclaration>;
  /** Its neighbour on screen, the next one if it has one. */
  beside: HTMLElement | undefined;
}
/** Null for one that was not drawn. One out of the window is left out. */
export type Forms = ReadonlyMap<HTMLElement, Form | null>;

const drawn = (el: Element) => el.getClientRects().length > 0;

export function readForms(pages: HTMLElement[], places: ReadonlyMap<HTMLElement, Place>): Forms {
  const forms = new Map<HTMLElement, Form | null>();
  for (const page of pages)
    for (const el of page.querySelectorAll<HTMLElement>(`${FORMS}, ${FITS}`)) {
      if (places.has(el)) {
        const style = getComputedStyle(el);
        const beside = [el.nextElementSibling, el.previousElementSibling] as (HTMLElement | null)[];
        forms.set(el, {
          beside: beside.find((other) => other !== null && places.has(other)) ?? undefined,
          opacity: Number(style.opacity),
          display: style.display,
          inherited: Object.fromEntries(INHERITED.map((name) => [name, style[name]])),
        });
      } else if (!drawn(el)) forms.set(el, null);
    }
  return forms;
}

/**
 * Sees to what `root` has now and had not `before`, and the other way round. The copies are added to
 * `root`, and their places to `before`, so what carries a page (fold-carry.ts) carries them too.
 * `tables` are the ones it happened in.
 */
export function reform(
  root: HTMLElement,
  before: Map<HTMLElement, Place>,
  placeOf: (el: HTMLElement) => Place,
  forms: Forms,
  seen: ReadonlyMap<HTMLElement, Seen>,
): { copies: HTMLElement[]; fades: Fade[]; tables: Element[] } {
  const none = { copies: [], fades: [], tables: [] };
  const here = (el: Element) => root.contains(el) && drawn(el);
  const own = [
    // By itself, not with what it is in.
    ...[...forms].filter(
      ([el, was]) => drawn(el) === (was === null) && (!el.isConnected || here(el.parentElement!)),
    ),
    ...[...root.querySelectorAll<HTMLElement>(FITS)]
      .filter((el) => !forms.has(el) && !before.has(el) && drawn(el))
      .map((el) => [el, null] as const),
  ];
  const changed = own.filter(([el]) => !own.some(([other]) => other !== el && other.contains(el)));
  // A row that ends up under the window's edge may start above it.
  const coming = changed.filter(
    ([el, was]) =>
      was === null && (placeOf(el).y < innerHeight || before.has(el.parentElement as HTMLElement)),
  );
  // Not in a card that fades as a whole (fold-rows.ts): its contents have no place of their own.
  const going = changed.filter(([el, was]) => was !== null && before.has(el));
  if (coming.length + going.length === 0 || coming.length + going.length > MOST) return none;
  const origin = before.get(root)!;
  const fades: Fade[] = [];
  for (const [el] of coming)
    fades.push({
      el,
      from: seen.get(el)?.copy ?? 0,
      to: Number(getComputedStyle(el).opacity),
      begin: EARLY,
      end: LATE,
    });
  const copies = going.map(([el, was]) => {
    const at = before.get(el)!;
    // It goes where its neighbour goes, by the side that was next to it: a row's button stays at the
    // row's end. Without one it goes with the page.
    const { beside } = was!;
    let along = 0;
    if (beside !== undefined && here(beside)) {
      const [then, now] = [before.get(beside)!, placeOf(beside)];
      along = now.x - then.x - placeOf(root).x + origin.x;
      if (then.x < at.x) along += now.width - then.width;
    }
    const copy = copyOf(
      el,
      { of: el },
      {
        ...was!.inherited,
        display: was!.display,
        left: `${at.x - origin.x + along}px`,
        top: `${at.y - origin.y}px`,
        width: `${at.width}px`,
        height: `${at.height}px`,
        margin: "0",
        // A cell has its content in the middle of its row.
        ...(was!.display === "table-cell" && { display: "grid", alignContent: "center" }),
        ...(was!.display === "table-header-group" && { display: "table", tableLayout: "fixed" }),
      },
    );
    // A head by itself has no table to give its columns their width.
    if (el.matches("thead")) {
      const own = el.querySelectorAll<HTMLElement>("th");
      copy.querySelectorAll("th").forEach((cell, i) => {
        cell.style.width = `${before.get(own[i]!)?.width ?? 0}px`;
      });
    }
    before.set(copy, { ...at, text: null });
    fades.push({ el: copy, from: was!.opacity, to: 0, begin: 1, end: EARLY });
    return copy;
  });
  root.append(...copies);
  const tables = [...coming, ...going].flatMap(([el]) => el.closest("table") ?? []);
  return { copies, fades, tables };
}
