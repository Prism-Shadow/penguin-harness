/**
 * A new conversation's draft in this browser, by person and Project: the one behind New chat, or
 * one parked in the sidebar. A pick is written at once, the text a moment after the last key, and
 * at once when the page goes or is about to be parked.
 *
 * A prompt that "Create with AI" composed is nobody's words: left unedited and unsent, it goes with
 * the page.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { randomHex } from "@prismshadow/penguin-web/internal";

import {
  clearDraft,
  draftKey,
  saveDraft,
  type DraftCache,
  type DraftGoal,
  type SendingMark,
} from "../draft-cache";
import { DRAFT_FLUSH_EVENT, saveDraftSession } from "../draft-sessions";
import { onPageLeave } from "../on-page-leave";
import { latestMark, markAfterEdit } from "../sent-draft";

const SAVE_DEBOUNCE_MS = 300;

/** What the person writes, as it is now; the page isn't drawn again for it. */
export interface Written {
  /** Names the draft until it is sent, in every window that shows it. */
  id: string;
  text: string;
  skills: string[];
  goal: DraftGoal | undefined;
  /** The message on its way out of it. */
  sending: SendingMark | null;
  aiPrefill: boolean;
}

export function useKeptDraft(
  userId: string | null,
  projectId: string,
  /** A parked draft's id. */
  draftId: string | undefined,
  cached: DraftCache,
  /** What is picked on the page. */
  picks: Omit<DraftCache, "id" | "text" | "skills" | "goal" | "sending" | "aiPrefill">,
) {
  const written = useRef<Written>(null!);
  written.current ??= {
    id: cached.id ?? randomHex(16),
    text: cached.text ?? "",
    skills: cached.skills ?? [],
    goal: cached.goal,
    sending: cached.sending ?? null,
    aiPrefill: cached.aiPrefill === true,
  };
  const timer = useRef<number | null>(null);
  const latest = useRef<{ save: () => void; modelRef: ModelRefDto | undefined }>(null!);
  latest.current = {
    modelRef: picks.modelRef,
    save: () => {
      if (!userId) return;
      const { id, text, skills, goal, sending, aiPrefill } = written.current;
      const draft: DraftCache = {
        id,
        text,
        ...picks,
        ...(skills.length > 0 && { skills }),
        ...(goal && { goal }),
        ...(aiPrefill && { aiPrefill }),
        ...(sending && { sending: latestMark(sending) }),
      };
      if (draftId !== undefined) saveDraftSession(userId, projectId, draftId, draft);
      else saveDraft(draftKey(userId, projectId), draft);
    },
  };

  const kept = useMemo(() => {
    /** The text's pending write is not needed any more. */
    const cancel = () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
    };
    const save = () => {
      cancel();
      latest.current.save();
    };
    return {
      cancel,
      save,
      flush: () => {
        if (timer.current !== null) save();
      },
      onTextChange: (text: string, editedAt?: number) => {
        const now = written.current;
        now.text = text;
        now.sending = markAfterEdit(now.sending, text, editedAt);
        // What is written from here on is another draft than the one other windows may show.
        if (text === "") now.id = randomHex(16);
        now.aiPrefill = false;
        cancel();
        timer.current = window.setTimeout(save, SAVE_DEBOUNCE_MS);
      },
      onSkillsChange: (skills: string[]) => {
        written.current.skills = skills;
        save();
      },
      onGoalChange: (goal: DraftGoal | undefined) => {
        if (JSON.stringify(goal) === JSON.stringify(written.current.goal)) return;
        written.current.goal = goal;
        save();
      },
    };
  }, []);

  const picked = JSON.stringify(picks);
  useEffect(kept.save, [kept, picked, userId, projectId, draftId]);
  // `parkActiveDraft` reads the stored draft right after its event: the last keys must be in it, and
  // nothing left for this page to write back afterwards.
  useEffect(() => {
    window.addEventListener(DRAFT_FLUSH_EVENT, kept.flush);
    const stop = onPageLeave(kept.flush);
    return () => {
      window.removeEventListener(DRAFT_FLUSH_EVENT, kept.flush);
      stop();
    };
  }, [kept]);
  useEffect(
    () => () => {
      if (!written.current.aiPrefill) return kept.flush();
      if (!userId) return;
      // As after a send: the next new chat has the model, and nothing else.
      const { modelRef } = latest.current;
      if (modelRef) saveDraft(draftKey(userId, projectId), { modelRef });
      else clearDraft(draftKey(userId, projectId));
    },
    [kept, userId, projectId],
  );
  return { written, ...kept };
}
