/**
 * A new conversation's draft in this browser, by person and Project: the one behind New chat, or
 * one parked in the sidebar. All of it is written at once, a key as well as a pick; a parked one's
 * text waits for a pause in the typing (draft-sessions.ts).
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
import { saveDraftSession } from "../draft-sessions";
import { latestMark, markAfterEdit } from "../sent-draft";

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
    const save = () => latest.current.save();
    return {
      save,
      onTextChange: (text: string, editedAt?: number) => {
        const now = written.current;
        now.text = text;
        now.sending = markAfterEdit(now.sending, text, editedAt);
        // What is written from here on is another draft than the one other windows may show.
        if (text === "") now.id = randomHex(16);
        now.aiPrefill = false;
        save();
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
  useEffect(
    () => () => {
      if (!written.current.aiPrefill || !userId) return;
      // As after a send: the next new chat has the model, and nothing else.
      const { modelRef } = latest.current;
      if (modelRef) saveDraft(draftKey(userId, projectId), { modelRef });
      else clearDraft(draftKey(userId, projectId));
    },
    [userId, projectId],
  );
  return { written, ...kept };
}
