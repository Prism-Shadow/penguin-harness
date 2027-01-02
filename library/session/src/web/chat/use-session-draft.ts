/**
 * Draft auto-cache for an existing session's input area: text + the two staged switch chips
 * (`/agent` handoff target, `/model` switch target) + selected skills are cached to
 * localStorage keyed by "user x Session" (see draft-cache's sessionDraftKey; the user
 * dimension prevents cross-account leakage on the same browser, #68), restored after
 * navigating away/reloading. The Session's OWN model / Workspace / approval mode are locked
 * and need no caching — the cached model reference here is the pending switch target, not the
 * session's model.
 *
 * Every change is written at once, a key as well as a chip: a write takes well under a
 * millisecond, also for a long text, and a window may close right after a key. **Clearing content
 * deletes the key** (leaving an empty shell per session would bloat localStorage).
 *
 * ChatPage keys session content blocks by sessionId, so ChatInput remounts accordingly, but
 * this hook is mounted on ChatPage itself and does not remount — switching sessions is
 * handled by the [key] effect, which resets the refs to the new session's initial values.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { useAuth } from "@prismshadow/penguin-web/internal";
import { clearDraft, loadDraft, saveDraft, sessionDraftKey, type DraftCache } from "./draft-cache";

export function useSessionDraft(sessionId: string | null): {
  /** Initial draft value for the current session (recomputed with sessionId; consumed by ChatInput after it remounts on sessionId). */
  initial: DraftCache;
  onTextChange: (text: string) => void;
  onHandoffTargetChange: (agentId: string | null) => void;
  /** Staged `/model` switch target change (picked/removed); like the handoff target, a discrete action writes immediately. */
  onPendingModelChange: (ref: ModelRefDto | null) => void;
  /** Selected-skills change (wired directly to ChatInput's onSkillsChange; a discrete action writes immediately). */
  onSkillsChange: (names: string[], steering?: string[]) => void;
  /** Discard the current session's draft after a successful send. */
  discard: () => void;
} {
  // No user (shouldn't happen under RequireAuth) disables caching entirely: must not read/write account-agnostic keys (#68).
  const userId = useAuth().user?.userId ?? null;
  const key = userId && sessionId ? sessionDraftKey(userId, sessionId) : null;
  const initial = useMemo<DraftCache>(() => (key ? loadDraft(key) : {}), [key]);

  const seededKey = useRef(key);
  const textRef = useRef(initial.text ?? "");
  const handoffRef = useRef<string | null>(initial.handoffAgentId ?? null);
  const switchModelRef = useRef<ModelRefDto | null>(initial.switchModelRef ?? null);
  const skillsRef = useRef<string[]>(initial.skills ?? []);
  const steeringSkillsRef = useRef(initial.steeringSkills ?? []);

  const persistNow = useCallback(() => {
    if (!key) return;
    const text = textRef.current;
    const handoffAgentId = handoffRef.current;
    const pendingModel = switchModelRef.current;
    const skills = skillsRef.current;
    if (!text && !handoffAgentId && !pendingModel && skills.length === 0) {
      clearDraft(key);
      return;
    }
    const data: DraftCache = { text };
    if (handoffAgentId) data.handoffAgentId = handoffAgentId;
    if (pendingModel) data.switchModelRef = pendingModel;
    if (skills.length > 0) data.skills = skills;
    if (steeringSkillsRef.current.length) data.steeringSkills = steeringSkillsRef.current;
    saveDraft(key, data);
  }, [key]);

  // Another session: the refs start from its draft.
  useEffect(() => {
    if (seededKey.current === key) return;
    seededKey.current = key;
    textRef.current = initial.text ?? "";
    handoffRef.current = initial.handoffAgentId ?? null;
    switchModelRef.current = initial.switchModelRef ?? null;
    skillsRef.current = initial.skills ?? [];
    steeringSkillsRef.current = initial.steeringSkills ?? [];
  }, [key, initial]);

  const onTextChange = useCallback(
    (text: string) => {
      textRef.current = text;
      persistNow();
    },
    [persistNow],
  );

  const onHandoffTargetChange = useCallback(
    (agentId: string | null) => {
      handoffRef.current = agentId;
      persistNow();
    },
    [persistNow],
  );

  const onPendingModelChange = useCallback(
    (ref: ModelRefDto | null) => {
      switchModelRef.current = ref;
      persistNow();
    },
    [persistNow],
  );

  const onSkillsChange = useCallback(
    (names: string[], steering: string[] = []) => {
      skillsRef.current = names;
      steeringSkillsRef.current = steering;
      persistNow();
    },
    [persistNow],
  );

  const discard = useCallback(() => {
    // Also clear the text, the selected skills and both staged switch chips: ChatInput's
    // clear after a successful send doesn't fire a callback (same convention as
    // onTextChange); without this, a later write triggered by any discrete action (a skill
    // toggle, a staged chip) would resurrect the already-sent text or selection.
    textRef.current = "";
    skillsRef.current = [];
    steeringSkillsRef.current = [];
    handoffRef.current = null;
    switchModelRef.current = null;
    if (key) clearDraft(key);
  }, [key]);

  return {
    initial,
    onTextChange,
    onHandoffTargetChange,
    onPendingModelChange,
    onSkillsChange,
    discard,
  };
}
