/**
 * The draft of a conversation's message box, kept in this browser by person and conversation: its
 * text, its `/agent` or `/model` pick and its Skills. Text is written a moment after the last key,
 * and at once when the page may be gone; a pick is written at once. An empty draft leaves no entry.
 *
 * A message sent from here marks the draft until its answer is in (sent-draft.ts): `unanswered` is
 * the mark of one this page has not heard back about. The answer can come when another page holds
 * the draft by then: only what the message left there is changed (`settle`).
 *
 * A message the server hands back is written with the text and named (`takeBack`) until the server
 * has let go of it, so that none is put in twice; once sent with the draft it is named as sent.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { forgetSentFiles, randomHex, useAuth } from "@prismshadow/penguin-web/internal";
import {
  browserStorage,
  clearDraft,
  goneDraftKey,
  loadDraft,
  parseDraft,
  saveDraft,
  sessionDraftKey,
  type DraftCache,
  type SendingMark,
} from "./draft-cache";
import { onPageLeave } from "./on-page-leave";
import {
  isRewritten,
  isUnderWay,
  markAfterEdit,
  messageKey,
  noteMark,
  sentFromStored,
  type SentDraft,
} from "./sent-draft";

const SAVE_DEBOUNCE_MS = 300;

const newDraftId = (): string => randomHex(16);

/** Writes a Session's draft; an empty one leaves no entry behind. */
function writeDraft(
  key: string,
  { id, text = "", ...rest }: DraftCache,
  storage?: typeof browserStorage,
): void {
  const held = Object.entries(rest).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v));
  if (text === "" && held.length === 0) clearDraft(key, storage);
  else saveDraft(key, { ...(id && { id }), text, ...Object.fromEntries(held) }, storage);
}

/** The mark a stored draft was left with. With nothing to send again beside it, it is over. */
function markOf(draft: DraftCache): SendingMark | undefined {
  const { sending, tookBack: _taken, sentOn: _sent, id: _id, text, ...picks } = draft;
  if (!sending || text || Object.keys(picks).length > 0) return sending;
  return sending.attachments?.length || isUnderWay(sending) ? sending : undefined;
}

