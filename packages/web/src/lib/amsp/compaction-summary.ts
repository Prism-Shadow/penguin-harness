/**
 * Display text for a compaction row's expandable body: the summary the compaction request
 * wrote, with the `[summary]` tags stripped (the hand-over a row shows in its place is
 * context-opening.ts's); and what the row reads off its end.
 *
 * Split out of the banner component so it can be unit-tested (the Web test suite runs in a
 * node environment and renders no React). Extraction uses core's own lenient extractor, so
 * what the row shows is what the engine would adopt: the first non-empty tag pair, else the
 * text left after stripping empty tags, else the raw output verbatim — a summary still
 * mid-stream (opening tag written, closing tag not yet) therefore reads as plain text
 * rather than disappearing until the model closes the block.
 */
import { extractCarriedUserRequest, extractSummary } from "@prismshadow/amsp/markers";
import { handoverNoteText } from "./context-opening";
import type { ChatItem, CompactionItem } from "./stream-model";

const RESTORED_OR_FOCUS_HEADING_RE =
  /(?:^|\n)## (?:Recent user requests|Restored workspace files|Session scratchpad|Running background tasks|Compaction focus)\b/;

function cleanHealthyOpeningDetail(rawOpening: string): string {
  const { openingWithoutCarried } = extractCarriedUserRequest(rawOpening);
  if (openingWithoutCarried.trim() === "") return "";
  const body = handoverNoteText(openingWithoutCarried);
  const lines = body.split("\n");
  while (lines.length > 0) {
    const last = lines[lines.length - 1]!.trim();
    if (
      last === "" ||
      last.startsWith("Trace file ") ||
      last.startsWith("Retained context slice: ")
    ) {
      lines.pop();
      continue;
    }
    break;
  }
  return lines.join("\n").trim();
}

export function compactionResultVisible(
  item: Partial<Pick<CompactionItem, "mode">> &
    Pick<
      CompactionItem,
      | "summaryText"
      | "openingDetail"
      | "summaryStartedAtMs"
      | "running"
      | "status"
      | "errorCode"
      | "errorMessage"
      | "handover"
    >,
): boolean {
  if (compactionSummaryText(item) !== "") return true;
  if (item.mode === "discard") return false;
  if (item.summaryStartedAtMs !== undefined) return true;
  return !item.running && item.status === "completed" && !compactionDegraded(item);
}

export function compactionSummaryText(
  item: Pick<CompactionItem, "summaryText" | "openingDetail">,
): string {
  const streamed = item.summaryText ? extractSummary(item.summaryText).trim() : "";
  if (streamed !== "") {
    if (item.openingDetail && RESTORED_OR_FOCUS_HEADING_RE.test(item.openingDetail.text)) {
      const enriched = cleanHealthyOpeningDetail(item.openingDetail.text);
      if (enriched !== "") return enriched;
    }
    return streamed;
  }
  if (item.openingDetail) {
    return cleanHealthyOpeningDetail(item.openingDetail.text);
  }
  return "";
}

/**
 * A compaction that completed without a full summary: a `completed` end carrying the error pair,
 * or a row holding a hand-over in the summary's place — the row of a switch whose current model
 * could not be reached is that hand-over alone, with no end to carry a pair.
 */
export function compactionDegraded(
  item: Pick<CompactionItem, "status" | "errorCode" | "errorMessage" | "handover">,
): boolean {
  return (
    item.status === "completed" &&
    (item.errorCode !== undefined || item.errorMessage !== undefined || item.handover !== undefined)
  );
}

/**
 * For a row that completed without a full summary (compactionDegraded): whether the model it
 * left was asked for one. Such a row with no error pair is a switch's hand-over that sent that
 * model no compaction request.
 */
export function compactionSummaryAsked(
  item: Pick<CompactionItem, "errorCode" | "errorMessage">,
): boolean {
  return item.errorCode !== undefined || item.errorMessage !== undefined;
}

/**
 * A degraded completion for want of room under the model's window (`rejected`,
 * `output_truncated`): fixed by correcting the window or lowering the threshold, which the row's
 * mark then advises.
 */
export function compactionShortOfRoom(
  item: Pick<CompactionItem, "status" | "errorCode" | "errorMessage" | "handover">,
): boolean {
  return (
    compactionDegraded(item) &&
    (item.errorCode === "rejected" || item.errorCode === "output_truncated")
  );
}

/** The Session's latest compaction when a refusal forced it. */
export interface RefusalHandoff {
  /** Its begin time, which the live stream and the Trace agree on: what a dismissal is keyed by. */
  occurrence: string;
  /** The compaction row the refusal forced; its error pair is the refused request's. */
  item: CompactionItem;
}

/**
 * The Session's latest compaction row when a refusal forced it (a degraded end with `rejected`).
 * Null otherwise — so any later compaction, ended any other way, takes it down.
 */
export function refusalHandoff(items: readonly ChatItem[]): RefusalHandoff | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind !== "compaction") continue;
    if (!compactionDegraded(item) || item.errorCode !== "rejected") return null;
    return {
      occurrence: item.beginTsMs !== undefined ? String(item.beginTsMs) : `#${item.id}`,
      item,
    };
  }
  return null;
}
