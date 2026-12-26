/**
 * Where each page in memory is, told to what it has open over the window (the kit's `PageOverlays`).
 * A dialog hangs in the document's body, so neither its page's box nor the `<Activity>` around it
 * hides it (page-slot.tsx). It goes, and comes back, in the frame in which the page does.
 */
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PageOverlays, useCloseWithPage } from "@prismshadow/penguin-kit";
import { sessionOnItsWay } from "./page-asked";
import { PageIdentity } from "./page-focus";

type PagePlace = PageOverlays["place"];

interface Page {
  place: () => PagePlace;
  /** The pane at work, of the pages on screen. */
  focused: () => boolean;
  /** Told when the page is closed. */
  onClosed: Set<() => void>;
  /** Nobody has been told yet where it is: it is just being drawn. */
  isNew: boolean;
}
const pages = new Map<PageOverlays, Page>();
let asked = false;
/** The conversation just pressed in a list, until a page is left, and what the window had open then. */
let pressed: { session: string; open: ReturnType<typeof PageOverlays.ofWindow> } | null = null;

/**
 * For a list whose conversation was pressed and is asked for a frame later (the press is drawn first):
 * a menu opened in between is about that list, and stays as the page on screen is left.
 */
export function noteSessionPressed(session: string): void {
  pressed = { session, open: PageOverlays.ofWindow() };
}

/** Keeps `overlays` where `place` says its page is, until the page is closed: call the result then. */
export function followPage(
  overlays: PageOverlays,
  page: Omit<Page, "onClosed" | "isNew">,
): () => void {
  const onClosed = new Set<() => void>();
  pages.set(overlays, { ...page, onClosed, isNew: true });
  return () => {
    pages.delete(overlays);
    for (const closed of [...onClosed]) closed();
    overlays.end();
  };
}

/**
 * For a dialog a page asks the shell for (the default models, a model's key): it goes, and comes back,
 * with the page that asked. Returns that page, for the `PageOverlaysProvider` around the dialog, and
 * what to call as somebody asks: it takes the page at work now, or, with `false`, none (the shell
 * itself asks). `close` runs when the page is closed.
 */
export function useAskingPage(close: () => void): [PageOverlays | null, (page?: false) => void] {
  const [page, setPage] = useState<PageOverlays | null>(null);
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const closers = page && pages.get(page)?.onClosed;
    if (!closers) return;
    const closed = () => {
      setPage(null);
      latest.current();
    };
    closers.add(closed);
    return () => void closers.delete(closed);
  }, [page]);
  const ask = useCallback((asking?: false) => {
    if (asking === false) return setPage(null);
    const here = [...pages].filter(([overlays]) => overlays.place === "here");
    setPage((here.find(([, { focused }]) => focused()) ?? here[0])?.[0] ?? null);
  }, []);
  return [page, ask];
}

/**
 * For a dialog the window itself asks in (one opened from the sidebar): it closes as a page is left,
 * whichever, since it would stand over the next one. `isOpen` says no while it has words that are not
 * saved, or a request out. In a page the dialog stays with that page, and this does nothing.
 *
 * Returns the `finalFocus` for the dialog's content: once it closed this way the row it was opened from
 * doesn't get the focus back, which the next page has.
 */
export function useCloseOutsidePages(isOpen: boolean, close: () => void): false | undefined {
  const inPage = useContext(PageIdentity) !== undefined;
  const [left, setLeft] = useState(false);
  const [was, setWas] = useState(isOpen);
  if (was !== isOpen) {
    setWas(isOpen);
    if (isOpen) setLeft(false);
  }
  useCloseWithPage(
    () => !inPage && isOpen,
    () => {
      setLeft(true);
      close();
    },
  );
  return left ? false : undefined;
}

/**
 * Has every page's overlays follow it once the change at hand is made: at the end of a commit or of a
 * frame's own work, before that frame is drawn. Several parts of one change can ask.
 */
export function settleOverlays(): void {
  if (asked) return;
  asked = true;
  queueMicrotask(() => {
    asked = false;
    const moving = [...pages].flatMap(([overlays, page]) => {
      const { isNew } = page;
      const to = page.place();
      page.isNew = false;
      return to === overlays.place ? [] : [{ overlays, to, isNew }];
    });
    const closing =
      pressed !== null && pressed.session === sessionOnItsWay()
        ? pressed.open
        : PageOverlays.ofWindow();
    if (moving.some(({ overlays, isNew }) => !isNew && overlays.place === "here")) pressed = null;
    const move = () =>
      moving.forEach(({ overlays, to, isNew }) => overlays.move(to, isNew ? [] : closing));
    // A dialog's own effects (its hold on the scroll and the keyboard) go in this same frame.
    if (moving.some(({ overlays }) => !overlays.isEmpty)) flushSync(move);
    else move();
  });
}

/**
 * Where the page in `slot` is on the screen. While one page stands in for another that is being laid
 * out unseen (page-switch.ts in library/workspace), the one arriving is not there yet.
 */
export function placeOf(
  slot: HTMLElement | null,
  { shown, left }: { shown: boolean; left: boolean },
): PagePlace {
  if (slot?.hasAttribute("data-stands")) return shown && !left ? "here" : "left";
  if (!shown || slot?.closest("[data-page-wait]")) return "away";
  return left ? "left" : "here";
}