export function useSessionDraft(sessionId: string | null) {
  // Without a person nothing is stored: a key without one would show it to the next (#68).
  const userId = useAuth().user?.userId ?? null;
  const key = userId && sessionId ? sessionDraftKey(userId, sessionId) : null;
  /** What was stored when the conversation came; read by its message box as that opens. */
  const goneKey = userId && sessionId ? goneDraftKey(userId, sessionId) : null;
  const initial = useMemo<DraftCache>(() => {
    const draft = key ? loadDraft(key) : {};
    return goneKey && !draft.text ? { ...draft, ...loadDraft(goneKey, browserStorage) } : draft;
  }, [key, goneKey]);
  const initialMark = useMemo(() => markOf(initial) ?? null, [initial]);
  const begun = useMemo<DraftCache>(
    () => ({ ...initial, id: initial.id ?? newDraftId(), sending: initialMark ?? undefined }),
    [initial, initialMark],
  );

  /** The draft as it is now, and the conversation it is of: the last one's for a moment longer. */
  const live = useRef({ key, draft: { ...begun } });
  /** The conversation on screen here: a page can live on without. */
  const openKey = useRef<string | null>(null);
  const timer = useRef<number | null>(null);
  /** The conversation that has gone, whose draft is this browser's own from then on (`keep`). */
  const goneFrom = useRef<string | null>(null);
  // What this page has learnt since of the mark it found, for the Session it learnt it in.
  const [learnt, setLearnt] = useState<{ key: string | null; mark: SendingMark | null }>();
  const unanswered = learnt?.key === key ? learnt.mark : initialMark;
  /** The message on its way whose words were changed here since, by its mark's time. */
  const [rewrote, setRewrote] = useState<string | null>(null);
  /** The message another window sent out of this draft, by its mark's time. */
  const sentElsewhere = useRef<string | null>(null);

  const cancelPending = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const persistNow = useCallback(() => {
    cancelPending();
    if (!key || !goneKey) return;
    if (goneFrom.current === key) writeDraft(goneKey, live.current.draft, browserStorage);
    else {
      writeDraft(key, live.current.draft);
      clearDraft(goneKey, browserStorage);
    }
  }, [key, goneKey]);
  /** Changes the draft here, unless `live` is another conversation's by now. */
  const change = useCallback(
    (part: Partial<DraftCache>): boolean => {
      if (live.current.key !== key) return false;
      Object.assign(live.current.draft, part);
      return true;
    },
    [key],
  );

  // On to another conversation: the last one's cleanup writes what it still had to, then `live` is
  // the next one's.
  useEffect(() => {
    if (live.current.key !== key) live.current = { key, draft: { ...begun } };
    openKey.current = key;
    return () => {
      if (timer.current !== null) persistNow();
      openKey.current = null;
      goneFrom.current = null;
    };
  }, [key, begun, persistNow]);
  useEffect(() => onPageLeave(() => timer.current !== null && persistNow()), [persistNow]);

  const onTextChange = useCallback(
    (text: string, editedAt?: number) => {
      // A message taken back can come once this conversation has left the page. What is stored may
      // have been written by another page of it since.
      if (openKey.current !== key && key) {
        const { sending, ...stored } = loadDraft(key);
        const mark = markAfterEdit(sending ?? null, text, editedAt) ?? undefined;
        writeDraft(key, { ...stored, text, sending: mark });
      }
      if (live.current.key !== key) return;
      const mark = live.current.draft.sending ?? null;
      change({ text, sending: markAfterEdit(mark, text, editedAt) ?? undefined });
      if (isRewritten(mark)) setRewrote(mark!.sentAt);
      if (openKey.current !== key) return;
      // What is written from here on is another draft than the one other windows may show.
      if (text === "") change({ id: newDraftId() });
      cancelPending();
      timer.current = window.setTimeout(persistNow, SAVE_DEBOUNCE_MS);
    },
    [key, change, persistNow],
  );
  /** A pick is written at once. */
  const picks = useMemo(() => {
    const save = (part: Partial<DraftCache>) => {
      Object.assign(live.current.draft, part);
      persistNow();
    };
    return {
      onHandoffTargetChange: (agentId: string | null) =>
        save({ handoffAgentId: agentId ?? undefined }),
      onPendingModelChange: (ref: ModelRefDto | null) => save({ switchModelRef: ref ?? undefined }),
      onSkillsChange: (skills: string[], steeringSkills: string[] = []) =>
        save({ skills, steeringSkills }),
    };
  }, [persistNow]);

  /** What became of the message `sentAt`: `here` on this page, `stored` in the draft it left. */
  const settle = useCallback(
    (
      sentAt: string,
      here: () => Partial<DraftCache>,
      stored: (draft: DraftCache) => DraftCache,
    ) => {
      if (live.current.key === key) {
        change(here());
        setLearnt({ key, mark: null });
      }
      if (openKey.current === key) {
        // What the other window has written since is not overwritten with what is left here.
        if (sentElsewhere.current !== sentAt) persistNow();
        return;
      }
      if (!key) return;
      const draft = loadDraft(key);
      if (draft.sending?.sentAt === sentAt) writeDraft(key, stored(draft));
    },
    [key, change, persistNow],
  );
  /** The message has gone: the draft keeps what was written after it. */
  const discard = useCallback(
    (sent: Pick<SentDraft, "sentAt" | "text" | "skills" | "attachments" | "left">) => {
      forgetSentFiles(sent.attachments);
      /** The next draft: `rest`, and the returned messages this one was sent with. */
      const next = (
        { text, skills }: { text: string; skills: string[] },
        { tookBack = [], sentOn = [] }: DraftCache,
      ): DraftCache => ({ text, skills, sentOn: [...sentOn, ...tookBack] });
      settle(
        sent.sentAt,
        () => {
          const { draft } = live.current;
          live.current.draft = { id: newDraftId() };
          return next(sent.left(), draft);
        },
        (draft) => next(sentFromStored(draft, sent).left(), draft),
      );
    },
    [settle],
  );
  /** A message goes out: the draft is written with its mark at once. */
  const markSending = useCallback(
    (sending: SendingMark) => {
      noteMark(sending);
      settle(
        sending.sentAt,
        () => ({ sending }),
        (draft) => ({ ...draft, sending }),
      );
    },
    [settle],
  );
  /** It was refused, and is a draft again. */
  const refuse = useCallback(
    ({ sentAt }: Pick<SentDraft, "sentAt">) => {
      const sending = undefined;
      settle(
        sentAt,
        () => ({ sending }),
        (draft) => ({ ...draft, sending }),
      );
    },
    [settle],
  );
  // Another window sent the message both show. Once it has left the draft there, this page looks
  // for it like for one whose answer it never heard, and it leaves this box as well.
  useEffect(() => {
    if (!key) return undefined;
    const onStorage = (event: StorageEvent) => {
      const { id: here, sending: ours } = live.current.draft;
      if (event.key !== key || ours !== undefined) return;
      const { id, sending } = parseDraft(event.oldValue);
      // One handed to another Agent or model began a conversation there; here, nobody goes to it.
      if (sending?.body === undefined || id !== here) return;
      if (parseDraft(event.newValue).id === id) return;
      sentElsewhere.current = sending.sentAt;
      setLearnt({ key, mark: sending });
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);
  /** The message on its way lost its connection: whether it arrived is for the transcript to say. */
  const loseAnswer = useCallback(() => {
    if (live.current.key === key) setLearnt({ key, mark: live.current.draft.sending ?? null });
  }, [key]);
  /** The key a message to `to` goes out under, with these words. */
  const keyFor = useCallback(
    (to: string, words: string, sent: SentDraft) =>
      messageKey(live.current.draft.id!, to, words, sent),
    [],
  );
  const isOpen = useCallback(() => openKey.current === key, [key]);

  // The messages the server handed back, by id: in this draft, or sent with it since. The stored
  // draft too: another window of this browser may have taken one in.
  const whereIs = useCallback(
    (id: string): "here" | "sent" | null => {
      const stored = key ? loadDraft(key) : {};
      const { draft } = live.current;
      if (draft.tookBack?.includes(id)) return "here";
      if (draft.sentOn?.includes(id) || stored.sentOn?.includes(id)) return "sent";
      return stored.tookBack?.includes(id) ? "here" : null;
    },
    [key],
  );
  /** Whether a stored draft names it. Some pages store none, and a browser can be full. */
  const holds = useCallback(
    (id: string) => {
      const { tookBack = [], sentOn = [] } = key ? loadDraft(key) : {};
      return tookBack.includes(id) || sentOn.includes(id);
    },
    [key],
  );
  /** The box has it: `text` is the draft with the message in it, and is written at once. */
  const takeBack = useCallback(
    (id: string, text: string) => {
      if (openKey.current !== key) return;
      change({ text, tookBack: [...(live.current.draft.tookBack ?? []), id] });
      persistNow();
    },
    [key, change, persistNow],
  );
  /** The server has let go of it. */
  const confirmTaken = useCallback(
    (id: string) => {
      const isHere = openKey.current === key;
      const draft = isHere ? live.current.draft : key ? loadDraft(key) : {};
      const { tookBack = [], sentOn = [] } = draft;
      if (!tookBack.includes(id) && !sentOn.includes(id)) return;
      draft.tookBack = tookBack.filter((taken) => taken !== id);
      draft.sentOn = sentOn.filter((taken) => taken !== id);
      if (isHere) persistNow();
      else writeDraft(key!, draft);
    },
    [key, persistNow],
  );

  /** The text as typed so far, whatever this browser has stored of it. */
  const typed = useCallback(
    () => (live.current.key === key ? live.current.draft : initial).text ?? "",
    [key, initial],
  );
  /**
   * The conversation has gone: moves its draft, now `text`, out of the account's into this browser's
   * own, and writes it there from here on.
   */
  const keep = useCallback(
    (text: string) => {
      if (!key || !goneKey) return;
      goneFrom.current = key;
      // Also takes back an edit still on its way to the account.
      clearDraft(key);
      if (change({ text })) persistNow();
      else writeDraft(goneKey, { ...initial, text }, browserStorage);
    },
    [key, goneKey, initial, change, persistNow],
  );

  return {
    initial,
    onTextChange,
    ...picks,
    discard,
    markSending,
    refuse,
    loseAnswer,
    keyFor,
    unanswered,
    /** What stands in the box is another message than the one on its way. */
    isAnother: unanswered !== null && rewrote === unanswered.sentAt,
    isOpen,
    whereIs,
    holds,
    /** Whether this page stores its draft at all. */
    isStored: key !== null,
    takeBack,
    confirmTaken,
    typed,
    keep,
  };
}
