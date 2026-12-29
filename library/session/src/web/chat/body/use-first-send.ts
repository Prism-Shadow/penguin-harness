/**
 * The first message of a conversation. Only now is its Session created, on the machine of the
 * folder, and the message posted to it; then the person goes on to it. Whatever fails on the way,
 * the words stay in the box or go with the person, and a page that is left or loaded again
 * meanwhile finds out what became of them (sent-draft.ts).
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router";
import type { ModelInfo, SessionCreateRequest, SessionInfo } from "@prismshadow/penguin-server/api";
import type { TaskInputPart } from "@prismshadow/penguin-library-plugin/types";
import { toast } from "@prismshadow/penguin-kit";
import {
  S,
  api,
  passOnDraftUploads,
  randomHex,
  rememberSessionMachine,
  toastApiError,
  usePageWorkspace,
  useSessionsBase,
  type DraftUploads,
} from "@prismshadow/penguin-web/internal";

import { adoptDockScope, currentDockScope } from "../../dock";
import type { ComposerControl } from "../chat-input";
import { requestedPermission, type DraftPermission } from "../draft-permission";
import { promptHooksField, saveSessionPromptModes } from "../prompt-modes";
import {
  answerLost,
  followSend,
  isRewritten,
  isUnderWay,
  landedAt,
  messageKey,
  notePosted,
  passOn,
  postWithFiles,
  postedText,
  sendUnderWay,
  sendingMark,
  sentBody,
  takeSentFromDraft,
  whereArrived,
  whereUnsent,
  type SentDraft,
} from "../sent-draft";
import { handOverSession } from "../session-handover";
import { ensureSessionUiSnapshot } from "../session-ui-state";
import { composed } from "../type-ahead";
import { discardUnstartedSession, sessionKey } from "../unstarted-session";
import { useSendWait } from "../use-send-wait";
import type { useKeptDraft } from "./use-kept-draft";

export function useFirstSend({
  userId,
  projectId,
  draftId,
  kept,
  uploads,
  composerRef,
  agentId,
  model,
  workspace,
  machineId,
  picked,
  shown,
  modesOn,
  ready,
  failed,
  askAgain,
  notSentBecause,
}: {
  userId: string | null;
  projectId: string;
  draftId: string | undefined;
  kept: ReturnType<typeof useKeptDraft>;
  uploads: DraftUploads | undefined;
  composerRef: RefObject<ComposerControl | null>;
  /** The Agent and the model it begins with, once they are known. */
  agentId: string | null;
  model: ModelInfo | undefined;
  workspace: string;
  machineId: string | null;
  /** The permission the person picked, and the one the button shows. */
  picked: Parameters<typeof requestedPermission>[2];
  shown: DraftPermission | null;
  /** The modes that are on. */
  modesOn: string[];
  /** Everything a Session needs is known; or something of it could not be read. */
  ready: boolean;
  failed: boolean;
  /** Reads again what a waiting message misses. */
  askAgain: () => void;
  /** Why a message whose wait is over did not go. */
  notSentBecause: () => string;
}) {
  const navigate = useNavigate();
  const { add, remove } = useSessionsBase();
  const page = usePageWorkspace();
  const uiScopeKey = page ? `${page.accountScope}:${page.scope}` : null;
  const { written } = kept;
  const takeBackRef = useRef(() => {});
  /** Whether this draft is still what is on screen: a send can outlast it. */
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => void (isOpen.current = false);
  }, []);
  /** The page is on its way to the new conversation: the box still shows the text, and is done. */
  const hasGoneOn = useRef(false);

  /**
   * The message is in the Session `id`, and leaves the draft with all it carried. Someone still here
   * goes on to it, with what they wrote since; else that stays, and the Session waits in the
   * sidebar. The draft's docks go along, or the next new chat would open with them.
   */
  const goOn = (sent: SentDraft, id: string, dockScope: string) => {
    const follows = adoptDockScope(dockScope, id, isOpen.current);
    // The pending save would write the message back.
    kept.cancel();
    const now = written.current;
    now.sending = null;
    now.id = randomHex(16);
    now.aiPrefill = false;
    uploads?.tray.clearSent(sent.attachments, machineId);
    if (follows) {
      passOn(sent, id, userId, uiScopeKey);
      const composer = ensureSessionUiSnapshot(uiScopeKey, id)?.composer;
      if (userId && uploads && composer) {
        // An empty tray too: after a reload its files can still be on their way back.
        composer.tray = uploads.tray;
        passOnDraftUploads(userId, projectId, draftId, id);
      }
    }
    const rest = sent.left();
    now.text = rest.text;
    now.skills = rest.skills;
    if (sent.goal) now.goal = undefined;
    // From wherever the draft is kept by now: it may have been parked since.
    const isTaken =
      userId !== null && takeSentFromDraft(userId, projectId, draftId, sent, { all: follows });
    const hasMore = rest.text !== "" || rest.skills.length > 0 || uploads?.tray.isEmpty === false;
    if (isTaken && !follows && isOpen.current && hasMore) kept.save();
    if (!follows) return;
    hasGoneOn.current = true;
    navigate(`/chat/${id}`, { replace: true });
  };
  const goOnRef = useRef(goOn);
  goOnRef.current = goOn;

  /**
   * Whether the message this draft is marked with arrived; then the page goes on to where it is, unless
   * other words stand in the box by now: they are the next new chat.
   * Asked once at a time: an Enter while the page asks waits for the same answer.
   */
  const asking = useRef<Promise<boolean> | null>(null);
  const arrived = useCallback((): Promise<boolean> => {
    const ask = async () => {
      const mark = written.current.sending;
      const landed = mark && landedAt(await whereArrived(mark, null, () => isOpen.current));
      if (!mark || !landed || !userId) return false;
      const follows = isOpen.current && !isRewritten(mark);
      const sent = follows ? composerRef.current?.sentBefore(mark) : undefined;
      if (sent === undefined) {
        // By then they can be on their way themselves, under a mark of their own.
        if (written.current.sending?.sentAt === mark.sentAt) written.current.sending = null;
        uploads?.tray.clearSent(landed.attachments, machineId);
        takeSentFromDraft(userId, projectId, draftId, mark);
        return true;
      }
      const dockScope = currentDockScope();
      await composed(sent.box);
      goOnRef.current({ ...sent, attachments: landed.attachments }, landed.sessionId, dockScope);
      return true;
    };
    asking.current ??= ask().finally(() => (asking.current = null));
    return asking.current;
  }, [userId, projectId, draftId, uploads, machineId, composerRef, written]);
  /** This page was loaded or opened again while the message was on its way. */
  const [following, setFollowing] = useState(() => isUnderWay(written.current.sending));
  useEffect(() => {
    const release = followSend(written.current.sending);
    void arrived().then(() => hasGoneOn.current || setFollowing(false));
    return release;
  }, [arrived, written]);
  /** Other words stand in the box than those on their way: they are a message of their own. */
  const [isAnother, setIsAnother] = useState(false);
  const noteText = useCallback(() => {
    takeBackRef.current();
    setIsAnother(isRewritten(written.current.sending));
  }, [written]);
  /** The connection ended before the answer: Send waits until the message is found, or isn't. */
  const [checking, setChecking] = useState(false);
  const askAfterLost = async () => {
    const notice = toast.warning(S.chat.answerLost);
    setChecking(true);
    const went = await arrived();
    toast.close(notice);
    if (went || !isOpen.current) return;
    setChecking(false);
    toast.error(S.chat.notArrived);
  };

  /** The message did not go: its text is a draft again. */
  const draftAgain = () => {
    written.current.sending = null;
    if (isOpen.current) kept.save();
  };
  /** The Session is being made with the permission it was given: a pick now would be lost. */
  const [creating, setCreating] = useState(false);
  const isSending = useRef(false);
  const sendNow = async (
    input: TaskInputPart[],
    goal: { budget: number } | null,
    sent: SentDraft,
    shownThen: DraftPermission | null,
  ): Promise<boolean> => {
    if (!agentId || !model || isSending.current) return false;
    isSending.current = true;
    setCreating(true);
    const sending = sendUnderWay(sent);
    // Named now: by the time there is a Session, another conversation can be on screen.
    const dockScope = currentDockScope();
    const key = messageKey(written.current.id, "", sentBody(postedText(input)), sent);
    let created: SessionInfo | null = null;
    /** Takes a Session without a message away again, or every try would leave one in the sidebar. */
    const discard = (id: string) =>
      void discardUnstartedSession(id, key, { remove, deleteSession: api.deleteSession });
    try {
      const body: SessionCreateRequest = {
        ...(await requestedPermission(projectId, machineId, picked, shownThen)),
        modelId: model.modelId,
        provider: model.provider,
        ...(workspace.trim() && { workspace: workspace.trim() }),
        messageKey: sessionKey(key),
      };
      created = (await api.createSession(projectId, agentId, body, machineId)).session;
      const { sessionId } = created;
      // The first Task may use what the draft holds, such as its browser pages.
      await handOverSession(dockScope, sessionId);
      if (userId) {
        const at = { to: sessionId, key, ...(machineId && { machineId }) };
        written.current.sending = sendingMark(sent, at);
        notePosted(userId, projectId, draftId, written.current.sending);
      }
      const { sessionId: id } = await postWithFiles(
        sent,
        { input, messageKey: key, ...(goal ? { goal } : promptHooksField(modesOn)) },
        (body) => api.postTask(sessionId, body),
      );
      await handOverSession(sessionId, id);
      if (userId) saveSessionPromptModes(userId, id, modesOn);
      // The server names another Session when it restarted in between, or when another window sent
      // this draft first. Which machine that one is on has to be known before it is asked for.
      if (id !== sessionId) {
        rememberSessionMachine(id, machineId);
        discard(sessionId);
      }
      // Read again: it has got its title since.
      const fresh = await api.getSession(id).catch(() => null);
      add(fresh?.session ?? { ...created, sessionId: id });
      await composed(sent.box);
      if (!sending.followed()) goOnRef.current(sent, id, dockScope);
      sending.end({ sessionId: id, attachments: sent.attachments });
      return true;
    } catch (e) {
      // Without an answer the server may have the message: the draft stays marked, and is asked
      // about before it can be sent again.
      const isLost = created !== null && answerLost(e);
      if (created && !isLost) {
        await handOverSession(created.sessionId, dockScope);
        discard(created.sessionId);
      }
      sending.end(null);
      if (isLost && isOpen.current) void askAfterLost();
      else {
        toastApiError(e, { provider: model.provider, modelId: model.modelId });
        if (!isLost) draftAgain();
      }
      return false;
    } finally {
      isSending.current = false;
      setCreating(false);
    }
  };

  const { waiting, wait, takeBack } = useSendWait({ ready, failed });
  takeBackRef.current = takeBack;
  /** The notice of what the last message missed: closed once someone tries again. */
  const said = useRef<string | null>(null);
  const closeNotice = useCallback(() => {
    if (said.current !== null) toast.close(said.current);
    said.current = null;
  }, []);
  // As of the latest render: a message can wait through several.
  const latest = useRef({ ready, sendNow, askAgain, notSentBecause, shown });
  latest.current = { ready, sendNow, askAgain, notSentBecause, shown };
  /** Sends now, or as soon as the draft knows all it needs. */
  const onSend = async (
    input: TaskInputPart[],
    goal: { budget: number } | null,
    sent: SentDraft,
  ): Promise<boolean> => {
    if (hasGoneOn.current) return false;
    const { sending } = written.current;
    if (!(isUnderWay(sending) && isRewritten(sending)) && (await arrived())) return false;
    // Kept at once, so the words are safe however long this takes. Sent, a composed prompt is the
    // person's own.
    written.current.aiPrefill = false;
    written.current.sending = sendingMark(sent);
    kept.save();
    closeNotice();
    const shownThen = latest.current.shown;
    if (!latest.current.ready) {
      latest.current.askAgain();
      const end = await wait();
      if (end === "left") {
        const where = userId ? whereUnsent(userId, projectId, draftId, sent) : null;
        if (where === "new-chat") toast.error(S.chat.notSentInNewChat);
        if (where === "drafts") toast.error(S.chat.notSentInDrafts);
      } else if (end !== "ready" && end !== "taken-back")
        said.current = toast.error(latest.current.notSentBecause());
      if (end !== "ready") {
        draftAgain();
        return false;
      }
    }
    return latest.current.sendNow(input, goal, sent, shownThen ?? latest.current.shown);
  };
  return {
    onSend,
    /** Send says that a message is on its way, or that this is being found out. */
    sendWaiting: waiting || (following && !isAnother) || checking,
    sendChecking: checking,
    /** The permission can't be changed any more. */
    permissionHeld: creating || following,
    closeNotice,
    /** The text was edited: a message that waits is taken back. */
    noteText,
    /** So it is by another pick of where it goes. */
    takeBack,
  };
}
