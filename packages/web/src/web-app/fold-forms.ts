/**
 * What a page has only at some of its widths: a table's further columns, the short form of a row.
 *
 * A class hides it, or it is not drawn at all (`data-fits`), and the page takes its final width in
 * the fold's first frame: a column would be gone, or there, from one frame to the next. So a copy of
 * what has gone fades out where it stood, and what has come fades in after that. The copy lies over
 * the page and not in its row, whose other parts may be told by which of them is the last.
 *
 * A list whose every row changes says so (`data-fold-form`, on the box its rows go by). It turns into
 * its other form as one: a fade for each cell of a long list would cost every frame of the slide.
 */
import { COPY, copyOf, EARLY, LATE, WHOLE, type Fade, type Place, type Seen } from "./fold-copy";

/** Drawn or not as the page's script finds the room, like the outline beside a document. */
const FITS = "[data-fits]";
/** Hidden by a class at a width. What fades by itself as it goes (`motion-fit`) is left alone. */
const FORMS = '[class*=":hidden"]:not(.motion-fit, [class*="transition-discrete"])';
/** A box with a table that takes another form as one. It is the container its classes go by. */
export const WHOLE_FORM = "[data-fold-form]";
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
  // A table of a size, or a list, gives it to its cells.
  "padding",
] as const;

/** How one of them was drawn. */
interface Form {
  opacity: number;
  display: string;
  /** Where a cell had its content in the height of its row. */
  valign: string;
  inherited: Partial<CSSStyleDeclaration>;
  /** Its neighbour on screen, the next one if it has one. */
  beside: HTMLElement | undefined;
}
/** One in a list that goes as one: its copy is the list's. */
const IN_WHOLE: Form = {
  opacity: 1,
  display: "",
  valign: "",
  inherited: {},
  beside: undefined,
};
/** Null for one that was not drawn. One out of the window is left out. */
export type Forms = ReadonlyMap<HTMLElement, Form | null>;

/** Where things stood, and what was past the window's edge. */
type Places = Map<HTMLElement, Place> & { away: ReadonlyMap<HTMLElement, Place> };

const drawn = (el: Element) => el.getClientRects().length > 0;

/**
 * A copy of the rows of `box` that were on screen, in the form they had: the classes in it go by the
 * width it is given, the old one. A column is as wide as all the rows made it, not only these.
 */
function formOf(
  box: HTMLElement,
  before: Places,
  /** How far the page has gone: the copy goes with it. */
  along: number,
) {
  const at = before.get(box)!;
  // Its place goes by this one all the way: a part on its way would become what it goes by.
  const holder = box.parentElement!;
  if (getComputedStyle(holder).position === "static") holder.style.position = "relative";
  const { left, top } = holder.getBoundingClientRect();
  const shown = [...box.querySelectorAll("tr")].filter((row) => before.has(row));
  if (shown.length === 0) return null;
  const [first, last] = [before.get(shown[0]!)!, before.get(shown.at(-1)!)!];
  const place = { ...at, y: first.y, height: last.y + last.height - first.y, text: null };
  // Only what was seen: every element of the copy costs the first frame its style.
  const cloneOf = (node: Element): Element => {
    const copy = node.cloneNode(false) as Element;
    for (const child of node.childNodes)
      if (!(child instanceof HTMLElement)) copy.append(child.cloneNode(true));
      else if (before.has(child)) copy.append(cloneOf(child));
      // Past the window's edge, in a row that is half in it: it gives the row its height.
      else if (before.away.has(child) && child.closest("tr") !== child && child.closest("tr"))
        copy.append(child.cloneNode(true));
      // Empty: which cell is a row's last one tells its padding.
      else if (child.matches("td, th")) copy.append(child.cloneNode(false));
    return copy;
  };
  const copy = copyOf(
    cloneOf(box),
    { of: box, comes: true },
    {
      left: `${at.x + along - left - holder.clientLeft}px`,
      top: `${first.y - top - holder.clientTop}px`,
      width: `${at.width}px`,
      height: `${place.height}px`,
      margin: "0",
      // Nothing of the page goes by it.
      contain: "strict",
    },
  );
  const cells = shown
    .map((row) => [...row.cells].flatMap((cell) => before.get(cell) ?? []))
    .reduce((most, own) => (own.length > most.length ? own : most));
  const columns = document.createElement("colgroup");
  for (const { width } of cells) {
    const column = document.createElement("col");
    column.style.width = `${width}px`;
    columns.append(column);
  }
  const table = copy.querySelector("table")!;
  table.prepend(columns);
  table.style.tableLayout = "fixed";
  return { copy, place };
}

