/**
 * Draft auto-cache for an existing session's input area: text + the two staged switch chips
 * (`/agent` handoff target, `/model` switch target) + selected skills are cached to
 * localStorage keyed by "user x Session" (see draft-cache's sessionDraftKey; the user
 * dimension prevents cross-account leakage on the same browser, #68), restored after
 * navigating away/reloading. The Session's OWN model / Workspace / approval mode are locked
 * and need no caching — the cached model reference here is the pending switch target, not the
 * session's model.
 *
 * Write strategy matches the draft page: text is debounced and merge-written (an unflushed
 * edit gets one extra flush before switching sessions/unmounting, and when the page may be gone
 * in a moment: `onPageLeave`); the switch chips and the skill selection write immediately;
 * **clearing content deletes the key** (leaving an empty shell per session would bloat
 * localStorage); discard on a successful send cancels the pending timer first, otherwise it
 * would write the just-cleared draft back.
 *
 * A message the server hands back is written with the text at once and named (`takeBack`) until the
 * server has let go of it: one that is offered again after a reload is not put in a second time. Once
 * the draft was sent, it is named as sent (`sentOn`), and nothing of it is put back at all.
 *
 * ChatPage keys session content blocks by sessionId, so ChatInput remounts accordingly, but
 * this hook is mounted on ChatPage itself and does not remount — switching sessions is
 * handled by the [key] effect: cleanup flushes the old session via its stale closure, setup
 * resets the refs to the new session's initial values.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { useAuth } from "@prismshadow/penguin-web/internal";
import {
  browserStorage,
  clearDraft,
  goneDraftKey,
  loadDraft,
  saveDraft,
  sessionDraftKey,
  type DraftCache,
} from "./draft-cache";
import { sentWords, type ComposerBox } from "./on-its-way";
import { onPageLeave } from "./on-page-leave";

const SAVE_DEBOUNCE_MS = 300;

/** Writes a Session's draft; an empty one leaves no entry behind. */
function writeDraft(key: string, draft: DraftCache): void {
  const { text, handoffAgentId, switchModelRef, skills, steeringSkills, tookBack, sentOn } = draft;
  const kept = {
    text: text ?? "",
    ...(handoffAgentId ? { handoffAgentId } : {}),
    ...(switchModelRef ? { switchModelRef } : {}),
    ...(skills?.length ? { skills } : {}),
    ...(steeringSkills?.length ? { steeringSkills } : {}),
    ...(tookBack?.length ? { tookBack } : {}),
    ...(sentOn?.length ? { sentOn } : {}),
  };
  if (kept.text === "" && Object.keys(kept).length === 1) clearDraft(key);
  else saveDraft(key, kept);
}

