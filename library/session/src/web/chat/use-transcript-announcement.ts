/**
 * What a screen reader hears of the main conversation, once: a reply that ends or breaks off, and a
 * call that starts to wait. What is there as it mounts is not told.
 */
import { useEffect, useRef, useState } from "react";
import { S } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

import { runEnd } from "./run-end";
import type { PendingApproval } from "./use-session-stream";

export function useTranscriptAnnouncement(
  items: ChatItem[],
  pending: ReadonlyMap<string, PendingApproval>,
  enabled: boolean,
): string {
  const [said, setSaid] = useState("");
  const seenStats = useRef<number | null>(null);
  const seenApprovals = useRef<Set<string> | null>(null);
  let lastStats = -1;
  for (const item of items)
    if (item.kind === "task_stats" && item.id > lastStats) lastStats = item.id;
  const end = items[runEnd(items, false).at]?.kind;
  useEffect(() => {
    if (!enabled) return;
    const words: string[] = [];
    if (seenStats.current !== null && lastStats > seenStats.current) {
      if (end === "abort") words.push(S.chat.announceReplyCut);
      else if (end !== "llm_error" && end !== "reconnect") words.push(S.chat.announceReplyDone);
    }
    seenStats.current = Math.max(seenStats.current ?? -1, lastStats);
    const known = seenApprovals.current;
    const now = new Set(pending.keys());
    if (known !== null) {
      for (const [key, approval] of pending) {
        if (!known.has(key)) words.push(S.chat.announceApproval(approval.toolCall.payload.name));
      }
    }
    seenApprovals.current = now;
    // The same words twice (two replies in a row) still change the region: a trailing
    // no-break space alternates, which a screen reader does not read.
    const text = words.join(". ");
    if (words.length > 0) setSaid((prev) => (prev === text ? `${text}\u00a0` : text));
  }, [enabled, lastStats, end, pending]);
  return said;
}
