/**
 * The one mark a conversation's row carries at its end, when it has something to say. A row
 * says one thing at a time, the most pressing first:
 *
 *   1. approvals waiting on the person (the one colour on the row, attention);
 *   2. running, then compacting (live work, in the text ink);
 *   3. a run that ended and was not looked at yet, whether it did well or not: the list does not
 *      know, so the mark is a message and no check;
 *   4. the standing facts, last: scheduled to run on its own, background work still running,
 *      relayed to a messaging channel, pinned, and the program that opened it.
 *
 * The first two last for a moment after they are over (lasting-mark.ts), so that an answer followed
 * by the next question is one wait.
 *
 * A row with none of these draws no mark. What the mark leaves unsaid is still one click away:
 * the conversation itself, and its menu.
 */
import type { KubaiIconComponent } from "kubai-icons-react";
import { URGENCY } from "@prismshadow/penguin-web/internal";
import type { SessionActivity, SourceMark, Urgency } from "@prismshadow/penguin-web/internal";

export type RowGlyph =
  | { kind: "approvals"; count: number }
  | { kind: "running" }
  | { kind: "compacting" }
  | { kind: "unread" }
  | { kind: "scheduled"; label: string }
  | { kind: "background"; count: number }
  | { kind: "relay"; label: string }
  | { kind: "pinned" }
  | { kind: "source"; label: string; icon: KubaiIconComponent };

export interface RowGlyphInput {
  approvals: number;
  activity: SessionActivity;
  /** The contributed marks' words (schedules, messaging), empty or absent when off. */
  scheduled?: string | undefined;
  relay?: string | undefined;
  background: number;
  pinned: boolean;
  /** The program that opened it (backgroundSourceMark), or null for a person's own chat. */
  source: SourceMark | null;
}

export function rowGlyph(row: RowGlyphInput): RowGlyph | null {
  if (row.approvals > 0) return { kind: "approvals", count: row.approvals };
  if (row.activity === "running") return { kind: "running" };
  if (row.activity === "compacting") return { kind: "compacting" };
  if (row.activity !== null) return { kind: "unread" };
  if (row.scheduled) return { kind: "scheduled", label: row.scheduled };
  if (row.background > 0) return { kind: "background", count: row.background };
  if (row.relay) return { kind: "relay", label: row.relay };
  if (row.pinned) return { kind: "pinned" };
  if (row.source !== null)
    return { kind: "source", label: row.source.sourceLabel, icon: row.source.sourceIcon };
  return null;
}

/** How much a mark asks of the person. */
export function glyphUrgency(glyph: RowGlyph | null): Urgency {
  if (glyph?.kind === "approvals") return URGENCY.answer;
  const live = glyph?.kind === "running" || glyph?.kind === "compacting";
  return live ? URGENCY.patience : URGENCY.nothing;
}