export function useSessionDraft(sessionId: string | null): {
  /** Initial draft value for the current session (recomputed with sessionId; consumed by ChatInput after it remounts on sessionId). */
  initial: DraftCache;
  /** The composer that shows this draft (ChatInput's `box`); null while nothing is stored. */
  box: ComposerBox | null;
  onTextChange: (text: string) => void;
  onHandoffTargetChange: (agentId: string | null) => void;
  /** Staged `/model` switch target change (picked/removed); like the handoff target, a discrete action writes immediately. */
  onPendingModelChange: (ref: ModelRefDto | null) => void;
  /** Selected-skills change (wired directly to ChatInput's onSkillsChange; a discrete action writes immediately). */
  onSkillsChange: (names: string[], steering?: string[]) => void;
  /** Takes the message `box` has sent out of the draft; what was typed since stays. */
  discard: () => void;
  /** Where the words of the message `id` are that the server handed back: in this draft, sent with it since, or neither. */
  whereIs: (id: string) => "here" | "sent" | null;
  /** Whether the draft that names it is stored. Some pages store none, and a browser can be full. */
  holds: (id: string) => boolean;
  /** Whether this page stores its draft at all. */
  isStored: boolean;
  /** It has them now: `text` is the draft with the message in it, and is written at once. */
  takeBack: (id: string, text: string) => void;
  /** The server has let go of it. */
  confirmTaken: (id: string) => void;
  /** The text as typed so far, whatever this browser has stored of it. */
  typed: () => string;
  /** The conversation has gone: move its draft out of the account's into this browser's own. */
  keep: () => void;
} {
  // No user (shouldn't happen under RequireAuth) disables caching entirely: must not read/write account-agnostic keys (#68).
  const userId = useAuth().user?.userId ?? null;
  const key = userId && sessionId ? sessionDraftKey(userId, sessionId) : null;
  const goneKey = userId && sessionId ? goneDraftKey(userId, sessionId) : null;
  const initial = useMemo<DraftCache>(() => {
    const draft = key ? loadDraft(key) : {};
    return goneKey && !draft.text ? { ...draft, ...loadDraft(goneKey, browserStorage) } : draft;
  }, [key, goneKey]);
  const box = useMemo<ComposerBox | null>(() => (key ? { draft: key } : null), [key]);

  const seededKey = useRef(key);
  const textRef = useRef(initial.text ?? "");
  const handoffRef = useRef<string | null>(initial.handoffAgentId ?? null);
  const switchModelRef = useRef<ModelRefDto | null>(initial.switchModelRef ?? null);
  const skillsRef = useRef<string[]>(initial.skills ?? []);
  const steeringSkillsRef = useRef(initial.steeringSkills ?? []);
  const tookBackRef = useRef(initial.tookBack ?? []);
  const sentOnRef = useRef(initial.sentOn ?? []);
  const timer = useRef<number | null>(null);

  const cancelPending = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const persistNow = useCallback(() => {
    cancelPending();
    if (!key) return;
    writeDraft(key, {
      text: textRef.current,
      handoffAgentId: handoffRef.current ?? undefined,
      switchModelRef: switchModelRef.current ?? undefined,
      skills: skillsRef.current,
      steeringSkills: steeringSkillsRef.current,
      tookBack: tookBackRef.current,
      sentOn: sentOnRef.current,
    });
    if (goneKey && !loadDraft(key).text) clearDraft(goneKey, browserStorage);
  }, [cancelPending, key, goneKey]);

  // Switching session / unmounting: cleanup first flushes the old session's unsaved text
  // (persistNow's closure still holds the old key), then setup resets the refs to the new
  // session's initial values.
  useEffect(() => {
    if (seededKey.current !== key) {
      seededKey.current = key;
      textRef.current = initial.text ?? "";
      handoffRef.current = initial.handoffAgentId ?? null;
      switchModelRef.current = initial.switchModelRef ?? null;
      skillsRef.current = initial.skills ?? [];
      steeringSkillsRef.current = initial.steeringSkills ?? [];
      tookBackRef.current = initial.tookBack ?? [];
      sentOnRef.current = initial.sentOn ?? [];
    }
    return () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
        persistNow();
      }
    };
  }, [key, initial, persistNow]);

  // The window closes within the debounce: what was typed last is written now.
  useEffect(
    () =>
      onPageLeave(() => {
        if (timer.current !== null) persistNow();
      }),
    [persistNow],
  );

  const onTextChange = useCallback(
    (text: string) => {
      textRef.current = text;
      cancelPending();
      timer.current = window.setTimeout(() => {
        timer.current = null;
        persistNow();
      }, SAVE_DEBOUNCE_MS);
    },
    [cancelPending, persistNow],
  );

  const onHandoffTargetChange = useCallback(
    (agentId: string | null) => {
      handoffRef.current = agentId;
      // Discrete action writes immediately (text is carried along via textRef).
      persistNow();
    },
    [persistNow],
  );

  const onPendingModelChange = useCallback(
    (ref: ModelRefDto | null) => {
      switchModelRef.current = ref;
      // Same as the handoff target: discrete action writes immediately.
      persistNow();
    },
    [persistNow],
  );

  const onSkillsChange = useCallback(
    (names: string[], steering: string[] = []) => {
      // Steering answers late too: the page may be at another conversation by now (see discard).
      if (seededKey.current !== key) {
        if (key) writeDraft(key, { ...loadDraft(key), skills: names, steeringSkills: steering });
        return;
      }
      skillsRef.current = names;
      steeringSkillsRef.current = steering;
      // Same as the handoff target: discrete action writes immediately.
      persistNow();
    },
    [persistNow, key],
  );

  const discard = useCallback(() => {
    // The page may be at another conversation by now: what it holds is not of this one then.
    const here = seededKey.current === key;
    if (here) {
      if (timer.current !== null) persistNow();
      // Also clear the text, the selected skills and both staged switch chips: ChatInput's
      // clear after a successful send doesn't fire a callback (same convention as
      // onTextChange); without this, a later flush triggered by any discrete action (a skill
      // toggle, a staged chip) would resurrect the already-sent text or selection.
      skillsRef.current = [];
      steeringSkillsRef.current = [];
      handoffRef.current = null;
      switchModelRef.current = null;
      // A returned message that the server still offers stays named, or its words would come again.
      sentOnRef.current = [...sentOnRef.current, ...tookBackRef.current];
      tookBackRef.current = [];
    }
    if (!key) return;
    if (goneKey) clearDraft(goneKey, browserStorage);
    const { tookBack = [], sentOn = [], ...stored } = loadDraft(key);
    const named = { sentOn: [...sentOn, ...tookBack] };
    const sent = sentWords(box);
    if (sent === null) {
      // Other words stand there since: they stay as they are.
      if (tookBack.length > 0) writeDraft(key, { ...stored, ...named });
      return;
    }
    if (here) textRef.current = sent.left(textRef.current);
    // From what is stored, not from this page: it may be gone, and the draft open in a new one.
    writeDraft(key, { text: sent.left(stored.text ?? ""), ...named });
  }, [persistNow, box, key, goneKey]);
  // The stored draft too: another window of this browser may have taken it in.
  const whereIs = useCallback(
    (id: string) => {
      const stored = key ? loadDraft(key) : {};
      const has = (ids: readonly string[] | undefined) => ids?.includes(id) === true;
      if (has(tookBackRef.current)) return "here";
      if (has(sentOnRef.current) || has(stored.sentOn)) return "sent";
      return has(stored.tookBack) ? "here" : null;
    },
    [key],
  );
  const holds = useCallback(
    (id: string) => {
      const { tookBack = [], sentOn = [] } = key ? loadDraft(key) : {};
      return [...tookBack, ...sentOn].includes(id);
    },
    [key],
  );
  const takeBack = useCallback(
    (id: string, text: string) => {
      textRef.current = text;
      tookBackRef.current = [...tookBackRef.current, id];
      persistNow();
    },
    [persistNow],
  );
  const confirmTaken = useCallback(
    (id: string) => {
      const others = (ids: readonly string[]) => ids.filter((taken) => taken !== id);
      tookBackRef.current = others(tookBackRef.current);
      sentOnRef.current = others(sentOnRef.current);
      // The page may be at another conversation by now: the draft of this one is changed as stored.
      const { tookBack = [], sentOn = [], ...draft } = key ? loadDraft(key) : {};
      if (key && tookBack.length + sentOn.length > 0)
        writeDraft(key, { ...draft, tookBack: others(tookBack), sentOn: others(sentOn) });
    },
    [key],
  );

  // The refs still hold the last session's draft until the effect above has seeded them, which
  // comes after the effects of the page inside.
  const typed = useCallback(
    () => (seededKey.current === key ? textRef.current : (initial.text ?? "")),
    [key, initial],
  );
  const keep = useCallback(() => {
    if (!key || !goneKey) return;
    const text = typed();
    cancelPending();
    // Also takes back an edit still on its way to the account.
    clearDraft(key);
    if (text) saveDraft(goneKey, { text }, browserStorage);
  }, [key, goneKey, typed, cancelPending]);

  return {
    initial,
    box,
    onTextChange,
    onHandoffTargetChange,
    onPendingModelChange,
    onSkillsChange,
    discard,
    whereIs,
    holds,
    isStored: key !== null,
    takeBack,
    confirmTaken,
    typed,
    keep,
  };
}
