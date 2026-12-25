import { useCallback, useEffect, useRef } from "react";
import type {
  AgentSummary,
  InterruptRequest,
  ModelRefDto,
  SessionInfo,
  SteerRequest,
  TaskCreateRequest,
} from "@prismshadow/penguin-server/api";
import type { TaskInputPart } from "@prismshadow/penguin-library-plugin/types";
import {
  ApiError,
  S,
  api,
  machineForSession,
  shownPermission,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { toastAttention, toastError, withdrawToast } from "@prismshadow/penguin-ui";
import { switchDeskModel } from "@prismshadow/penguin-web/internal-hub";

import { discardUnstartedSession, sessionKey } from "../unstarted-session";
import { handoffMessage, modelSwitchMessage } from "../agent-handoff";
import { promptHooksField } from "../prompt-modes";
import { ifBusy } from "../steer-mode";
import {
  answerLost,
  before,
  passOn,
  postedText,
  sendUnderWay,
  sendingMark,
  sentBody,
  type SentDraft,
} from "../sent-draft";
import type { SendingMark } from "../draft-cache";
import { composed } from "../type-ahead";
import type { useMainChatLifecycle } from "./main-chat-lifecycle";
import { useFolderGone } from "./use-folder-gone";

type Sending = ReturnType<typeof sendUnderWay>;

/** Exact consecutive main ChatPage statements 129..135; called once, in original order. */
export function useMainChatSends(scope: ReturnType<typeof useMainChatLifecycle>) {
  const {
    navigate,
    company,
    currentAgent,
    projectId,
    addSession,
    removeSession,
    models,
    selected,
    stream,
    discardSessionDraft,
    markDraftSending,
    refuseDraft,
    loseDraftAnswer,
    messageKeyFor,
    unanswered,
    waitingHere,
    alreadySent,
    handedOn,
    sendWaiting,
    isDraftOpen,
    storedDraftKey,
    allItems,
    turnThinkingLevel,
    uiScopeKey,
    syncHealedSessionId,
    switches,
  } = scope;
  // A folder that is gone is said by the line over the message box, not by a toast.
  const { folder, refusedForFolder } = useFolderGone(
    scope.offlineOwner === null ? (selected?.sessionId ?? null) : null,
    stream.taskState !== "idle",
  );
  const userId = scope.user?.userId ?? null;
  /** The composer's switches that are on (prompt-modes.ts): every Task but a goal names them. */
  const switchesOn = switches.on;
  const itemsRef = useRef(allItems);
  itemsRef.current = allItems;
  const waitingRef = useRef(waitingHere);
  waitingRef.current = waitingHere;
  /** The last message a conversation took from this page. */
  const lastTaken = useRef<{ id: string; mark: SendingMark } | null>(null);

  const { retry: readHistory } = stream;
  const historyUnread = stream.error !== null || stream.unread !== null;
  /**
   * A message goes out. Its draft is marked before anything is asked for (sent-draft.ts), and a
   * page this conversation is opened in meanwhile knows that it is on its way.
   */
  const startSend = useCallback(
    (sent: SentDraft, at: Parameters<typeof sendingMark>[1] = {}): Sending => {
      markDraftSending(sendingMark(sent, at));
      return sendUnderWay(sent, storedDraftKey);
    },
    [markDraftSending, storedDraftKey],
  );

  /** The message whose answer was lost here, while nobody knows yet whether it arrived. */
  const askedAfter = useRef<string | null>(null);
  /** It failed: the text is a draft again, unless the server may have it. */
  const notSent = useCallback(
    (e: unknown, sent: SentDraft, sending: Sending) => {
      if (answerLost(e)) {
        if (isDraftOpen()) askedAfter.current = sent.sentAt;
        loseDraftAnswer();
      } else refuseDraft(sent);
      sending.end(null, answerLost(e));
    },
    [refuseDraft, loseDraftAnswer, isDraftOpen],
  );
  /** Says why a message did not go, or that this is being found out (main-chat-transcript.tsx). */
  const sayNotSent = useCallback((e: unknown, context: Parameters<typeof toastApiError>[1]) => {
    if (askedAfter.current !== null && answerLost(e)) toastAttention(S.chat.answerLost);
    else toastApiError(e, context);
  }, []);
  // Then what was found: one that arrived shows in the conversation, and leaves the box by itself.
  useEffect(() => {
    if (askedAfter.current === null) return;
    const open = unanswered?.sentAt === askedAfter.current;
    if (open && sendWaiting) return;
    askedAfter.current = null;
    withdrawToast(S.chat.answerLost);
    if (open && alreadySent === null && handedOn === null) toastError(S.chat.notArrived);
  }, [unanswered, sendWaiting, alreadySent, handedOn]);

  /**
   * Sends to the conversation the message was written in. It leaves the draft once it is accepted:
   * a reload in between, or a connection that dropped the answer, leaves the mark, and the
   * transcript says whether the message arrived.
   */
  const sendHere = useCallback(
    async <T,>(
      id: string,
      sent: SentDraft,
      posted: string,
      request: (messageKey: string, draft: string) => Promise<T>,
    ) => {
      const body = sentBody(posted);
      const key = messageKeyFor(id, body, sent);
      const last = lastTaken.current?.id === id ? lastTaken.current.mark : null;
      // The first try may have arrived all the same: then it is as old as that one.
      const { after, already } =
        unanswered?.key === key
          ? unanswered
          : before(body, itemsRef.current, waitingRef.current, last);
      const at = { key, body, after, already };
      const sending = startSend(sent, at);
      try {
        sending.postedTo({ sessionId: id, messageKey: key });
        const res = await request(key, await sending.draft);
        lastTaken.current = { id, mark: sendingMark(sent, at) };
        discardSessionDraft(sent);
        sending.end({ sessionId: id, attachments: sent.attachments });
        return res;
      } catch (e) {
        notSent(e, sent, sending);
        throw e;
      }
    },
    [startSend, notSent, discardSessionDraft, messageKeyFor, unanswered],
  );

  /**
   * Handed to another Agent or model, the message began the conversation `id`: that is where the
   * person goes, with what they wrote after it. Whoever has left this conversation meanwhile stays
   * where they are, and finds that text here; one who came back goes on from the page they see.
   */
  const goOnTo = useCallback(
    async (id: string, sent: SentDraft, sending?: Sending) => {
      // A word still being composed belongs to this page's box: the change waits for it.
      await composed(sent.box);
      const goes = isDraftOpen() && !sending?.followed();
      if (goes) passOn(sent, id, userId, uiScopeKey);
      discardSessionDraft(sent);
      sending?.end({ sessionId: id, attachments: sent.attachments });
      if (goes) navigate(`/chat/${id}`);
    },
    [userId, uiScopeKey, isDraftOpen, discardSessionDraft, navigate],
  );

  /**
   * Lists the Session made for a message, once that is in it. When another window had sent the
   * same message by then, it is in the Session made there, and this one goes.
   */
  const keepCreated = useCallback(
    (session: SessionInfo, tookId: string, messageKey: string) => {
      if (session.sessionId === tookId) addSession(session);
      else {
        void discardUnstartedSession(session.sessionId, messageKey, {
          remove: removeSession,
          deleteSession: api.deleteSession,
        });
      }
    },
    [addSession, removeSession],
  );

  /** A Task from the composer; false leaves the message in the box, to be fixed and sent again. */
  const postTask = useCallback(
    async (
      input: TaskInputPart[],
      sent: SentDraft,
      how: Omit<TaskCreateRequest, "input">,
    ): Promise<boolean> => {
      if (!selected) return false;
      try {
        // No thinking level rides a task: the level belongs to the model context (pinned on
        // the Session through PATCH, see applyTurnThinkingLevel).
        const res = await sendHere(
          selected.sessionId,
          sent,
          postedText(input),
          (messageKey, draft) =>
            api.postTask(
              selected.sessionId,
              { input, messageKey, ...how, noLooserThan: shownPermission(selected) },
              draft,
            ),
        );
        await syncHealedSessionId(selected.sessionId, res.sessionId);
        // Under a history that could not be read, what was sent shows once it is read again.
        if (historyUnread) readHistory();
        return true;
      } catch (e) {
        // The error copy includes the session model's upstream id.
        if (!refusedForFolder(e))
          sayNotSent(e, { provider: selected.provider, modelId: selected.modelId });
        return false;
      }
    },
    [
      selected,
      sendHere,
      sayNotSent,
      syncHealedSessionId,
      refusedForFolder,
      historyUnread,
      readHistory,
    ],
  );

  const onSend = useCallback(
    (input: TaskInputPart[], goal: { budget: number } | null, sent: SentDraft) =>
      postTask(
        input,
        sent,
        goal ? { goal } : { ...ifBusy(switchesOn), ...promptHooksField(switchesOn) },
      ),
    [postTask, turnThinkingLevel, switchesOn],
  );

  // /model switch (handoff-style, mirroring onHandoff exactly): opens a NEW session for the
  // SAME agent on the picked model via the normal createSession API — deliberately with the
  // SOURCE session's Workspace, so files the conversation refers to stay reachable — then
  // posts a first task whose input starts with a [model_switch_from] source block (source
  // session id / its latest trace path / workspace / previous model pair) followed by the
  // user's remainder text and images. The earlier history is NOT injected into the new
  // context (some models require thinking payloads and provider fidelity byte-for-byte on
  // history replay, which cannot cross models); the model reads the source trace file itself
  // when it needs the context. Returns false on failure, keeping the draft so it can be
  // resent (the empty session that never got its first message is deleted, like handoff).
  const onSwitchModel = useCallback(
    async (ref: ModelRefDto, input: TaskInputPart[], sent: SentDraft): Promise<boolean> => {
      if (!projectId || !selected) return false;
      const sending = startSend(sent);
      const messageKey = messageKeyFor(
        `model:${ref.provider}/${ref.modelId}`,
        sentBody(postedText(input)),
        sent,
      );
      // The source's latest trace file path comes from the single-session GET (list rows
      // don't carry it); best-effort — a brand-new source has no trace, the block then
      // simply omits the line.
      const tracePath = await api
        .getSession(selected.sessionId)
        .then((res) => res.session.tracePath)
        .catch(() => undefined);
      const origin: TaskInputPart = {
        type: "text",
        text: modelSwitchMessage({
          sessionId: selected.sessionId,
          ...(selected.title !== undefined ? { sessionTitle: selected.title } : {}),
          ...(tracePath !== undefined ? { tracePath } : {}),
          workspace: selected.workspace,
          prevProvider: selected.provider,
          prevModelId: selected.modelId,
        }),
      };
      // A desk is not forked: the switch is the EMPLOYEE's. Its model goes into the chart and
      // its desk is renewed onto it (features/company/desk-model.ts), so the organization —
      // its sidebar, its calendar rounds, its @mentions — follows to the Session the person
      // is now talking in, instead of staying on the old one while a stray one is opened.
      if (selected.orgId !== undefined) {
        try {
          const deskId = await switchDeskModel(
            api,
            {
              projectId,
              orgId: selected.orgId,
              agentId: selected.agentId,
              sessionId: selected.sessionId,
            },
            ref,
          );
          if (deskId !== null) {
            markDraftSending(sendingMark(sent, { to: deskId, key: messageKey }));
            sending.postedTo({ sessionId: deskId, messageKey });
            const res = await api.postTask(
              deskId,
              { input: [origin, ...input], messageKey },
              await sending.draft,
            );
            void company.reloadOrgChart();
            void company.reloadOrgSessions();
            await goOnTo(res.sessionId, sent, sending);
            return true;
          }
        } catch (e) {
          // The model may be written and the desk renewed by now; the lists say which.
          void company.reloadOrgChart();
          void company.reloadOrgSessions();
          notSent(e, sent, sending);
          sayNotSent(e, { provider: ref.provider, modelId: ref.modelId });
          return false;
        }
      }
      let createdId: string | null = null;
      try {
        const created = await api.createSession(
          projectId,
          selected.agentId,
          {
            provider: ref.provider,
            modelId: ref.modelId,
            workspace: selected.workspace,
            approvalMode: selected.approvalMode,
            sandbox: selected.sandbox,
            messageKey: sessionKey(messageKey),
          },
          // On the machine the source Session is on: the Workspace being carried over is a
          // directory THERE, and this server would refuse a path it does not have
          // ("Workspace does not exist or is inaccessible"). The machine travels with the
          // path, here as everywhere.
          machineForSession(selected.sessionId),
        );
        createdId = created.session.sessionId;
        const machineId = machineForSession(selected.sessionId);
        sending.postedTo({ sessionId: createdId, messageKey, machineId });
        markDraftSending(
          sendingMark(sent, {
            to: createdId,
            key: messageKey,
            ...(machineId === null ? {} : { machineId }),
          }),
        );
        const res = await api.postTask(
          createdId,
          { input: [origin, ...input], messageKey },
          await sending.draft,
        );
        keepCreated(created.session, res.sessionId, messageKey);
        await goOnTo(res.sessionId, sent, sending);
        return true;
      } catch (e) {
        // Out of the list first, then off the server (unstarted-session.ts).
        if (createdId && !answerLost(e)) {
          void discardUnstartedSession(createdId, messageKey, {
            remove: removeSession,
            deleteSession: api.deleteSession,
          });
        }
        notSent(e, sent, sending);
        sayNotSent(e, { provider: ref.provider, modelId: ref.modelId });
        return false;
      }
    },
    [
      projectId,
      selected,
      keepCreated,
      removeSession,
      messageKeyFor,
      markDraftSending,
      startSend,
      notSent,
      sayNotSent,
      goOnTo,
      company,
    ],
  );

  // /agent handoff: doesn't use the current Session — creates a new chat for the picked agent
  // (approval mode carries over from the input area's current value; model/Workspace use the
  // creation defaults). The first input = a [handoff_from] source block (current agent / Session
  // / Workspace info) + the user's input and images; jumps to the new
  // chat once sent.
  // Returns false on failure, keeping the draft so it can be resent (deletes the empty Session that never got its first message sent).
  const onHandoff = useCallback(
    async (target: AgentSummary, input: TaskInputPart[], sent: SentDraft): Promise<boolean> => {
      if (!projectId || !currentAgent || !selected) return false;
      const origin: TaskInputPart = {
        type: "text",
        text: handoffMessage({
          agentId: currentAgent.agentId,
          ...(currentAgent.name !== undefined ? { agentName: currentAgent.name } : {}),
          sessionId: selected.sessionId,
          workspace: selected.workspace,
          ...(selected.title !== undefined ? { sessionTitle: selected.title } : {}),
        }),
      };
      let createdId: string | null = null;
      const sending = startSend(sent);
      const messageKey = messageKeyFor(
        `agent:${target.agentId}`,
        sentBody(postedText(input)),
        sent,
      );
      try {
        // This server's Agent list is what the /agent picker offers, so the new chat is created
        // here, whichever machine the conversation handed off from is on.
        const created = await api.createSession(
          projectId,
          target.agentId,
          {
            approvalMode: selected.approvalMode,
            sandbox: selected.sandbox,
            messageKey: sessionKey(messageKey),
          },
          null,
        );
        createdId = created.session.sessionId;
        sending.postedTo({ sessionId: createdId, messageKey, machineId: null });
        markDraftSending(sendingMark(sent, { to: createdId, key: messageKey }));
        const res = await api.postTask(
          createdId,
          { input: [origin, ...input], messageKey },
          await sending.draft,
        );
        keepCreated(created.session, res.sessionId, messageKey);
        await goOnTo(res.sessionId, sent, sending);
        return true;
      } catch (e) {
        // Out of the list first, then off the server (unstarted-session.ts).
        if (createdId && !answerLost(e)) {
          void discardUnstartedSession(createdId, messageKey, {
            remove: removeSession,
            deleteSession: api.deleteSession,
          });
        }
        notSent(e, sent, sending);
        // The new chat uses the project's default model (createSession doesn't specify a model reference), so the error copy's model context follows suit.
        sayNotSent(e, models?.defaultModel ?? {});
        return false;
      }
    },
    [
      projectId,
      currentAgent,
      selected,
      keepCreated,
      removeSession,
      messageKeyFor,
      markDraftSending,
      startSend,
      notSent,
      sayNotSent,
      goOnTo,
      models,
    ],
  );

  const onStop = useCallback(async () => {
    if (!selected) return;
    await api.postAbort(selected.sessionId).catch(() => undefined);
  }, [selected]);

  // "Retry" on the line a failed run ended on: the Session runs once with no new input and
  // sends the failed turn's held input on its own. A refusal surfaces as a toast — nothing held
  // (a later message already sent it) has its own sentence, anything else reads like a failed
  // send — and is rethrown, which enables the button again.
  const onRetry = useCallback(async (): Promise<void> => {
    if (!selected) return;
    try {
      // Same shape as tasks: the response carries the Session's actual id.
      const res = await api.postRetry(selected.sessionId);
      await syncHealedSessionId(selected.sessionId, res.sessionId);
    } catch (e) {
      if (!refusedForFolder(e)) {
        toastApiError(e, {
          provider: selected.provider,
          modelId: selected.modelId,
          ...(e instanceof ApiError && e.code === "nothing_to_retry"
            ? { text: S.chat.retryNothing }
            : {}),
        });
      }
      throw e;
    }
  }, [selected, syncHealedSessionId, refusedForFolder]);

  // Follow-up queue: post the full input with queueIfBusy — a busy session holds it
  // server-side and auto-sends it as an ordinary next task once this run finishes (the
  // "N queued" count arrives via task_state). Succeeds either way (queued or started
  // directly in the completion race), so the input area clears the draft on true.
  // The per-turn thinking level rides along exactly as it does on onSend: the level is the
  // one picked when the follow-up was composed, and the server keeps it with the queued
  // input and applies it at auto-start (see TaskCreateRequest.queueIfBusy).
  const onQueueFollowUp = useCallback(
    (input: TaskInputPart[], _goal: null, sent: SentDraft) =>
      postTask(input, sent, { queueIfBusy: true, ...promptHooksField(switchesOn) }),
    [postTask, turnThinkingLevel, switchesOn],
  );

  // Mid-run steering: the message is queued on the server and delivered between turns as a
  // standalone `[user_steering]` user message followed by its images (visible once they
  // arrive over SSE / from the Trace); file attachments land in the Session scratchpad and
  // ride the steering text as `[attached file: <path>]` lines, exactly as a task's do. On
  // "queued" the localStorage draft is discarded, like a successful send — without this a
  // reload resurrects the already-sent text as a draft, and re-sending it duplicates the
  // steering message (#136). "not_running" (409) means no Task is in progress anymore (race
  // with completion): the input area then falls back to its **full** normal send path —
  // skills and the whole draft included — rather than a text+images task.
  const onSteer = useCallback(
    async (
      text: string,
      images: SteerRequest["images"] = [],
      files: SteerRequest["files"] = [],
      sent: SentDraft,
      audio: string[] = [],
    ): Promise<"queued" | "not_running" | "failed"> => {
      if (!selected) return "failed";
      try {
        await sendHere(selected.sessionId, sent, text, (messageKey, draft) =>
          api.postSteer(
            selected.sessionId,
            {
              text,
              messageKey,
              ...(images.length > 0 ? { images } : {}),
              ...(files.length > 0 ? { files } : {}),
              ...(audio.length > 0 ? { audio } : {}),
              noLooserThan: shownPermission(selected),
            },
            draft,
          ),
        );
        return "queued";
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) return "not_running";
        if (!refusedForFolder(e))
          sayNotSent(e, { provider: selected.provider, modelId: selected.modelId });
        return "failed";
      }
    },
    [selected, sendHere, sayNotSent, refusedForFolder],
  );
  // The Interrupt link on a queued line: the server stops the run and sends that follow-up or
  // steering message first. A 409 (already started, already delivered) is a toast in its own
  // words — the recall's sentences talk about taking a message back; the line retires on its
  // own via the next task_state.
  const interruptWaiting = useCallback(
    async (target: InterruptRequest): Promise<boolean> => {
      if (!selected) return false;
      try {
        await api.postInterrupt(selected.sessionId, target);
        return true;
      } catch (e) {
        toastApiError(
          e,
          e instanceof ApiError && (e.code === "not_pending" || e.code === "follow_up_started")
            ? { text: S.chat.interruptAlreadySent }
            : {},
        );
        return false;
      }
    },
    [selected],
  );
  const onInterruptFollowUp = useCallback(
    (followUpId: string) => interruptWaiting({ followUpId }),
    [interruptWaiting],
  );
  const onInterruptSteering = useCallback(
    (steerId: string) => interruptWaiting({ steerId }),
    [interruptWaiting],
  );
  // Interrupt, then send: post the full input with `interrupt` — a busy session stops its run
  // and sends this right after the turn it cut (the abort's carry-over goes out ahead of it,
  // with the undelivered steering), an idle one just starts it. Same success contract as the
  // queue: the input area clears the draft on true.
  const onInterruptSend = useCallback(
    (input: TaskInputPart[], _goal: null, sent: SentDraft) =>
      postTask(input, sent, { interrupt: true, ...promptHooksField(switchesOn) }),
    [postTask, switchesOn],
  );
  return {
    ...scope,
    folder,
    goOnTo,
    onSend,
    onSwitchModel,
    onHandoff,
    onStop,
    onRetry,
    onQueueFollowUp,
    onSteer,
    onInterruptSend,
    onInterruptFollowUp,
    onInterruptSteering,
  };
}
