/**
 * Why a compaction completed without a full summary, in the words its row says it twice: the
 * degraded status mark's tooltip and accessible name, and the opening lines of a model switch's
 * hand-over section, which must not tell the reason differently from the mark above it.
 */
import {
  S,
  compactionShortOfRoom,
  compactionSummaryAsked,
} from "@prismshadow/penguin-web/internal";
import type { CompactionItem } from "@prismshadow/penguin-web/internal";
import { failureWhat } from "./failure-help";

/**
 * The reason, one line per part. The cause is said as the retry line says it, so the row and the
 * line above it name a refusal the same way; a switch that asked the model it left for nothing
 * says that instead.
 */
export function compactionDegradedText(item: CompactionItem): string {
  let why: string | null = null;
  if (!compactionSummaryAsked(item)) why = S.chat.compactionHandoverUnasked;
  else if (item.errorCode !== undefined) {
    const { errorCode, errorMessage: message, model } = item;
    why = failureWhat({ errorCode, message, model });
  }
  return S.chat.compactionDegradedHint(why, item.errorMessage, compactionShortOfRoom(item));
}
