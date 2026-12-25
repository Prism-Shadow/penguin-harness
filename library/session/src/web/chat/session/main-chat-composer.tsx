import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SessionInfo, SessionPatchRequest } from "@prismshadow/penguin-server/api";
import {
  ApiError,
  a2uiDrafts,
  api,
  approvalKey,
  toastApiError,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import type { ComposerReference, PermissionPick } from "@prismshadow/penguin-web/internal";

import type { A2uiActions } from "@prismshadow/penguin-web/internal";
import type { ComposerControl } from "../chat-input";
import { sentFromStored } from "../sent-draft";

import type { useMainChatSends } from "./main-chat-sends";

/** Exact consecutive main ChatPage statements 136..147; called once, in original order. */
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

  /**
   * The scheduled-tasks panel's exit: the composed prompt lands in this conversation's composer
   * and stops there. Nothing is posted — pressing Send stays the user's move, and the composer
   * then routes it the way it routes anything typed (a steering message while a Task runs, a
   * task otherwise), so this path needs no delivery rules of its own.
   */
  const composerRef = useRef<ComposerControl | null>(null);
  // A message handed on whose answer this page never heard: the person goes on to where it is, as
  // when the answer comes. The composer may not be on screen yet; its draft then holds everything.
  useEffect(() => {
    if (unanswered === null || handedOn === null) return;
    const composer = composerRef.current;
    const sent = composer?.sentBefore(unanswered) ?? sentFromStored(sessionDraft, unanswered);
    void goOnTo(handedOn.sessionId, sent).then(() => composer?.clearSent(sent));
  }, [unanswered, handedOn, sessionDraft, goOnTo]);
  const prefillComposer = useCallback((text: string) => {
    // An empty pin list: a schedule prompt names no Skills, so the composer's own selection stands.
    composerRef.current?.fillPrompt(text, []);
  }, []);
  /**
   * A reply's choice or form block answers through the same exit: the picked text lands in the
   * composer (replacing typed text only after the user confirms) and Send stays the user's move;
   * its "Other…" fills nothing, which empties what an earlier pick put there. The open
   * question's answers in progress are kept in this browser per Session (lib/a2ui-drafts.ts),
   * so a reload finds them. The transcript decides which reply may use these (see
   * MessageItems); memoized because the blocks read them through context, past the memoized
   * Markdown.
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
  /**
   * The Files panel's exit into the conversation — a `@path` reference, or a fenced block
   * around what was selected in a preview — and the message stream's, an excerpt of the
   * conversation selected in it. Nothing is sent and nothing already typed is disturbed: the
   * surface contributes a part of a message the user is writing.
   */
  /** Staged as a chip, so the draft keeps whatever the user was in the middle of writing. */
  const addComposerReference = useCallback((reference: ComposerReference) => {
    composerRef.current?.addReference(reference);
  }, []);

  // A fresh Session row from the server, applied wherever the page reads the row from: the
  // paged list, and the direct lookup's copy for a row the list does not hold (see
  // resolveRoutedSession).
  const applySessionRow = useCallback(
    (session: SessionInfo) => {
      replace(session);
      setFetchedSession((cur) =>
        cur !== null && cur.sessionId === session.sessionId ? session : cur,
      );
    },
    [replace],
  );

  // Pins a picked level on the Session so it outlives this tab: PATCH, then swap the
  // returned row into the session store (the picker reads it back from there); it applies
  // from the next LLM request (a pick mid-chat reaches here through the confirm dialog, which
  // offers to compact first). Modeled on onChangePermission — a failed write surfaces as a
  // toast and leaves the level as it was, rather than showing a level the server does not have.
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

  // Recall a queued message back into the composer (#287): the DELETE returns the original
  // content (text / images / files) and the input area restores it as the draft. A 409 —
  // not_pending (steering already delivered) or follow_up_started (the follow-up already
  // became a task) — surfaces as a toast, each with its own sentence; the queued hint
  // retires on its own via the re-broadcast task_state. A recalled steer's row leaves the
  // queued tray at once, as its text lands in the composer.
  const { forgetSteering } = stream;
  const { noteRecalled } = scope;
  const onRecallSteering = useCallback(
    async (steerId: string) => {
      if (!selected) return null;
      try {
        const recalled = await api.recallSteer(selected.sessionId, steerId);
        noteRecalled(steerId);
        forgetSteering(steerId);
        return recalled;
      } catch (e) {
        toastApiError(e);
        return null;
      }
    },
    [selected, noteRecalled, forgetSteering],
  );

  // Interrupt on a queued steer's row: the server moves it to the head of the follow-up queue
  // as an interrupt, so its row leaves the steering tray at once, and the follow-up line that
  // says it is going out takes over.
  const { onInterruptSteering: interruptSteering } = scope;
  const onInterruptSteering = useCallback(
    async (steerId: string) => {
      const ok = await interruptSteering(steerId);
      if (ok) forgetSteering(steerId);
      return ok;
    },
    [interruptSteering, forgetSteering],
  );

  const onRecallFollowUp = useCallback(
    async (followUpId: string) => {
      if (!selected) return null;
      try {
        // A queued follow-up carries no thinking level of its own: the level lives on the
        // Session and applies per model context, so a resend goes out at whatever the Session
        // is pinned to.
        const recalled = await api.recallFollowUp(selected.sessionId, followUpId);
        noteRecalled(followUpId);
        return recalled;
      } catch (e) {
        toastApiError(e);
        return null;
      }
    },
    [selected, noteRecalled],
  );

  // By the functions and not by `stream`, which is a new object on every render: the messages take
  // this with their context, and a new one draws them all again.
  const { markLocalDecision, resolveApproval, forgetLocalDecision } = stream;
  const onApprove = useCallback(
    async (toolCallId: string, decision: "allow" | "deny", origin: string[], id?: string) => {
      if (!selected) return;
      const key = approvalKey(origin, toolCallId);
      // A decision clicked locally is marked "manual"; removed from the pending table keyed by the origin composite key.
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

  // "Move to background" on an executing tool call: the call returns a background handle and
  // the turn carries on. 404 means it finished in the click's race window and 409 that the
  // tool has no background form — the card settles on its own either way, so neither is worth
  // a toast; anything else is a real failure the user should see.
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

  // A preset from the permission button: the approval mode and the Session's own sandbox
  // policy in one PATCH, applied from the next tool call and command. A refused change (a
  // non-admin loosening past the server's settings) stores nothing — the route checks every
  // field before writing any — so the Session is as it was, and the toast says why.
  const onChangePermission = useCallback(
    (pick: PermissionPick) => {
      if (!selected || modeSaving) return;
      setPermissionPick({ sessionId: selected.sessionId, pick });
      // Returned so the permission button keeps the pick on screen until the save settles.
      return api
        .patchSession(selected.sessionId, {
          approvalMode: pick.approvalMode,
          // Absent for an approval-mode pick: the Session's policy is left as it is.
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
