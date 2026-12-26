/**
 * The cover that stands over a surface while what the surface works on is out of reach — a
 * conversation's machine — in place of what the surface would show: one look wherever it
 * stands, so the input box and the panels beside it say the same thing in the same words.
 *
 * - `AwayCover` lays the words out, centred: a title saying what is happening, the live status
 *   under it (the shared retry row, with its presses, or a row of text actions), and a muted
 *   note. Every word and every press is the caller's.
 * - `CoveredPane` lays a cover over a pane that fills its box (a dock's panel bodies): the pane
 *   stays mounted and keeps its size, laid out but neither drawn nor reachable — out of the Tab
 *   order and the accessibility tree, and inert to the pointer — so nothing behind the cover
 *   flashes through or is lost (a terminal's scrollback, a half-written file), and the cover's
 *   words take the pane's own surface, following the corners of the box it stands in. With no
 *   cover the pane is exactly itself.
 * - `useCoverFocus` is how focus crosses a cover's coming and going, for any surface that lays
 *   one over content it keeps mounted (`CoveredPane`, the composer card's `cover`).
 *
 * Both covers' slots are polite live regions present from the first paint, so a cover is
 * announced when it comes and its words when they change.
 */
import { useLayoutEffect, useRef } from "react";
import type { FocusEvent, ReactNode, RefObject } from "react";
import { FOCUSABLE_SELECTOR } from "../../overlays/esc-layers/esc-layers";

/**
 * The words a cover holds, centred on the surface it covers: a title saying what is happening,
 * the live status under it (the shared retry row, with its presses), and a muted note.
 */
export function AwayCover({
  title,
  status,
  note,
}: {
  /** What is happening, in one line. */
  title: string;
  /** The live status and its presses: the shared retry row, or a row of text actions. */
  status?: ReactNode;
  /** A muted line under them; absent for none. */
  note?: string | null;
}) {
  return (
    <div className="flex max-w-full flex-col items-center gap-1 px-3 text-center text-sm">
      <p className="max-w-full text-balance break-words font-medium text-fg">{title}</p>
      {status}
      {note !== undefined && note !== null && (
        <p className="max-w-full text-balance break-words text-xs text-fg-muted">{note}</p>
      )}
    </div>
  );
}

/** Whether a cover slot was handed something to show. */
export function hasCover(cover: ReactNode): boolean {
  return cover !== undefined && cover !== null && cover !== false;
}

/**
 * A pane with a cover laid over it while `cover` is given (`AwayCover`); absent or null, the pane
 * as it is. The root is the pane's box: `className` sizes it in its parent (a flex child takes
 * `min-h-0 flex-1`), and the pane inside fills it.
 */
export function CoveredPane({
  cover,
  className = "",
  children,
}: {
  /** What stands over the pane while it cannot be used; absent or null while it can. */
  cover?: ReactNode;
  className?: string;
  /** The pane. It stays mounted whether covered or not. */
  children: ReactNode;
}) {
  const covered = hasCover(cover);
  const paneRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const focus = useCoverFocus(covered, paneRef, coverRef);
  return (
    <div
      data-slot="covered-pane"
      {...(covered ? { "data-covered": "" } : {})}
      className={`relative rounded-[inherit] ${className}`}
    >
      <div ref={paneRef} inert={covered} className={`h-full ${covered ? "invisible" : ""}`}>
        {children}
      </div>
      <div
        ref={coverRef}
        data-slot="cover"
        role="status"
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
        tabIndex={covered ? -1 : undefined}
        className={`absolute inset-0 flex items-center justify-center rounded-[inherit] focus:outline-none ${
          covered ? "overflow-y-auto bg-canvas px-4 py-6" : "pointer-events-none"
        }`}
      >
        {covered && <div className="m-auto w-full max-w-xl">{cover}</div>}
      </div>
    </div>
  );
}

/**
 * Focus across a cover's coming and going. Focus in the covered content when a cover comes moves
 * to the cover's first control (or the cover itself, when it offers none): the content is no
 * longer drawn, and a hidden control drops focus to the page. While the cover holds focus, a
 * control removed as the words change hands focus to the cover's first one. Focus in the cover
 * when it goes returns to `restore()` — or, without one, to what had it in the content when the
 * cover came, while that is still there. Focus anywhere else is never taken.
 */
export function useCoverFocus(
  covered: boolean,
  contentRef: RefObject<HTMLElement | null>,
  coverRef: RefObject<HTMLElement | null>,
  restore?: () => HTMLElement | null | undefined,
) {
  const was = useRef(covered);
  /** What in the cover has focus — or had it when it was removed, which is the cover's to mend. */
  const held = useRef<Element | null>(null);
  /** What had focus in the content when the cover came. */
  const left = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const cover = coverRef.current;
    const content = contentRef.current;
    const active = document.activeElement;
    const lost = active === null || active === document.body || active === cover;
    const first = () =>
      cover?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ?? (covered ? cover : null);
    if (covered && !was.current) {
      if (content !== null && active !== null && content.contains(active)) {
        left.current = active instanceof HTMLElement ? active : null;
        first()?.focus();
      }
    } else if (covered) {
      if (held.current !== null && !held.current.isConnected && lost) first()?.focus();
    } else if (was.current && held.current !== null && lost) {
      const before = left.current;
      const back =
        restore?.() ??
        (before !== null && before.isConnected && content?.contains(before) === true
          ? before
          : null);
      back?.focus();
    }
    if (!covered) {
      held.current = null;
      left.current = null;
    }
    was.current = covered;
  });
  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      held.current = event.target;
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      const leaving = event.target;
      // Settled after the commit that may be removing it: a control removed while it held focus
      // stays held for the commit to mend; focus the reader moved elsewhere is let go.
      queueMicrotask(() => {
        if (held.current !== leaving || !leaving.isConnected) return;
        if (coverRef.current?.contains(document.activeElement) !== true) held.current = null;
      });
    },
  };
}
