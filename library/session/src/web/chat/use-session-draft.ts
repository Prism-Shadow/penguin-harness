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
 * Every write goes through a `BoxDraft`, which keeps what another device or window stored
 * meanwhile, and gives the box its words (`outside`).
 *
 * A message sent from here marks the draft until its answer is in (`markSending`, sent-draft.ts):
 * `unanswered` is the mark of one this page has not heard back about, because the conversation was
 * left and opened again since, or the connection went away. An answer can also come when another
 * page holds the draft: then only what the message itself left in the stored draft is changed
 * (`settle`).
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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import {
  BoxDraft,
  forgetSentFiles,
  isDraftKnown,
  messageOut,
  randomHex,
  syncedStorage,
  useAuth,
  watchCached,
  type OutsideWords,
  type ShowText,
} from "@prismshadow/penguin-web/internal";
import {
  clearDraft,
  loadDraft,
  sessionDraftKey,
  saveDraft,
  storedDraft,
  type DraftCache,
  type SendingMark,
} from "./draft-cache";
import { onPageLeave } from "./on-page-leave";
import {
  isUnderWay,
  afterEdit,
  messageKey,
  noteMark,
  sentFromStored,
  type SentDraft,
} from "./sent-draft";

const SAVE_DEBOUNCE_MS = 300;

const newDraftId = (): string => randomHex(16);

/** The returned messages a draft names, once it was sent. */
const allSent = ({ tookBack = [], sentOn = [] }: Pick<DraftCache, "tookBack" | "sentOn">) => ({
  sentOn: [...sentOn, ...tookBack],
});

/** A Session's draft with what it keeps of `draft`: nothing empty but the text. */
function kept(draft: DraftCache): DraftCache {
  const { id, text, handoffAgentId, switchModelRef, skills, steeringSkills } = draft;
  const { sending, tookBack, sentOn } = draft;
  return {
    ...(id ? { id } : {}),
    text: text ?? "",
    ...(handoffAgentId ? { handoffAgentId } : {}),
    ...(switchModelRef ? { switchModelRef } : {}),
    ...(skills?.length ? { skills } : {}),
    ...(steeringSkills?.length ? { steeringSkills } : {}),
    ...(sending ? { sending } : {}),
    ...(tookBack?.length ? { tookBack } : {}),
    ...(sentOn?.length ? { sentOn } : {}),
  };
}

/** Stores a Session's draft; an empty one leaves no entry behind. */
function putDraft(key: string, draft: DraftCache): void {
  const all = kept(draft);
  const isEmpty = Object.keys(all).every((name) => name === "id" || name === "text") && !all.text;
  if (isEmpty) clearDraft(key);
  else saveDraft(key, all);
}

const boxDraftOf = (key: string, was: DraftCache) =>
  new BoxDraft<DraftCache>(
    {
      read: () => storedDraft(key),
      write: (draft) => putDraft(key, draft),
      isKnown: () => isDraftKnown(key),
    },
    kept(was),
  );

/** Drafts whose last write did not land: the box alone has the words. */
const unstored = new Set<string>();

/** Tells the other windows which message has just left a draft: its files and quotations go too. */
const SENT_KEY = "penguin.sentDraft";
function tellSent(key: string, id: string, mark: SendingMark | null): void {
  if (mark === null) return;
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify({ key, id, mark }));
    localStorage.removeItem(SENT_KEY);
  } catch {
    // They keep them, then.
  }
}

/** The mark a stored draft was left with. With nothing to send again beside it, it is over. */
function markOf({
  sending,
  tookBack: _taken,
  sentOn: _sent,
  ...draft
}: DraftCache): SendingMark | null {
  if (sending === undefined) return null;
  const empty = !draft.text && Object.keys(draft).every((name) => name === "text" || name === "id");
  return empty && !sending.attachments?.length && !isUnderWay(sending) ? null : sending;
}

