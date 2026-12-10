/**
 * The downloads, in the corner: one card listing every file being brought down, each with its own
 * progress, and the way back to it once it lands — the shape of a browser's download bubble, set
 * where the app's other long operations already report (progress-toasts.tsx), in the same card.
 *
 * The header says what the card is and how many are under way, with three controls on its right:
 * a text press that clears the finished rows (only when there are any), a caret that folds the
 * list away to the header alone and back, and the close cross. Under it, one row per download:
 *
 * - a leading mark whose tone says where the download stands (in flight, waiting, landed,
 *   failed, stopped) — the words beside it say it too, so the tone is never the only carrier;
 * - the file's name on one line, cut off with its whole text in the tooltip;
 * - under it, a running row's thin bar across the row's full width, then one line with the
 *   speed and time left at the start and the amount in tabular figures at the end — the bar and
 *   the amount stay put while the speed's words change (the inline transfer line,
 *   `TransferProgress`, would move its bar with every new speed, and the rows' bars would not
 *   line up) — or one line of plain words for every other state: a failure's reason among
 *   them, in the muted ink like the rest (the mark carries the alarm);
 * - its actions at the end, flat glyphs named by their tooltips (`GlyphAction`).
 *
 * The list shows at most three rows, fewer when the card's share of the window (40%) or the room
 * its caller leaves (`room`) holds fewer, and scrolls inside past them. Every row takes the tallest
 * row's height and the scroll snaps to row starts, so the list's bottom edge never cuts a row in
 * half (whole-rows.ts). The card is drawn in place
 * (`floating={false}`: in the progress cards' corner column, `ProgressToasts`' `after`, or on a
 * gallery board), or floating on its own at the bottom right above the page; either way it is a
 * fixed width, across the width at phone size, and only the card takes the pointer. In a column
 * capped in height the card gives way first: its header stays and its list scrolls in what is left.
 *
 * Props only: every word is the caller's.
 */
import { useRef } from "react";
import { ICON_GAP, ICON_SIZE } from "../../../icon-scale";
import { CloseButton } from "../../actions/close-button/close-button";
import { GlyphAction } from "../../actions/glyph-action/glyph-action";
import { TextAction } from "../../actions/text-action/text-action";
import { ProgressBar } from "../../feedback/progress-bar/progress-bar";
import { ChevronFlip } from "../../icons/chevron/chevron";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { useWholeRows } from "./whole-rows";

/** Where a download stands, as the row draws it. */
export type DownloadPhase = "running" | "waiting" | "done" | "failed" | "stopped";

export interface DownloadRowAction {
  /** A stable key within the row (`cancel`, `retry`, `open` …). */
  id: string;
  /** A registry path from `ICONS`. */
  glyph: string;
  /** The accessible name and the tooltip. */
  label: string;
  onClick: () => void;
}

export interface DownloadRowView {
  id: string;
  name: string;
  phase: DownloadPhase;
  /** The row's words under the name: a running row's speed and time left, the state for any other. */
  status: string;
  /** A running row's amount ("3.2 / 9.6 MB"), padded to one width; null before anything counts. */
  amount?: string | null;
  /** A running row's progress, with `max`; omitted while the total is unknown (indeterminate). */
  value?: number;
  max?: number;
  actions: readonly DownloadRowAction[];
}

export interface DownloadPanelProps {
  /** The header's words: what the card is, and how many are under way. */
  title: string;
  rows: readonly DownloadRowView[];
  /** The list's accessible name. */
  listLabel: string;
  expanded: boolean;
  onToggle: () => void;
  /** The caret's name in each state: what pressing it does. */
  toggleLabel: string;
  onClose: () => void;
  closeLabel: string;
  /** The press that clears finished rows; null or omitted when none is finished. */
  clear?: { label: string; onClick: () => void } | null;
  /** Bottom right over the page (default), or in place. */
  floating?: boolean;
  /** The most height, in px, the caller leaves the card; null or omitted for no limit of its own. */
  room?: number | null;
}

/** Each phase's leading mark: its glyph and its ink. */
const MARK: Readonly<Record<DownloadPhase, { glyph: string; ink: string }>> = {
  running: { glyph: ICONS.arrowDownToLine, ink: "text-tone-success-fg" },
  waiting: { glyph: ICONS.hourglass, ink: "text-tone-attention-fg" },
  done: { glyph: ICONS.file, ink: "text-fg-subtle" },
  failed: { glyph: ICONS.alertCircle, ink: "text-tone-danger-fg" },
  stopped: { glyph: ICONS.file, ink: "text-fg-subtle" },
};