export function readForms(pages: HTMLElement[], places: ReadonlyMap<HTMLElement, Place>): Forms {
  const forms = new Map<HTMLElement, Form | null>();
  for (const page of pages) {
    const inWhole = new Set(page.querySelectorAll(`${WHOLE_FORM} *`));
    for (const el of page.querySelectorAll<HTMLElement>(`${FORMS}, ${FITS}`)) {
      // What a list's copy holds goes with the copy, which a fold turned back lets go of.
      if (el.closest(`${WHOLE_FORM}[${COPY}]`) !== null) continue;
      if (places.has(el) && inWhole.has(el)) forms.set(el, IN_WHOLE);
      else if (places.has(el)) {
        const style = getComputedStyle(el);
        const beside = [el.nextElementSibling, el.previousElementSibling] as (HTMLElement | null)[];
        forms.set(el, {
          beside: beside.find((other) => other !== null && places.has(other)) ?? undefined,
          opacity: Number(style.opacity),
          display: style.display,
          valign: style.verticalAlign,
          inherited: Object.fromEntries(INHERITED.map((name) => [name, style[name]])),
        });
      } else if (!drawn(el)) forms.set(el, null);
    }
  }
  return forms;
}

/**
 * Sees to what `root` has now and had not `before`, and the other way round. The copies are added to
 * `root`, and their places to `before`, so what carries a page (fold-carry.ts) carries them too.
 * `tables` are the ones it happened in, `holders` what a list's copy goes by (`letGo` ends that).
 */
export function reform(
  root: HTMLElement,
  before: Places,
  placeOf: (el: HTMLElement) => Place,
  forms: Forms,
  seen: ReadonlyMap<HTMLElement, Seen>,
): { copies: HTMLElement[]; fades: Fade[]; tables: Element[]; holders: HTMLElement[] } {
  const origin = before.get(root)!;
  const fades: Fade[] = [];
  const whole: [HTMLElement, HTMLElement][] = [];
  const boxes = [...root.querySelectorAll<HTMLElement>(WHOLE_FORM)].filter(
    (box) =>
      !box.hasAttribute(COPY) &&
      before.has(box) &&
      [...forms].some(([el, was]) => box.contains(el) && drawn(el) === (was === null)),
  );
  for (const box of boxes) {
    const shown = seen.get(box) ?? WHOLE;
    const form = formOf(box, before, placeOf(root).x - origin.x);
    if (form === null) continue;
    whole.push([box, form.copy]);
    // It comes in at the height where it ends up, and is carried along the edge as one: scrolled
    // deep into it, its rows of another height would have it slide by hundreds of px.
    for (const el of box.querySelectorAll<HTMLElement>("*")) before.delete(el);
    before.set(box, { ...before.get(box)!, y: placeOf(box).y });
    before.set(form.copy, form.place);
    fades.push(
      { el: form.copy, from: shown.own, to: 0, begin: 1, end: EARLY },
      { el: box, from: shown.copy, to: 1, begin: EARLY, end: LATE },
    );
  }
  // Before its box, where no part gets another first or last beside it: at the page's end the browser
  // would look up the style of every cell, button and icon in the page again. The scroller cuts it.
  for (const [box, copy] of whole) box.before(copy);
  const wholes = whole.map(([, copy]) => copy);
  const holders = whole.map(([box]) => box.parentElement!);
  const none = { copies: wholes, fades, tables: [], holders };
  const inWhole = (el: Element) => boxes.some((box) => box.contains(el));
  const here = (el: Element) => root.contains(el) && drawn(el);
  const own = [
    // By itself, not with what it is in.
    ...[...forms].filter(
      ([el, was]) =>
        drawn(el) === (was === null) &&
        !inWhole(el) &&
        (!el.isConnected || here(el.parentElement!)),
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
        ...(was!.display === "table-cell" && {
          display: "grid",
          alignContent: was!.valign === "bottom" ? "end" : "center",
        }),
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
  return { copies: [...wholes, ...copies], fades, tables, holders };
}
