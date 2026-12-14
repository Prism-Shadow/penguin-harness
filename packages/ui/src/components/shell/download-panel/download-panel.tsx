/**
 * The downloads, as a docked panel: one list of every file being brought down, each with its own
 * progress, and the way back to it once it lands — the shape of a browser's download list, drawn
 * to fill the box its caller docks it in. The Web App docks it in the app window's dock column on
 * the right (`AppShell`'s `dock`), or, where a window is too narrow for a column, as a band across
 * the bottom of the main column (`placement="bottom"`), at most 40% of the window tall and about
 * two rows (14rem), its list scrolling past that: on a phone the page above it holds a
 * conversation, perhaps with a docked panel of its own, and the band must leave that room.
 *
 * The header is the dock header's shape (dock-frame.tsx): what the panel is, then how many are
 * under way in the muted ink, on one line (at a width dragged narrower than the counts need, the
 * counts are cut off with their whole text in the tooltip — never wrapped), then two flat icon
 * buttons named by their tooltips: the one that clears the finished rows (only when there are any)
 * and the close cross. The clear press is a glyph rather than words so the counts keep the room
 * they need at the default width in either language. Under it, one row per download, the list
 * scrolling inside the panel while the header stays:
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
 *   actions too, so a column held to its narrowest default still has the room for the speed,
 *   the time left and the amount;
 * - its actions at the end of the name's line, flat glyphs named by their tooltips (`GlyphAction`).
 *
 * `revealId` names the row the caller wants seen (the download that just started): when it
 * changes, the list scrolls that row into view. Only the list scrolls — never the page — and the
 * keyboard focus stays where it was, so a download started while typing does not take the caret.
 *
 * Props only: every word is the caller's.
 */
import { useId, useLayoutEffect, useRef } from "react";
import { ICON_GAP, ICON_SIZE } from "../../../icon-scale";
import { GlyphAction } from "../../actions/glyph-action/glyph-action";
import { ProgressBar } from "../../feedback/progress-bar/progress-bar";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { CloseIcon } from "../../icons/marks/marks";
import { DockHeaderButton } from "../dock-frame/dock-frame";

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
  /** Filling a docked column (default), or a band across the bottom of the page, capped in height. */
  placement?: "side" | "bottom";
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

/** Scrolls `list` so the row with this id is whole in view, moving the list alone. */
function revealRow(list: HTMLElement, id: string): void {
  const row = Array.from(list.children).find(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.dataset.downloadId === id,
  );
  if (row === undefined) return;
  const top = row.offsetTop;
  const bottom = top + row.offsetHeight;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
}

export function DownloadPanel({
  title,
  rows,
  listLabel,
  onClose,
  closeLabel,
  counts = null,
  clear = null,
  placement = "side",
  revealId = null,
}: DownloadPanelProps) {
  const headingId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    if (revealId !== null && listRef.current !== null) revealRow(listRef.current, revealId);
  }, [revealId]);
  return (
    <section
      aria-labelledby={headingId}
      data-download-panel=""
      data-placement={placement}
      className={`flex min-h-0 w-full flex-col ${
        placement === "bottom" ? "max-h-[min(40dvh,14rem)] shrink-0 border-t border-line" : "h-full"
      }`}
    >
      <header className="flex min-h-10 shrink-0 items-center gap-2 border-b border-line py-1.5 pl-3 pr-2.5">
        <h2
          id={headingId}
          className="flex min-w-0 flex-1 items-baseline gap-1.5 whitespace-nowrap text-xs"
        >
          <span className="shrink-0 font-medium text-fg">{title}</span>
          {counts !== null && (
            <>
              {" "}
              <span className="min-w-0 truncate text-fg-muted tabular-nums" data-tooltip={counts}>
                {counts}
              </span>
            </>
          )}
        </h2>
        <div className="flex shrink-0 items-center gap-1.5">
          {clear !== null && (
            <DockHeaderButton label={clear.label} onClick={clear.onClick}>
              <GlyphIcon d={ICONS.trash} size={ICON_SIZE.rowLead} />
            </DockHeaderButton>
          )}
          <DockHeaderButton label={closeLabel} onClick={onClose}>
            <CloseIcon size={12} />
          </DockHeaderButton>
        </div>
      </header>
      {rows.length > 0 && (
        <ul
          ref={listRef}
          aria-label={listLabel}
          className="relative min-h-0 flex-1 divide-y divide-line-muted overflow-y-auto"
        >
          {rows.map((row) => (
            <DownloadRow key={row.id} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}