export function useSessionDraft(sessionId: string | null): {
  /** Initial draft value for the current session (recomputed with sessionId; consumed by ChatInput after it remounts on sessionId). */
  initial: DraftCache;
  onTextChange: (text: string, editedAt?: number) => void;
  onHandoffTargetChange: (agentId: string | null) => void;
  /** Staged `/model` switch target change (picked/removed); like the handoff target, a discrete action writes immediately. */
  onPendingModelChange: (ref: ModelRefDto | null) => void;
  /** Selected-skills change (wired directly to ChatInput's onSkillsChange; a discrete action writes immediately). */
  onSkillsChange: (names: string[], steering?: string[]) => void;
  /** The message has gone: the draft keeps what was written after it. */
  discard: (sent: Pick<SentDraft, "sentAt" | "text" | "skills" | "attachments" | "left">) => void;
  /** A message goes out: the draft is written with its mark at once. */
  markSending: (mark: SendingMark) => void;
  /** It was refused, and is a draft again. */
  refuse: (sent: Pick<SentDraft, "sentAt">) => void;
  /** The message on its way lost its connection: whether it arrived is for the transcript to say. */
  loseAnswer: () => void;
  /** The key a message to `to` goes out under, with these words (sent-draft.ts `messageKey`). */
  keyFor: (to: string, words: string, sent: SentDraft) => string;
  unanswered: SendingMark | null;
  /** Where the words of the message `id` are that the server handed back: in this draft, sent with it since, or neither. */
  whereIs: (id: string) => "here" | "sent" | null;
  /** Whether the draft that names it is stored. Some pages store none, and a browser can be full. */
  holds: (id: string) => boolean;
  /** Whether this page stores its draft at all. */
  isStored: boolean;
  /** Where it stores it; null for a page that doesn't. */
  storedKey: string | null;
  /** It has them now: `text` is the draft with the message in it, and is written at once. */
  takeBack: (id: string, text: string) => void;
  /** The server has let go of it. */
  confirmTaken: (id: string) => void;
  /** Whether the conversation is on screen here: a page can live on without. */
  isOpen: () => boolean;
  /** The text as typed so far, whatever this browser has stored of it. */
  typed: () => string;
  /** What a box of this Session starts with; undefined when nothing is stored of it. */
  boxText: () => string | undefined;
  /** Writes `text` as the draft at once: another window may have cleared what was stored. */
  keep: (text: string) => void;
  /** What other devices and windows write into this draft, for the box on screen. */
  outside: OutsideWords;
} {
  // No user (shouldn't happen under RequireAuth) disables caching entirely: must not read/write account-agnostic keys (#68).
  const userId = useAuth().user?.userId ?? null;
  const key = userId && sessionId ? sessionDraftKey(userId, sessionId) : null;
  const initial = useMemo<DraftCache>(() => (key ? loadDraft(key) : {}), [key]);
  const initialMark = useMemo(() => markOf(initial), [initial]);

  const initialId = useMemo(() => initial.id ?? newDraftId(), [initial]);

  const seededKey = useRef(key);
  const idRef = useRef(initialId);
  const textRef = useRef(initial.text ?? "");
  const handoffRef = useRef<string | null>(initial.handoffAgentId ?? null);
  const switchModelRef = useRef<ModelRefDto | null>(initial.switchModelRef ?? null);
  const skillsRef = useRef<string[]>(initial.skills ?? []);
  const steeringSkillsRef = useRef(initial.steeringSkills ?? []);
  const sendingRef = useRef(initialMark);
  const tookBackRef = useRef(initial.tookBack ?? []);
  const sentOnRef = useRef(initial.sentOn ?? []);
  // What this page has learnt since of the mark it found, for the Session it learnt it in.
  const [learnt, setLearnt] = useState<{ key: string | null; mark: SendingMark | null }>();
  const unanswered = learnt?.key === key ? learnt.mark : initialMark;
  /** The message another window sent out of this draft, by its mark's time. */
  const sentElsewhere = useRef<string | null>(null);
  /** The Session on screen; the refs above can be those of one that no longer is. */
  const openKey = useRef<string | null>(null);
  const timer = useRef<number | null>(null);
  const box = useRef<BoxDraft<DraftCache> | null>(null);
  if (box.current === null && key !== null) box.current = boxDraftOf(key, initial);
  const showRef = useRef<ShowText | null>(null);

  const cancelPending = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const persistNow = useCallback(() => {
    cancelPending();
    if (!key || box.current === null) return;
    const mine: DraftCache = {
      id: idRef.current,
      text: textRef.current,
      handoffAgentId: handoffRef.current ?? undefined,
      switchModelRef: switchModelRef.current ?? undefined,
      skills: skillsRef.current,
      steeringSkills: steeringSkillsRef.current,
      sending: sendingRef.current ?? undefined,
      tookBack: tookBackRef.current,
      sentOn: sentOnRef.current,
    };
    const show: ShowText = (text, place) =>
      openKey.current === key && showRef.current?.(text, place) === true;
    const both = box.current.save(kept(mine), show);
    if (box.current.isStored) unstored.delete(key);
    else unstored.add(key);
    if (both === null) return;
    // What is left of a message sent elsewhere is another draft.
    idRef.current = both.id ?? newDraftId();
    textRef.current = both.text ?? "";
    tookBackRef.current = both.tookBack ?? [];
    sentOnRef.current = both.sentOn ?? [];
  }, [cancelPending, key]);

  // Switching session / unmounting: cleanup first flushes the old session's unsaved text
  // (persistNow's closure still holds the old key), then setup resets the refs to the new
  // session's initial values.
  useEffect(() => {
    if (seededKey.current !== key) {
      seededKey.current = key;
      idRef.current = initialId;
      textRef.current = initial.text ?? "";
      handoffRef.current = initial.handoffAgentId ?? null;
      switchModelRef.current = initial.switchModelRef ?? null;
      skillsRef.current = initial.skills ?? [];
      steeringSkillsRef.current = initial.steeringSkills ?? [];
      sendingRef.current = initialMark;
      tookBackRef.current = initial.tookBack ?? [];
      sentOnRef.current = initial.sentOn ?? [];
      box.current = key === null ? null : boxDraftOf(key, initial);
    }
    openKey.current = key;
    return () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
        persistNow();
      }
      openKey.current = null;
    };
  }, [key, initial, initialId, initialMark, persistNow]);

  // The window closes within the debounce: what was typed last is written now.
  useEffect(
    () =>
      onPageLeave(() => {
        if (timer.current !== null) persistNow();
      }),
    [persistNow],
  );

  const onTextChange = useCallback(
    (text: string, editedAt?: number) => {
      // A message taken back can come once this conversation has left the page: the refs can be
      // another one's by then, and what is stored may have been written by another page of it.
      if (openKey.current !== key && key) {
        const { sending, ...stored } = loadDraft(key);
        const { id: was = newDraftId() } = stored;
        const draft = { id: was, mark: sending ?? null, out: messageOut(key, was) };
        const { id, mark } = afterEdit(draft, text, editedAt);
        putDraft(key, { ...stored, id, text, sending: mark ?? undefined });
      }
      if (seededKey.current !== key) return;
      textRef.current = text;
      const { current: was } = idRef;
      const out = key ? messageOut(key, was) : undefined;
      const draft = { id: was, mark: sendingRef.current, out };
      const { id, mark } = afterEdit(draft, text, editedAt);
      sendingRef.current = mark;
      if (openKey.current !== key) return;
      idRef.current = id;
      cancelPending();
      timer.current = window.setTimeout(() => {
        timer.current = null;
        persistNow();
      }, SAVE_DEBOUNCE_MS);
    },
    [key, cancelPending, persistNow],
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
      skillsRef.current = names;
      steeringSkillsRef.current = steering;
      // Same as the handoff target: discrete action writes immediately.
      persistNow();
    },
    [persistNow],
  );

  /** What became of the message `sentAt`: `here` on this page, `stored` in the draft it left. */
  const settle = useCallback(
    (sentAt: string, here: () => void, stored: (draft: DraftCache) => DraftCache) => {
      if (seededKey.current === key) {
        here();
        setLearnt({ key, mark: null });
      }
      if (openKey.current === key) {
        // What the other window has written since is not overwritten with what is left here.
        if (sentElsewhere.current !== sentAt) persistNow();
        return;
      }
      if (!key) return;
      const draft = loadDraft(key);
      if (draft.sending?.sentAt === sentAt) putDraft(key, stored(draft));
    },
    [key, persistNow],
  );

  const discard = useCallback(
    (sent: Pick<SentDraft, "sentAt" | "text" | "skills" | "attachments" | "left">) => {
      forgetSentFiles(sent.attachments);
      settle(
        sent.sentAt,
        () => {
          if (key !== null) tellSent(key, idRef.current, sendingRef.current);
          // Both staged switch chips too: ChatInput's clear after a successful send doesn't fire a
          // callback, and a later flush by any discrete action would bring them back.
          const { text, skills } = sent.left();
          idRef.current = newDraftId();
          textRef.current = text;
          skillsRef.current = skills;
          steeringSkillsRef.current = [];
          handoffRef.current = null;
          switchModelRef.current = null;
          sendingRef.current = null;
          sentOnRef.current = [...sentOnRef.current, ...tookBackRef.current];
          tookBackRef.current = [];
        },
        (draft) => ({ ...sentFromStored(draft, sent).left(), ...allSent(draft) }),
      );
    },
    [key, settle],
  );
  const markSending = useCallback(
    (mark: SendingMark) => {
      noteMark(mark);
      settle(
        mark.sentAt,
        () => void (sendingRef.current = mark),
        (draft) => ({ ...draft, sending: mark }),
      );
    },
    [settle],
  );
  const refuse = useCallback(
    ({ sentAt }: Pick<SentDraft, "sentAt">) =>
      settle(
        sentAt,
        () => void (sendingRef.current = null),
        ({ sending: _refused, ...draft }) => draft,
      ),
    [settle],
  );
  // Another device or window changed the draft: its words come into this box, and what was sent or
  // deleted there leaves it.
  useEffect(() => {
    if (!key) return undefined;
    return watchCached(key, () => {
      if (openKey.current === key) persistNow();
    });
  }, [key, persistNow]);
  // Another window sent the message both show. This page looks for it like for one whose answer it
  // never heard, and its files and quotations leave this box as well.
  useEffect(() => {
    if (!key) return undefined;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SENT_KEY || event.newValue === null || sendingRef.current !== null) return;
      const left = JSON.parse(event.newValue) as { key: string; id: string; mark: SendingMark };
      // One handed to another Agent or model began a conversation there; here, nobody goes to it.
      if (left.key !== key || left.id !== idRef.current || left.mark.body === undefined) return;
      sentElsewhere.current = left.mark.sentAt;
      setLearnt({ key, mark: left.mark });
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);
  const loseAnswer = useCallback(() => {
    if (seededKey.current === key) setLearnt({ key, mark: sendingRef.current });
  }, [key]);
  const keyFor = useCallback(
    (to: string, words: string, sent: SentDraft) => messageKey(idRef.current, to, words, sent),
    [],
  );
  const isOpen = useCallback(() => openKey.current === key, [key]);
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
      if (openKey.current !== key) return;
      textRef.current = text;
      tookBackRef.current = [...tookBackRef.current, id];
      persistNow();
    },
    [key, persistNow],
  );
  const confirmTaken = useCallback(
    (id: string) => {
      const others = (ids: readonly string[]) => ids.filter((taken) => taken !== id);
      if (openKey.current === key) {
        if (!tookBackRef.current.includes(id) && !sentOnRef.current.includes(id)) return;
        tookBackRef.current = others(tookBackRef.current);
        sentOnRef.current = others(sentOnRef.current);
        persistNow();
      } else if (key) {
        const { tookBack = [], sentOn = [], ...draft } = loadDraft(key);
        if (tookBack.includes(id) || sentOn.includes(id))
          putDraft(key, { ...draft, tookBack: others(tookBack), sentOn: others(sentOn) });
      }
    },
    [key, persistNow],
  );

  // The refs still hold the last session's draft until the effect above has seeded them, which
  // comes after the effects of the page inside.
  const typed = useCallback(
    () => (seededKey.current === key ? textRef.current : (initial.text ?? "")),
    [key, initial],
  );
  const keep = useCallback(
    (text: string) => {
      if (seededKey.current === key) {
        textRef.current = text;
        persistNow();
      } else if (key) putDraft(key, { ...initial, text });
    },
    [key, initial, persistNow],
  );

  const boxText = useCallback(
    () => (key === null || unstored.has(key) ? undefined : typed()),
    [key, typed],
  );
  const outside = useMemo<OutsideWords>(
    () => ({
      attach: (show) => void (showRef.current = show),
      retry: () => {
        if (box.current?.isBehind) persistNow();
      },
    }),
    [persistNow],
  );

  return {
    initial,
    outside,
    boxText,
    storedKey: key,
    onTextChange,
    onHandoffTargetChange,
    onPendingModelChange,
    onSkillsChange,
    discard,
    markSending,
    refuse,
    loseAnswer,
    keyFor,
    unanswered,
    isOpen,
    whereIs,
    holds,
    isStored: key !== null,
    takeBack,
    confirmTaken,
    typed,
    keep,
  };
}
