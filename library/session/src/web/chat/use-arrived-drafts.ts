/**
 * The drafts in the sidebar whose message is in its conversation all the same: the page was loaded
 * again, or closed, before the draft had left with it. Each is asked after once (sent-draft.ts)
 * and goes from the list. The one on screen sees to that itself, and takes the person along
 * (body/draft-view.tsx).
 */
import { useEffect, useRef } from "react";
import type { DraftSessionEntry } from "./draft-sessions";
import { landedAt, takeSentFromDraft, whereArrived } from "./sent-draft";

export function useArrivedDrafts(
  userId: string | null,
  projectId: string | null,
  drafts: readonly DraftSessionEntry[],
  /** The conversation or draft on screen. */
  openId: string | null,
): void {
  const asked = useRef(new Set<string>());
  const open = useRef(openId);
  open.current = openId;
  useEffect(() => {
    if (userId === null || projectId === null) return;
    for (const { id, draft } of drafts) {
      const mark = draft.sending;
      if (mark === undefined || id === open.current || asked.current.has(mark.sentAt)) continue;
      asked.current.add(mark.sentAt);
      void whereArrived(mark).then((fate) => {
        if (landedAt(fate) === null || id === open.current) return;
        takeSentFromDraft(userId, projectId, id, mark);
      });
    }
  }, [userId, projectId, drafts]);
}
