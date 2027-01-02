/**
 * A stretch of transcript rows that are a record rather than something said to the reader (what
 * the harness started by itself and nobody has to act on), folded into one quiet line: a mark, one
 * sentence with a count that goes up in place, and the step being worked on while there is one.
 * Opened, the rows stand below it exactly as they do without it.
 *
 * It wraps the rows from the first one on. While there is only one (`folded` unset) that row is
 * shown as it is; when a second makes it a stretch, the line takes the first row's place at the
 * same height. The line never opens by itself: only the reader opens it, and it stays as he left
 * it while rows join at either end. If he had opened the first row before the line came, the
 * stretch starts open and that row keeps its state.
 *
 * The head is the activity card's own, in its settled ink whatever is going on, so the line does
 * not flash each time a step starts and ends; only its mark turns. It is not sticky: the rows'
 * own heads pin in the scrollport, and two heads would fight over one place.
 */
import { useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { StatusIcon } from "../../icons/status-icon/status-icon";
import {
  ActivityMarkSlot,
  ActivityProgress,
  ActivityToggle,
  DISCLOSURE_HEADER_ROW_CLASS,
  DISCLOSURE_HEADER_TITLE_CLASS,
} from "../../layout/disclosure-row/disclosure-row";
import { Fold } from "../../layout/fold/fold";

export interface ActivityStretchProps {
  /** Draw the line. Unset, the rows show as they are (there is only one). */
  folded: boolean;
  /** The line's sentence, its count included ("Background work: 6 steps finished"). */
  title: string;
  /** A step of the stretch is being worked on right now: the mark turns, and `detail` shows. */
  active?: boolean;
  /** What is being worked on; truncated, with the full text as its tooltip. */
  detail?: string | undefined;
  /** Open for a search of the transcript, without touching what the reader chose. */
  reveal?: boolean;
  /** Stands in for the rows while they are folded away (jump targets); takes no space. */
  marks?: ReactNode;
  /** The rows. */
  children: ReactNode;
}

export function ActivityStretch({
  folded,
  title,
  active = false,
  detail,
  reveal = false,
  marks,
  children,
}: ActivityStretchProps) {
  const [open, setOpen] = useState(false);
  /** The reader has the only row open: the stretch it becomes part of starts open. */
  const rowOpen = useRef(false);
  const [was, setWas] = useState({ folded, body: 0 });
  // A new body mounts closed, where the old one would fold away under the head it made room for.
  if (was.folded !== folded) {
    const keep = !folded || rowOpen.current;
    setWas({ folded, body: keep ? was.body : was.body + 1 });
    setOpen(folded && rowOpen.current);
  }
  const shown = !folded || open || reveal;

  /** Follows the only row's own disclosure: its head is the first thing in it that opens. */
  const noteRow = (event: MouseEvent<HTMLDivElement>): void => {
    if (folded || !(event.target instanceof Element)) return;
    const head = event.currentTarget.querySelector("[aria-expanded]");
    if (head === null || !event.currentTarget.contains(event.target)) return;
    rowOpen.current = head.contains(event.target)
      ? head.getAttribute("aria-expanded") !== "true"
      : head.getAttribute("aria-expanded") === "true";
  };

  return (
    <div data-stretch={folded ? (shown ? "open" : "closed") : undefined} onClickCapture={noteRow}>
      {folded && (
        <div className="ui-frame my-2 overflow-clip rounded-md border border-line bg-surface">
          <button
            type="button"
            data-slot="head"
            data-kind="event"
            data-state="done"
            aria-expanded={shown}
            onClick={() => setOpen(!shown)}
            className={`ui-activity ${DISCLOSURE_HEADER_ROW_CLASS} min-w-0`}
          >
            <ActivityMarkSlot mark={<StatusIcon state={active ? "running" : "done"} />} />
            <span data-slot="label" className={`${DISCLOSURE_HEADER_TITLE_CLASS} text-fg-muted`}>
              {title}
            </span>
            {active && detail !== undefined && (
              <span
                data-slot="detail"
                data-tooltip={detail}
                className="min-w-0 truncate text-xs text-fg-subtle"
              >
                {detail}
              </span>
            )}
            <ActivityProgress running={active} />
            <ActivityToggle open={shown} />
            <span className="min-w-0 flex-1" />
          </button>
        </div>
      )}
      {!shown && marks}
      {/* Without a line the body is no box of its own: a grid would keep the only row's margins from
          collapsing with its neighbours', and the line would then stand higher than the row did. */}
      <Fold
        key={was.body}
        open={shown}
        className={folded ? "" : "block!"}
        bodyClassName={folded ? "ps-4" : ""}
      >
        {children}
      </Fold>
    </div>
  );
}