function DownloadRow({ row, height }: { row: DownloadRowView; height: number | null }) {
  const mark = MARK[row.phase];
  return (
    <li
      data-download={row.phase}
      className="flex snap-start items-center px-3 py-2"
      style={height === null ? undefined : { minHeight: height }}
    >
      <div data-row-body="" className={`flex min-w-0 flex-1 items-start ${ICON_GAP.menu}`}>
        <span
          className={`flex h-[1lh] shrink-0 items-center text-sm ${mark.ink}`}
          aria-hidden="true"
        >
          <GlyphIcon d={mark.glyph} size={ICON_SIZE.rowLead} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-fg" data-tooltip={row.name}>
            {row.name}
          </p>
          {row.phase === "running" ? (
            <>
              <ProgressBar
                size="xs"
                label={row.name}
                className="mt-1.5"
                {...(row.value !== undefined && row.max !== undefined && row.max > 0
                  ? { value: row.value, max: row.max }
                  : { indeterminate: true })}
              />
              <p className="mt-1 flex items-baseline justify-between gap-2 text-xs text-fg-muted">
                <span className="min-w-0 truncate tabular-nums">{row.status}</span>
                {row.amount != null && (
                  // Figure spaces pad the done figure; `whitespace-pre` keeps them.
                  <span className="shrink-0 whitespace-pre tabular-nums text-fg-subtle">
                    {row.amount}
                  </span>
                )}
              </p>
            </>
          ) : (
            <p className="mt-0.5 break-words text-xs text-fg-muted tabular-nums">{row.status}</p>
          )}
        </div>
        {row.actions.length > 0 && (
          <span className="flex h-[1lh] shrink-0 items-center gap-1.5 text-sm">
            {row.actions.map((action) => (
              <GlyphAction
                key={action.id}
                glyph={action.glyph}
                label={action.label}
                onClick={action.onClick}
              />
            ))}
          </span>
        )}
      </div>
    </li>
  );
}

export function DownloadPanel({
  title,
  rows,
  listLabel,
  expanded,
  onToggle,
  toggleLabel,
  onClose,
  closeLabel,
  clear = null,
  floating = true,
  room = null,
}: DownloadPanelProps) {
  const cardRef = useRef<HTMLElement>(null);
  const listed = expanded && rows.length > 0;
  const fit = useWholeRows(
    cardRef,
    listed ? rows.map((row) => `${row.id}:${row.phase}`).join() : "",
    room,
  );
  const card = (
    <section
      ref={cardRef}
      aria-label={title}
      data-download-panel=""
      className="pointer-events-auto flex min-h-0 w-full flex-col rounded-lg border border-line bg-overlay shadow-lg sm:w-96"
    >
      <header className="flex shrink-0 items-center gap-2 py-1.5 pl-3 pr-1.5">
        <h2 className="min-w-0 flex-1 text-sm font-medium text-pretty text-fg">{title}</h2>
        {clear !== null && (
          <TextAction onClick={clear.onClick} className="px-1 text-xs text-fg-muted hover:text-fg">
            {clear.label}
          </TextAction>
        )}
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-label={toggleLabel}
          data-tooltip={toggleLabel}
          className="flex size-7 shrink-0 items-center justify-center rounded-control text-fg-subtle transition-colors duration-150 hover:text-fg"
        >
          <ChevronFlip up={!expanded} />
        </button>
        <CloseButton onClose={onClose} label={closeLabel} className="shrink-0" />
      </header>
      {listed && (
        <ul
          aria-label={listLabel}
          className="max-h-[40vh] min-h-0 snap-y snap-mandatory divide-y divide-line-muted overflow-y-auto border-t border-line-muted"
          // Whole rows plus the list's own top rule.
          style={fit === null ? undefined : { maxHeight: fit.shown * fit.row + 1 }}
        >
          {rows.map((row) => (
            <DownloadRow key={row.id} row={row} height={fit?.row ?? null} />
          ))}
        </ul>
      )}
    </section>
  );
  if (!floating) return card;
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-toast flex justify-end sm:left-auto">
      {card}
    </div>
  );
}
