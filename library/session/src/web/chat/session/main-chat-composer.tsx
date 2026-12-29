import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SessionInfo, SessionPatchRequest } from "@prismshadow/penguin-server/api";
import {
  ApiError,
  a2uiDrafts,
  api,
  approvalKey,
  toastApiError,
  useLocale,
  type ComposerReference,
  type PermissionPick,
  type A2uiActions,
} from "@prismshadow/penguin-web/internal";

import type { ComposerControl } from "../chat-input";
import { sentFromStored } from "../sent-draft";

import type { useMainChatSends } from "./main-chat-sends";

/** What the page does to its message box, and what is done in place of a message: decisions, picks. */
export function useMainChatComposer(scope: ReturnType<typeof useMainChatSends>) {
  const {
    replace,
    modeSaving,
    setPermissionPick,
    setFetchedSession,
    selected,
    stream,
    selectedSessionId,
    sessionDraft,
    unanswered,
    handedOn,
    goOnTo,
  } = scope;

  const composerRef = useRef<ComposerControl | null>(null);
  // A message handed on whose answer this page never heard: the person goes on to where it is, as
  // when the answer comes. The composer may not be on screen yet; its draft then holds everything.
  useEffect(() => {
    if (unanswered === null || handedOn === null) return;
    const composer = composerRef.current;
    const sent = composer?.sentBefore(unanswered) ?? sentFromStored(sessionDraft, unanswered);
    void goOnTo(handedOn.sessionId, sent).then(() => composer?.clearSent(sent));
  }, [unanswered, handedOn, sessionDraft, goOnTo]);
  /** Puts a prompt into the box; sending it stays the person's move. */
  const prefillComposer = useCallback((text: string) => {
    composerRef.current?.fillPrompt(text, []);
  }, []);
  /**
   * A reply's form or choice answers into the box too. Its answers in progress are kept in this
   * browser. Memoized: the blocks read this through context, past the memoized Markdown.
   */
  const { locale } = useLocale();
  const a2uiActions = useMemo<A2uiActions>(
    () => ({
      interactive: true,
      fill: prefillComposer,
      lang: locale,
      drafts: a2uiDrafts,
      draftScope: selectedSessionId ?? undefined,
    }),
    [prefillComposer, locale, selectedSessionId],
  );
  /** A file, or an excerpt of a file or of the conversation: a chip, so what was typed stays. */
  const addComposerReference = useCallback((reference: ComposerReference) => {
    composerRef.current?.addReference(reference);
  }, []);

  /** A newer row of this Session, in the list and in the page's own copy for one not listed. */
  const applySessionRow = useCallback(
    (session: SessionInfo) => {
      replace(session);
      setFetchedSession((cur) =>
        cur !== null && cur.sessionId === session.sessionId ? session : cur,
      );
    },
    [replace],
  );

  /** Another thinking level, kept with the Session: the next request takes it. */
  const applyTurnThinkingLevel = useCallback(
    (level: string) => {
      if (!selected) return;
      void api
        .patchSession(selected.sessionId, {
          thinkingLevel: level as SessionPatchRequest["thinkingLevel"],
        })
        .then((res) => replace(res.session))
        .catch((e: unknown) => {
          toastApiError(e);
        });
    },
    [selected, replace],
  );

  const { forgetSteering } = stream;
  const { noteRecalled } = scope;
  /** Takes a queued message back into the box; null, and said why, when it is gone already. */
  const recall = useCallback(
    async (id: string, ask: typeof api.recallSteer) => {
      if (!selected) return null;
      try {
        const recalled = await ask(selected.sessionId, id);
        noteRecalled(id);
        return recalled;
      } catch (e) {
        toastApiError(e);
        return null;
      }
    },
    [selected, noteRecalled],
  );
  const onRecallFollowUp = useCallback(
    (followUpId: string) => recall(followUpId, api.recallFollowUp),
    [recall],
  );
  const onRecallSteering = useCallback(
    async (steerId: string) => {
      const recalled = await recall(steerId, api.recallSteer);
      if (recalled !== null) forgetSteering(steerId);
      return recalled;
    },
    [recall, forgetSteering],
  );

  // An interrupting message goes to the head of the follow-ups, whose line takes over from its own.
  const { onInterruptSteering: interruptSteering } = scope;
  const onInterruptSteering = useCallback(
    async (steerId: string) => {
      const ok = await interruptSteering(steerId);
      if (ok) forgetSteering(steerId);
      return ok;
    },
    [interruptSteering, forgetSteering],
  );

  // By the functions and not by `stream`, which is a new object on every render: the messages take
  // this with their context, and a new one draws them all again.
  const { markLocalDecision, resolveApproval, forgetLocalDecision } = stream;
  const onApprove = useCallback(
    async (toolCallId: string, decision: "allow" | "deny", origin: string[], id?: string) => {
      if (!selected) return;
      const key = approvalKey(origin, toolCallId);
      markLocalDecision(toolCallId);
      try {
        await api.postApproval(selected.sessionId, toolCallId, {
          decision,
          ...(id !== undefined ? { id } : {}),
        });
        resolveApproval(key, id);
      } catch (e) {
        // Somebody else answered first, or the answer never arrived: it is not this person's.
        forgetLocalDecision(origin, toolCallId);
        if (e instanceof ApiError && e.status === 404) resolveApproval(key, id);
        else toastApiError(e);
      }
    },
    [selected, markLocalDecision, resolveApproval, forgetLocalDecision],
  );

  /**
   * Leaves a running tool to run on in the background. It can have ended by now (404), or have no
   * such form (409): its card shows that by itself.
   */
  const onSendToBackground = useCallback(
    async (toolCallId: string) => {
      if (!selected) return;
      try {
        await api.postToolCallBackground(selected.sessionId, toolCallId);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 409)) return;
        toastApiError(e);
      }
    },
    [selected],
  );

  /** Mode and sandbox in one save, from the next tool call on; the promise keeps the pick shown. */
  const onChangePermission = useCallback(
    (pick: PermissionPick) => {
      if (!selected || modeSaving) return;
      setPermissionPick({ sessionId: selected.sessionId, pick });
      return api
        .patchSession(selected.sessionId, {
          approvalMode: pick.approvalMode,
          ...(pick.sandbox !== undefined ? { sandbox: pick.sandbox } : {}),
        })
        .then((res) => replace(res.session))
        .catch(async (e: unknown) => {
          toastApiError(e);
          // A message sent meanwhile has made the Session as strict as the button showed it.
          const now = await api.getSession(selected.sessionId).catch(() => null);
          if (now !== null) replace(now.session);
        })
        .finally(() => setPermissionPick(null));
    },
    [selected, modeSaving, replace],
  );
  return {
    ...scope,
    composerRef,
    prefillComposer,
    locale,
    a2uiActions,
    addComposerReference,
    applySessionRow,
    applyTurnThinkingLevel,
    onRecallSteering,
    onInterruptSteering,
    onRecallFollowUp,
    onApprove,
    onSendToBackground,
    onChangePermission,
  };
}
