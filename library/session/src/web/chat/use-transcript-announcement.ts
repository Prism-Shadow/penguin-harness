/**
 * What a screen reader hears of the main conversation, once: a reply that ends or breaks off, and a
 * call that waits, in the words of its card. A reply that is there as it mounts is not told. A
 * question is: the first of a new conversation can come before its transcript.
 */
import { useEffect, useRef, useState } from "react";
import { S, shownRequest } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

import { runEnd } from "./run-end";
import type { PendingApproval } from "./use-session-stream";

/** The question over a waiting call's card, as text. */
function askedOf({ toolCall }: PendingApproval): string {
  const { name: tool, arguments: args } = toolCall.payload;
  const { before, name, after } = shownRequest(tool, args).question;
  const drawn = (name ?? []).map((piece) => (typeof piece === "string" ? piece : piece.mark));
  return before + drawn.join("") + after;
}

export function useTranscriptAnnouncement(
  items: ChatItem[],
  pending: ReadonlyMap<string, PendingApproval>,
  enabled: boolean,
): string {
  const [said, setSaid] = useState("");
  const seenStats = useRef<number | null>(null);
  const seenApprovals = useRef<ReadonlySet<string>>(new Set());
  let lastStats = -1;
  for (const item of items)
    if (item.kind === "task_stats" && item.id > lastStats) lastStats = item.id;
  const end = items[runEnd(items, false).at]?.kind;
  // The stream changes the Map in place: only the questions in it say that it is another one. The
  // same call asked again is a question of its own.
  const asked = [...pending].map(([key, { id }]) => `${key} ${id ?? ""}`).join("\n");
  useEffect(() => {
    if (!enabled) return;
    const words: string[] = [];
    if (seenStats.current !== null && lastStats > seenStats.current) {
      if (end === "abort") words.push(S.chat.announceReplyCut);
      else if (end !== "llm_error" && end !== "reconnect") words.push(S.chat.announceReplyDone);
    }
    seenStats.current = Math.max(seenStats.current ?? -1, lastStats);
    const known = seenApprovals.current;
    const questions = [...pending.values()];
    const now = asked.split("\n");
    questions.forEach((question, at) => {
      if (!known.has(now[at]!)) words.push(S.chat.announceApproval(askedOf(question)));
    });
    seenApprovals.current = new Set(now);
    // The same words twice (two replies in a row) still change the region: a trailing
    // no-break space alternates, which a screen reader does not read.
    const text = words.join(". ").replace(/([?？])\. /g, "$1 ");
    if (words.length > 0) setSaid((prev) => (prev === text ? `${text}\u00a0` : text));
  }, [enabled, lastStats, end, pending, asked]);
  return said;
}
