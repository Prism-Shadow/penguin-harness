/**
 * The downloads, as a small window floating in the bottom-right corner (`CornerWindow`): one list
 * of every file being brought down, each with its own progress, and the way back to it once it
 * lands — the shape of a browser's download bubble. The Web App stands it in the corner column
 * under the long operations' progress cards, over the page and clear of the composer; it never
 * takes room from the page. Its height follows the rows up to the window's cap, the list
 * scrolling inside past that.
 *
 * The header is the window's: what it is, then how many are under way in the muted ink, on one
 * line (cut off rather than wrapped, whole in the tooltip when cut), then a flat icon button that
 * clears the finished rows (only when there are any) and the close cross. Under it, one row per
 * download:
 *
 * - a leading mark whose tone says where the download stands (in flight, waiting, landed,
 *   failed, stopped) — the words beside it say it too, so the tone is never the only carrier;
 * - the file's name on one line, cut off with its whole text in the tooltip;
 * - under it, a running row's thin bar across the row's full width, then one line with the
 *   speed and time left at the start and the amount in tabular figures at the end — the bar and
 *   the amount stay put while the speed's words change (the inline transfer line,
 *   `TransferProgress`, would move its bar with every new speed, and the rows' bars would not
 *   line up) — or one line of plain words for every other state: a failure's reason among
 *   them, in the muted ink like the rest (the mark carries the alarm). Both run under the
 *   actions too, so the window's fixed width has the room for the speed, the time left and the
 *   amount;
 * - its actions at the end of the name's line, flat glyphs named by their tooltips (`GlyphAction`).
 *
 * `revealId` names the row the caller wants seen (the download that just started): when it
 * changes, the list scrolls that row into view. Only the list scrolls — never the page — and the
 * keyboard focus stays where it was, so a download started while typing does not take the caret.
 *
 * Props only: every word is the caller's.
 */
import { useLayoutEffect, useRef } from "react";
import { ICON_GAP, ICON_SIZE } from "../../../icon-scale";
import { GlyphAction } from "../../actions/glyph-action/glyph-action";
import { ProgressBar } from "../../feedback/progress-bar/progress-bar";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { CornerWindow } from "../corner-window/corner-window";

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
  /** The header's name for the panel. */
  title: string;
  /** How many are under way, beside the title in the muted ink; null or omitted for none. */
  counts?: string | null;
  rows: readonly DownloadRowView[];
  /** The list's accessible name. */
  listLabel: string;
  onClose: () => void;
  closeLabel: string;
  /** The press that clears finished rows; null or omitted when none is finished. */
  clear?: { label: string; onClick: () => void } | null;
  /** The row to scroll into view whenever this changes (the newest download); null for none. */
  revealId?: string | null;
}

/** Each phase's leading mark: its glyph and its ink. */
const MARK: Readonly<Record<DownloadPhase, { glyph: string; ink: string }>> = {
  running: { glyph: ICONS.arrowDownToLine, ink: "text-tone-success-fg" },
  waiting: { glyph: ICONS.hourglass, ink: "text-tone-attention-fg" },
  done: { glyph: ICONS.file, ink: "text-fg-subtle" },
  failed: { glyph: ICONS.alertCircle, ink: "text-tone-danger-fg" },
  stopped: { glyph: ICONS.file, ink: "text-fg-subtle" },
};

function DownloadRow({ row }: { row: DownloadRowView }) {
  const mark = MARK[row.phase];
  return (
    <li data-download={row.phase} data-download-id={row.id} className="flex items-center px-3 py-2">
      <div data-row-body="" className={`flex min-w-0 flex-1 items-start ${ICON_GAP.menu}`}>
        <span
          className={`flex h-[1lh] shrink-0 items-center text-sm ${mark.ink}`}
          aria-hidden="true"
        >
          <GlyphIcon d={mark.glyph} size={ICON_SIZE.rowLead} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1 truncate text-sm text-fg" data-tooltip={row.name}>
              {row.name}
            </p>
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
      </div>
    </li>
  );
}

/** Scrolls `scroller` so the row with this id is whole in view, moving the scroller alone. */
function revealRow(scroller: HTMLElement, id: string): void {
  const row = Array.from(scroller.querySelectorAll<HTMLElement>("[data-download-id]")).find(
    (child) => child.dataset.downloadId === id,
  );
  if (row === undefined) return;
  const view = scroller.getBoundingClientRect();
  const box = row.getBoundingClientRect();
  if (box.top < view.top) scroller.scrollTop -= view.top - box.top;
  else if (box.bottom > view.bottom) scroller.scrollTop += box.bottom - view.bottom;
}

export function DownloadPanel({
  title,
  rows,
  listLabel,
  onClose,
  closeLabel,
  counts = null,
  clear = null,
  revealId = null,
}: DownloadPanelProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (revealId !== null && bodyRef.current !== null) revealRow(bodyRef.current, revealId);
  }, [revealId]);
  return (
    <CornerWindow
      title={title}
      note={counts}
      actions={clear === null ? [] : [{ id: "clear", glyph: ICONS.trash, ...clear }]}
      onClose={onClose}
      closeLabel={closeLabel}
      bodyRef={bodyRef}
      rootProps={{ "data-download-panel": "" }}
    >
      {rows.length > 0 && (
        <ul aria-label={listLabel} className="divide-y divide-line-muted">
          {rows.map((row) => (
            <DownloadRow key={row.id} row={row} />
          ))}
        </ul>
      )}
    </CornerWindow>
  );
}
