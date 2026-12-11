/**
 * The App info dialog's release notes: every released version's lines, newest first, with only
 * the newest shown — the dialog is opened to see what this release brought, and the rest of the
 * history is one click away. The earlier versions sit behind a fold: the WAI-ARIA disclosure, a
 * real button with `aria-expanded` and `aria-controls`. Its panel stays mounted (and `hidden`)
 * while folded, so `aria-controls` always resolves, and its notes render only while it is open,
 * because the dialog's focus trap counts every focusable element in the panel, hidden or not. A
 * running version older than the newest note (a dev build) is folded with the rest, still
 * carrying the current-version pill. The section's count is every version's.
 *
 * Stateless: the dialog owns the fold and starts it closed on every opening, and a test reads
 * both states from static markup.
 */
import {
  Badge,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
} from "@prismshadow/penguin-kit";
import { FoldToggle } from "./fold-toggle";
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
    <Section>
      <SectionHeader>
        <SectionTitle render={<h3 />}>
          {S.appInfo.releaseNotes}
          <span className="ms-1.5 font-normal text-muted-foreground tabular-nums">
            {sorted.length}
          </span>
        </SectionTitle>
      </SectionHeader>
      <SectionContent>
        {newest !== undefined && <ol>{item(newest)}</ol>}
        {earlier.length > 0 && (
          <>
            <FoldToggle expanded={expanded} onToggle={onToggle} panelId={panelId} className="mt-3">
              {S.appInfo.earlierVersions(earlier.length)}
            </FoldToggle>
            <ol id={panelId} hidden={!expanded} className="mt-3 divide-y">
              {expanded && earlier.map(item)}
            </ol>
          </>
        )}
      </SectionContent>
    </Section>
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
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="flex items-center gap-2 text-sm font-medium">
          {`v${note.version}`}
          {current && <Badge variant="secondary">{S.appInfo.current}</Badge>}
        </h4>
        <span className="shrink-0 text-xs text-muted-foreground">
          {formatYearMonthDay(note.date, locale)}
        </span>
      </div>
      <ul className="mt-1.5 list-disc space-y-1 ps-5 text-sm text-muted-foreground">
        {noteLines(note, locale).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </li>
  );
}
