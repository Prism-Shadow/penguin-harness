/**
 * A small window floating in the bottom-right corner over the page: a list the user keeps an eye
 * on while working elsewhere (the downloads), closable, and never part of the layout — opening it,
 * closing it or growing it moves nothing on the page. It is the progress cards' card
 * (progress-toasts.tsx): the same surface, border, radius, shadow and entrance, so the two read
 * as one corner when they stand in the same column.
 *
 * - A fixed width, about 20rem, held inside the window's side margins; across the width at phone
 *   size (the column it stands in spans the window there).
 * - Its height follows its content, up to 40% of the window (and, at phone size, about two list
 *   rows, 14rem), and never more than the room its column leaves it (a column capped in height,
 *   `ProgressToasts`' `place`, shrinks this window first); past that the body scrolls inside
 *   while the header stays.
 *   With `fill` its caller caps it instead: as wide as the box it stands in, as tall as its
 *   content up to that box, and its header drawn low, so that the content gets the room.
 * - The header is one line: the title, then a muted note (a count) cut off rather than wrapped,
 *   then the caller's flat icon buttons, named by their tooltips, and the close cross, which
 *   needs no hint beside the window it closes.
 *
 * In place: the caller stands it where it belongs (the corner column, `ProgressToasts`' `after`,
 * or a gallery board). Only the window takes the pointer. Props only: every word is the caller's.
 */
import type { ReactNode, Ref } from "react";
import { useId } from "react";
import { ICON_SIZE } from "../../../icon-scale";
import { CloseButton } from "../../actions/close-button/close-button";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";

export interface CornerWindowAction {
  /** A stable key among the header's buttons. */
  id: string;
  /** A registry path from `ICONS`. */
  glyph: string;
  /** The accessible name and the tooltip: nothing else on screen says what it does. */
  label: string;
  onClick: () => void;
}

export interface CornerWindowProps {
  /** The header's name for the window; also the window's accessible name. */
  title: string;
  /** A muted note after the title on the same line (a count); null or omitted for none. */
  note?: string | null;
  /** Flat icon buttons before the close cross. */
  actions?: readonly CornerWindowAction[];
  onClose: () => void;
  closeLabel: string;
  /** As tall as the content, up to the caller's own box, rather than up to 40% of the window. */
  fill?: boolean;
  /** The body's scroller, for a caller that scrolls something into view inside it. */
  bodyRef?: Ref<HTMLDivElement>;
  /** The body's height, px, for a caller that cuts it at a row; else its content's. */
  bodyHeight?: number;
  onBodyScroll?: () => void;
  /** Under the body, outside its scroller. */
  footer?: ReactNode;
  children: ReactNode;
  /** Extra attributes for the window's root, for a caller's own hooks (`data-download-panel`). */
  rootProps?: Readonly<Record<`data-${string}`, string>>;
}

export function CornerWindow({
  title,
  note = null,
  actions = [],
  onClose,
  closeLabel,
  fill = false,
  bodyRef,
  bodyHeight,
  onBodyScroll,
  footer,
  children,
  rootProps,
}: CornerWindowProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      data-corner-window=""
      data-presence="enter"
      data-side="bottom"
      {...rootProps}
      className={`pointer-events-auto flex min-h-0 w-full flex-col rounded-lg border border-line bg-overlay shadow-lg ${fill ? "" : "max-h-[min(40dvh,14rem)] sm:max-h-[40dvh] sm:w-[20rem]"}`}
    >
      <header
        className={`flex shrink-0 items-center gap-1 pl-3 pr-1.5 ${fill ? "py-0.5" : "min-h-10 py-1.5"}`}
      >
        <h2
          id={headingId}
          className="flex min-w-0 flex-1 items-baseline gap-1.5 whitespace-nowrap text-sm"
        >
          <span className="shrink-0 font-medium text-fg">{title}</span>
          {note !== null && (
            <>
              {" "}
              <span className="min-w-0 truncate text-xs text-fg-muted tabular-nums">{note}</span>
            </>
          )}
        </h2>
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            aria-label={action.label}
            data-tooltip={action.label}
            onClick={action.onClick}
            className="shrink-0 rounded-control p-1.5 text-fg-subtle transition-colors duration-150 hover:bg-surface-muted hover:text-fg-muted"
          >
            <GlyphIcon d={action.glyph} size={ICON_SIZE.rowLead} className="block" />
          </button>
        ))}
        <CloseButton onClose={onClose} label={closeLabel} className="shrink-0" />
      </header>
      <div
        ref={bodyRef}
        data-corner-scroll=""
        onScroll={onBodyScroll}
        className={`min-h-0 overflow-y-auto border-t border-line-muted ${bodyHeight === undefined ? "flex-1" : "box-content shrink-0"}`}
        style={bodyHeight === undefined ? undefined : { height: bodyHeight }}
      >
        {children}
      </div>
      {footer}
    </section>
  );
}
