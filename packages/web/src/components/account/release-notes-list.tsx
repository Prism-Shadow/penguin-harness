/**
 * Settings › General's release notes: every released version's lines, newest first, with only the
 * newest shown — the page is opened to see what this release brought, and the rest of the
 * history is one click away. The earlier versions sit behind the kit's `Fold` (`aria-expanded`,
 * `aria-controls`). Its panel stays mounted (`keepMounted`, hidden) while folded, so
 * `aria-controls` always resolves, and its notes render only while it is open, because a focus
 * trap may count every focusable element in the panel, hidden or not. A
 * running version older than the newest note (a dev build) is folded with the rest, still
 * carrying the current-version pill. The heading's count is every version's. It is an inset card
 * under its heading: the newest version, then the fold of the rest.
 *
 * Stateless: the page owns the fold and starts it closed each time it is entered, and a test
 * reads both states from static markup.
 */
import {
  Badge,
  Fold,
  FoldContent,
  FoldTrigger,
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
} from "@prismshadow/penguin-kit";
import { formatYearMonthDay } from "../../lib/format";
import { noteLines, releaseNotesNewestFirst, type ReleaseNote } from "../../lib/release-notes";

import { S } from "../../lib/strings";

export function ReleaseNotesList({
  notes,
  currentVersion,
  locale,
  expanded,
  onToggle,
  panelId,
}: {
  /** The notes in any order; the bundled ones when omitted. */
  notes?: readonly ReleaseNote[];
  /** The running version, whose entry is marked. */
  currentVersion: string | null;
  locale: "zh" | "en";
  /** The earlier versions are unfolded. */
  expanded: boolean;
  onToggle: () => void;
  /** The folded panel's id, which the fold's `aria-controls` names. */
  panelId: string;
}) {
  const sorted = releaseNotesNewestFirst(notes);
  const [newest, ...earlier] = sorted;
  const item = (note: ReleaseNote) => (
    <NoteItem
      key={note.version}
      note={note}
      current={note.version === currentVersion}
      locale={locale}
    />
  );
  return (
    <InsetGroup>
      <InsetGroupLabel>
        {S.appInfo.releaseNotes}
        <span className="ms-1.5 font-normal text-muted-foreground tabular-nums">
          {sorted.length}
        </span>
      </InsetGroupLabel>
      <InsetGroupContent>
        {newest !== undefined && <ol className="px-4 py-3">{item(newest)}</ol>}
        {earlier.length > 0 && (
          <Fold open={expanded} onOpenChange={() => onToggle()} className="px-4 py-2">
            <FoldTrigger>{S.appInfo.earlierVersions(earlier.length)}</FoldTrigger>
            <FoldContent keepMounted id={panelId} render={<ol />} className="mt-2 divide-y pb-2">
              {expanded && earlier.map(item)}
            </FoldContent>
          </Fold>
        )}
      </InsetGroupContent>
    </InsetGroup>
  );
}

/** One version: its number (and the current-version pill), its date, and its lines. */
function NoteItem({
  note,
  current,
  locale,
}: {
  note: ReleaseNote;
  current: boolean;
  locale: "zh" | "en";
}) {
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          {`v${note.version}`}
          {current && <Badge variant="secondary">{S.appInfo.current}</Badge>}
        </h3>
        <span className="shrink-0 text-xs text-muted-foreground">
          {formatYearMonthDay(note.date, locale)}
        </span>
      </div>
      <ul className="mt-1.5 list-disc space-y-1 ps-5 text-sm text-muted-foreground @max-md:text-balance">
        {noteLines(note, locale).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </li>
  );
}
