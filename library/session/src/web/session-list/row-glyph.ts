/**
 * The one mark a conversation's row carries at its end, the most pressing first: approvals waiting;
 * running or compacting; an unread reply (whether the run did well is not known here); then the
 * standing facts: scheduled, background work, a messaging channel, pinned, the program that opened
 * it. The first two last a moment longer (lasting-mark.ts), so an answer followed by the next
 * question is one wait.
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
