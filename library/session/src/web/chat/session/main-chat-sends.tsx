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
import { toast } from "@prismshadow/penguin-kit";
import { switchDeskModel } from "@prismshadow/penguin-web/internal-hub";

import { discardUnstartedSession, sessionKey } from "../unstarted-session";
import { handoffMessage, modelSwitchMessage } from "../agent-handoff";
import { promptHooksField } from "../prompt-modes";
import { ifBusy } from "../steer-mode";
import {
  answerLost,
  before,
  passOn,
  postWithFiles,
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

/** What the message box of a conversation sends: messages, and the ways to stop, queue and hand on. */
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
    allItems,
    uiScopeKey,
    syncHealedSessionId,
    switches,
  } = scope;
  // A folder that is gone is said by the line over the message box.
  const { folder, refusedForFolder } = useFolderGone(
    scope.offlineOwner === null ? (selected?.sessionId ?? null) : null,
    stream.taskState !== "idle",
  );
  const userId = scope.user?.userId ?? null;
  /** The modes that are on: every message but a goal names them. */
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
      return sendUnderWay(sent);
    },
    [markDraftSending],
  );

  /** The message whose answer was lost here, while nobody knows yet whether it arrived. */
  const askedAfter = useRef<string | null>(null);
  /** The notice that this is being found out: closed once it is known. */
  const asking = useRef<string | null>(null);
  /** It failed: the text is a draft again, unless the server may have it. */
  const notSent = useCallback(
    (e: unknown, sent: SentDraft, sending: Sending) => {
      if (answerLost(e)) {
        if (isDraftOpen()) askedAfter.current = sent.sentAt;
        loseDraftAnswer();
      } else refuseDraft(sent);
      sending.end(null);
    },
    [refuseDraft, loseDraftAnswer, isDraftOpen],
  );
  /** Says why a message did not go, or that this is being found out (main-chat-transcript.tsx). */
  const sayNotSent = useCallback((e: unknown, context: Parameters<typeof toastApiError>[1]) => {
    if (askedAfter.current !== null && answerLost(e))
      asking.current = toast.warning(S.chat.answerLost);
    else toastApiError(e, context);
  }, []);
  // Then what was found: one that arrived shows in the conversation, and leaves the box by itself.
  useEffect(() => {
    if (askedAfter.current === null) return;
    const open = unanswered?.sentAt === askedAfter.current;
    if (open && sendWaiting) return;
    askedAfter.current = null;
    if (asking.current !== null) toast.close(asking.current);
    asking.current = null;
    if (open && alreadySent === null && handedOn === null) toast.error(S.chat.notArrived);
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
      request: (messageKey: string) => Promise<T>,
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
        const res = await request(key);
        // A word being composed belongs to the box as it is: the message leaves it after that.
        await composed(sent.box);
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

  /** Takes a Session made for a message away again, which is not in it. */
  const discardCreated = useCallback(
    ({ sessionId }: SessionInfo, messageKey: string) =>
      void discardUnstartedSession(sessionId, messageKey, {
        remove: removeSession,
        deleteSession: api.deleteSession,
      }),
    [removeSession],
  );
  /**
   * Lists the Session made for a message, once that is in it. When another window had sent the
   * same message by then, it is in the Session made there, and this one goes.
   */
  const keepCreated = useCallback(
    (session: SessionInfo, tookId: string, messageKey: string) => {
      if (session.sessionId === tookId) addSession(session);
      else discardCreated(session, messageKey);
    },
    [addSession, discardCreated],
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
        const res = await sendHere(selected.sessionId, sent, postedText(input), (messageKey) =>
          postWithFiles(
            sent,
            { input, messageKey, ...how, noLooserThan: shownPermission(selected) },
            (body) => api.postTask(selected.sessionId, body),
          ),
        );
        await syncHealedSessionId(selected.sessionId, res.sessionId);
        // Under a history that could not be read, what was sent shows once it is read again.
        if (historyUnread) readHistory();
        return true;
      } catch (e) {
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
    [postTask, switchesOn],
  );

  /**
   * Hands the message to another Agent or model (`to`): a new conversation begins with `origin`,
   * which says where it comes from, and the message; or it goes on at an employee's `desk`. False
   * leaves it in the box, and takes the empty Session away again.
   */
  const handOn = useCallback(
    async (
      input: TaskInputPart[],
      sent: SentDraft,
      {
        to,
        origin,
        desk,
        create,
        machineId,
        context,
      }: {
        to: string;
        origin: () => string | Promise<string>;
        desk?: (() => Promise<string | null>) | undefined;
        create: (key: string) => ReturnType<typeof api.createSession>;
        machineId: string | null;
        /** The model it goes to, for a failure's words. */
        context: Parameters<typeof toastApiError>[1];
      },
    ): Promise<boolean> => {
      const sending = startSend(sent);
      const messageKey = messageKeyFor(to, sentBody(postedText(input)), sent);
      const first: TaskInputPart = { type: "text", text: await origin() };
      const reloadCompany = () => {
        void company.reloadOrgChart();
        void company.reloadOrgSessions();
      };
      let created: SessionInfo | null = null;
      let atDesk = desk !== undefined;
      try {
        const deskId = desk ? await desk() : null;
        atDesk = deskId !== null;
        if (deskId === null) created = (await create(sessionKey(messageKey))).session;
        const id = deskId ?? created!.sessionId;
        const on = created && machineId !== null ? { machineId } : {};
        markDraftSending(sendingMark(sent, { to: id, key: messageKey, ...on }));
        const res = await postWithFiles(sent, { input: [first, ...input], messageKey }, (body) =>
          api.postTask(id, body),
        );
        if (created) keepCreated(created, res.sessionId, messageKey);
        else reloadCompany();
        await goOnTo(res.sessionId, sent, sending);
        return true;
      } catch (e) {
        // The model may be written and the desk renewed by now; the lists say which.
        if (atDesk) reloadCompany();
        if (created && !answerLost(e)) discardCreated(created, messageKey);
        notSent(e, sent, sending);
        sayNotSent(e, context);
        return false;
      }
    },
    [
      startSend,
      messageKeyFor,
      company,
      markDraftSending,
      keepCreated,
      discardCreated,
      goOnTo,
      notSent,
      sayNotSent,
    ],
  );

  /**
   * `/model`: a new conversation of the same Agent, in the same folder. Its model can't take the
   * history as it is (some want their own thinking back byte for byte): it reads the source's trace
   * itself when it needs to.
   */
  const onSwitchModel = useCallback(
    async (ref: ModelRefDto, input: TaskInputPart[], sent: SentDraft): Promise<boolean> => {
      if (!projectId || !selected) return false;
      const { sessionId, agentId, orgId, workspace, title, approvalMode, sandbox } = selected;
      const { provider, modelId } = ref;
      // The folder is one on that machine.
      const machineId = machineForSession(sessionId);
      return handOn(input, sent, {
        to: `model:${provider}/${modelId}`,
        origin: async () => {
          const { tracePath } = await api
            .getSession(sessionId)
            .then((res) => res.session)
            .catch(() => ({ tracePath: undefined }));
          return modelSwitchMessage({
            sessionId,
            ...(title !== undefined ? { sessionTitle: title } : {}),
            ...(tracePath !== undefined ? { tracePath } : {}),
            workspace,
            prevProvider: selected.provider,
            prevModelId: selected.modelId,
          });
        },
        // An employee's desk isn't forked: the employee gets the model, and the organization goes
        // on with the conversation this one continues in.
        desk:
          orgId === undefined
            ? undefined
            : () => switchDeskModel(api, { projectId, orgId, agentId, sessionId }, ref),
        create: (messageKey) =>
          api.createSession(
            projectId,
            agentId,
            { provider, modelId, workspace, approvalMode, sandbox, messageKey },
            machineId,
          ),
        machineId,
        context: { provider, modelId },
      });
    },
    [projectId, selected, handOn],
  );

  /**
   * `/agent`: a new conversation of that Agent, on the Project's default model. Its permission is
   * this one's. The picker offers this server's Agents, so it is made here.
   */
  const onHandoff = useCallback(
    async (target: AgentSummary, input: TaskInputPart[], sent: SentDraft): Promise<boolean> => {
      if (!projectId || !currentAgent || !selected) return false;
      const { sessionId, workspace, title, approvalMode, sandbox } = selected;
      return handOn(input, sent, {
        to: `agent:${target.agentId}`,
        origin: () =>
          handoffMessage({
            agentId: currentAgent.agentId,
            ...(currentAgent.name !== undefined ? { agentName: currentAgent.name } : {}),
            sessionId,
            workspace,
            ...(title !== undefined ? { sessionTitle: title } : {}),
          }),
        create: (messageKey) =>
          api.createSession(projectId, target.agentId, { approvalMode, sandbox, messageKey }, null),
        machineId: null,
        context: models?.defaultModel ?? {},
      });
    },
    [projectId, currentAgent, selected, models, handOn],
  );

  const onStop = useCallback(async () => {
    if (!selected) return;
    await api.postAbort(selected.sessionId).catch(() => undefined);
  }, [selected]);

  // "Retry" on the line a failed run ended on: the server sends the failed turn's input again. A
  // refusal is thrown on, which gives the button back.
  const onRetry = useCallback(async (): Promise<void> => {
    if (!selected) return;
    try {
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

  /** Held by the server while the conversation is busy, and sent as the next message. */
  const onQueueFollowUp = useCallback(
    (input: TaskInputPart[], _goal: null, sent: SentDraft) =>
      postTask(input, sent, { queueIfBusy: true, ...promptHooksField(switchesOn) }),
    [postTask, switchesOn],
  );

  /**
   * Into the run that is under way, between two turns. "not_running" when it has just ended: the
   * box then sends the message as any other.
   */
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
        await sendHere(selected.sessionId, sent, text, (messageKey) =>
          postWithFiles(
            sent,
            {
              text,
              messageKey,
              ...(images.length > 0 ? { images } : {}),
              ...(files.length > 0 ? { files } : {}),
              ...(audio.length > 0 ? { audio } : {}),
              noLooserThan: shownPermission(selected),
            },
            (body) => api.postSteer(selected.sessionId, body),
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
  /** A queued line's Interrupt: the server stops the run and sends that message first. */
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
  /** Stops the run and sends this right after it. */
  const onInterruptSend = useCallback(
    (input: TaskInputPart[], _goal: null, sent: SentDraft) =>
      postTask(input, sent, { interrupt: true, ...promptHooksField(switchesOn) }),
    [postTask, switchesOn],
  );
  return {
    ...scope,
    folder,
    refusedForFolder,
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
