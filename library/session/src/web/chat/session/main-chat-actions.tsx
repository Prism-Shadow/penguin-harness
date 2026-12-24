import { useCallback, useMemo, useRef, useState } from "react";
import type { ModelRefDto, TracePosition } from "@prismshadow/penguin-server/api";
import {
  ApiError,
  S,
  AttachmentTray,
  adoptDraftUploads,
  api,
  bucketCostUsd,
  draftUploadsWait,
  filesApi,
  machineForSession,
  requestModelSettings,
  requestSettings,
  toastApiError,
  toastFailure,
  toldFailure,
} from "@prismshadow/penguin-web/internal";
import { sameModelRef, turnPricing } from "@prismshadow/penguin-web/internal-hub";

import type { StreamRenderContext } from "../message-stream";
import type { ForkTarget } from "../task-stats-line";
import type { FailurePress, RequestFailure } from "../request-failure-report";
import { chatDrafts } from "../chat-drafts";
import { draftKey, loadDraft, saveDraft } from "../draft-cache";
import { findForkPosition } from "../fork-position";
import { prepareNewChatDraft, prepareNewChatWithText } from "../new-chat";
import type { StoppedMessage } from "../stopped-turn";
import { readStoppedMessage } from "../stopped-turn-content";
import {
  waitingCalls,
  waitingSubagents,
  type SubagentQuestions,
} from "../../lib/waiting-subagents";
import { useLastingSubagents } from "../use-lasting-subagents";
import { DRAFT_SESSION_ID } from "../draft-sessions";
import { useListedSubagents } from "../use-listed-subagents";

import { openPanel } from "../../dock";
import type { useMainChatControls } from "./main-chat-controls";

const EMPTY_ORIGIN: string[] = [];

/** Exact consecutive main ChatPage statements 159..164; called once, in original order. */
export function useMainChatActions(scope: ReturnType<typeof useMainChatControls>) {
  // The request-failure dialog's subject: set by the stream's ctx.onShowFailure (message-item
  // renders the entry point), cleared on close. Lives here with the other turn controls.
  const [failureShown, setFailureShown] = useState<{
    failure: RequestFailure;
    press: FailurePress | null;
  } | null>(null);
  const onShowFailure = useCallback(
    (failure: RequestFailure, press: FailurePress | null) => setFailureShown({ failure, press }),
    [],
  );
  // The model picker a failed request's "Choose another model" opens (main-chat-body.tsx).
  const [modelAsked, setModelAsked] = useState(false);
  const {
    navigate,
    user,
    currentProject,
    projectId,
    addSession,
    models,
    openWorkspaceFile,
    setMemoryRequest,
    setSubagentFocus,
    setSubagentTaskScope,
    selected,
    activeModelRef,
    stream,
    deletedMemoryKeys,
    files,
    onStop,
    onRetry,
    composerRef,
    goneSessionId,
    keepTyped,
    leftFiles,
    a2uiActions,
    onApprove,
    onSendToBackground,
  } = scope;

  // "New Chat" = enter draft state: no Session is created until the first message is sent.
  // Typed-but-unsent text in the ACTIVE new-chat draft first becomes a parked draft
  // conversation (a sidebar row, sendable anytime) instead of lingering invisibly in the
  // cache, and the draft starts on the Project's new-chat defaults — the sidebar's own
  // new-chat entries do the same (new-chat.ts).
  const newChat = useCallback(() => {
    if (user && projectId) prepareNewChatDraft(user.userId, projectId);
    navigate(`/chat/${DRAFT_SESSION_ID}`);
  }, [user, projectId, navigate]);

  // The way on from a conversation whose folder is gone (body/folder-gone-line.tsx): a new one of
  // the same Agent in the folder chosen, with what was typed and attached here in its box.
  const onMoveFolder = useCallback(
    async (workspace: string, machineId: string | null) => {
      const composer = composerRef.current;
      if (!user || !projectId || !selected || composer === null) return;
      const files = await draftUploadsWait(user.userId, projectId);
      // Somebody who has gone on to another conversation meanwhile stays there.
      if (composerRef.current !== composer) return;
      prepareNewChatDraft(user.userId, projectId, undefined, { files });
      const { text, references, skills, tray } = composer.handOver();
      const key = draftKey(user.userId, projectId);
      saveDraft(key, {
        ...loadDraft(key),
        ...(text !== "" ? { text } : {}),
        ...(skills.length > 0 ? { skills } : {}),
      });
      adoptDraftUploads(user.userId, projectId, { tray: tray ?? new AttachmentTray(), references });
      navigate(`/chat/${DRAFT_SESSION_ID}`, {
        state: {
          projectId,
          agentId: selected.agentId,
          workspace,
          ...(machineId !== null ? { machineId } : {}),
        },
      });
    },
    [composerRef, user, projectId, selected, navigate],
  );

  // The same from a conversation that has gone: what was typed and attached in it, if anything,
  // waits unsent in the new chat's box, and the draft of the conversation that has gone goes.
  const newChatWithTyped = useCallback(
    (text: string) => {
      if (user && projectId) {
        if (text.trim()) prepareNewChatWithText(user.userId, projectId, text);
        else prepareNewChatDraft(user.userId, projectId);
        leftFiles.passOn(projectId);
      }
      // First what waits to be written of it, then all that is stored.
      keepTyped("");
      if (user && goneSessionId) chatDrafts.forgetSession(user.userId, goneSessionId);
      navigate(`/chat/${DRAFT_SESSION_ID}`);
    },
    [user, projectId, navigate, goneSessionId, keepTyped, leftFiles],
  );

  // "Edit" on a stopped run's marker: the message that opened the run goes back to the
  // composer, its images and files read back first. The stopped turn stays as it is — still
  // held, like Retry's — and the edited message goes out as a new one when the user sends it.
  const audioInput = models?.models.find((m) => sameModelRef(m, activeModelRef))?.audio === true;
  const onEditStopped = useCallback(
    async (message: StoppedMessage): Promise<boolean> => {
      const restored = await readStoppedMessage(message, audioInput);
      return composerRef.current?.restoreMessage(restored) ?? false;
    },
    [composerRef, audioInput],
  );

  // Auth-dead notice primary CTA: the Models page is where the credential is actually fixed.

  const onFork = useCallback(
    async (target: ForkTarget): Promise<void> => {
      if (!selected) return;
      const { sessionId } = selected;
      const { assistantText, atMs } = target;
      // One history read finds where the reply is in the Trace.
      const locate = () =>
        findForkPosition(
          sessionId,
          (item) => item.assistantText === assistantText && item.atMs === atMs,
        );
      const fork = (position: TracePosition) =>
        api.forkSession(sessionId, { position, ...(atMs !== undefined ? { atMs } : {}) });
      try {
        // Live SSE messages do not carry disk coordinates, so a just-finished footer is looked
        // up once the Task is idle.
        const position = target.position ?? (await locate());
        if (position === undefined) {
          // No fork position for the reply: the record the fork is cut at was not found.
          toastFailure(
            toldFailure(S.chat.forkSessionFailed, {
              what: "a conversation could not be forked: its fork position was not found",
              detail: null,
            }),
          );
          return;
        }
        const created = await fork(position).catch(async (e: unknown) => {
          // A record saved late can have moved the reply since this page read it.
          const moved =
            e instanceof ApiError && e.code === "invalid_fork_position"
              ? await locate()
              : undefined;
          if (moved === undefined) throw e;
          return fork(moved);
        });
        addSession(created.session);
        navigate(`/chat/${created.session.sessionId}`);
      } catch (e) {
        toastApiError(e, { provider: selected.provider, modelId: selected.modelId });
      }
    },
    [selected, addSession, navigate],
  );

  // Real-time cost for a turn: converts the Task's bucketed usage using a Model's (paired
  // reference) current pricing; null if no pricing is configured. That pricing is the list
  // price, so a promotion the models response reports for the Model comes off it here, as it
  // does on the recorded cost. A Task is priced on the model it ran on when its row names one
  // (a Session can switch models between Tasks), else on the Session's own.
  const pricingOf = useCallback(
    (ref: ModelRefDto | null) => turnPricing(models?.models, ref),
    [models?.models],
  );
  const modelPricing = useMemo(() => pricingOf(activeModelRef), [pricingOf, activeModelRef]);
  // A chip whose child's records this page does not hold reads the server's listing instead.
  const listedSubagents = useListedSubagents(
    selected?.sessionId ?? null,
    selected ? machineForSession(selected.sessionId) : null,
    stream.model,
    stream.version,
    JSON.stringify([stream.taskState, stream.subagents.map((s) => [s.sessionId, s.running])]),
  );

  // Ref-backed stable callbacks keep StreamRenderContext identity stable across unrelated
  // ChatPage re-renders (dock opens, toolbar stats, usage fetches) so memoized transcript
  // items and MessageStream do not re-render unnecessarily.
  const actionRefs = useRef({
    selected,
    activeModelRef,
    onStop,
    pricingOf,
    modelPricing,
    setMemoryRequest,
    setSubagentFocus,
    setSubagentTaskScope,
    onApprove,
    onSendToBackground,
    onRetry,
    onFork,
  });
  actionRefs.current = {
    selected,
    activeModelRef,
    onStop,
    pricingOf,
    modelPricing,
    setMemoryRequest,
    setSubagentFocus,
    setSubagentTaskScope,
    onApprove,
    onSendToBackground,
    onRetry,
    onFork,
  };
  // The conversation's own row is read again at the start and the end of every run, and these four
  // are new with it: the messages get them by way of the ref, and stay as they are.
  const [presses] = useState(() => ({
    onApprove: ((...given) =>
      actionRefs.current.onApprove(...given)) as StreamRenderContext["onApprove"],
    onSendToBackground: (toolCallId: string) => actionRefs.current.onSendToBackground(toolCallId),
    onRetry: () => actionRefs.current.onRetry(),
    onFork: (target: ForkTarget) => actionRefs.current.onFork(target),
  }));
  const taskCost = useCallback<NonNullable<StreamRenderContext["taskCost"]>>((stats, model) => {
    const { pricingOf: price, modelPricing: fallback } = actionRefs.current;
    return bucketCostUsd(stats.tokensByBucket, model ? price(model) : fallback);
  }, []);
  const onRetryNow = useCallback(() => {
    const sel = actionRefs.current.selected;
    if (sel) void api.postRetryNow(sel.sessionId).catch(() => undefined);
  }, []);
  const onFixRequest = useCallback<NonNullable<StreamRenderContext["onFixRequest"]>>(
    (fix, model) => {
      const ref = model ?? actionRefs.current.activeModelRef;
      if (fix === "model") setModelAsked(true);
      else if (fix === "network") requestSettings({ section: "network" });
      else if (ref !== null)
        requestModelSettings({
          provider: ref.provider,
          modelId: ref.modelId,
          what: fix === "key" ? "key" : "model",
        });
    },
    [],
  );
  const modelsLocked = currentProject?.role === "member";
  const networkLocked = user?.isAdmin === false;
  const lockedSettings = useMemo<StreamRenderContext["lockedSettings"]>(
    () => ({ models: modelsLocked, network: networkLocked }),
    [modelsLocked, networkLocked],
  );
  const onGiveUp = useCallback(() => {
    void actionRefs.current.onStop();
  }, []);
  const onOpenSubagent = useCallback((sessionId: string, origin: string[]) => {
    openPanel("agents");
    actionRefs.current.setSubagentTaskScope({ anchorSessionId: origin[0] ?? sessionId });
    actionRefs.current.setSubagentFocus({ sessionId, origin: [...origin, sessionId] });
  }, []);
  const onOpenMemory = useCallback(() => {
    openPanel("memory");
    actionRefs.current.setMemoryRequest({ target: null });
  }, []);
  const onLocateMemoryChange = useCallback<
    NonNullable<StreamRenderContext["onLocateMemoryChange"]>
  >((row) => {
    openPanel("memory");
    actionRefs.current.setMemoryRequest({
      target: {
        scope: row.scope,
        ...(row.scopeKey !== undefined ? { scopeKey: row.scopeKey } : {}),
        file: row.file,
      },
    });
  }, []);

  const sessionId = selected?.sessionId ?? null;
  const fileActs = useMemo<StreamRenderContext["fileActs"]>(() => {
    if (sessionId === null) return undefined;
    const session = filesApi({ kind: "session", sessionId });
    return {
      url: (path) => session.fileUrl(path, true),
      reveal: (path) => void session.reveal(path).catch(toastApiError),
    };
  }, [sessionId]);

  const taskRunning = stream.taskState !== "idle";
  // Held while a run goes on by whoever draws them (retryOffer, failureActions in message-item.tsx).
  const canRetry = Boolean(selected);
  const workspace = selected?.workspace ?? null;
  const ctx = useMemo<StreamRenderContext>(
    () => ({
      pendingApprovals: stream.pendingApprovals,
      bodies: stream.bodies,
      onApprove: presses.onApprove,
      onSendToBackground: presses.onSendToBackground,
      origin: EMPTY_ORIGIN,
      taskRunning,
      taskCost,
      onRetryNow,
      onGiveUp,
      ...(canRetry ? { onRetry: presses.onRetry, onEditStopped } : {}),
      onShowFailure,
      onFixRequest,
      lockedSettings,
      onOpenFile: openWorkspaceFile,
      ...(listedSubagents ? { listedSubagents } : {}),
      onOpenSubagent,
      onOpenMemory,
      onLocateMemoryChange,
      ...(deletedMemoryKeys !== undefined ? { deletedMemoryKeys } : {}),
      workspace,
      files,
      ...(fileActs ? { fileActs } : {}),
      onFork: presses.onFork,
      a2uiActions,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      stream.pendingApprovals,
      // The table is changed in place. A stopped run ends its step first and closes the request
      // after it: nothing else would take the request off a step that says no more.
      stream.approvalsVersion,
      stream.bodies,
      presses,
      taskRunning,
      taskCost,
      onRetryNow,
      onGiveUp,
      onShowFailure,
      onFixRequest,
      lockedSettings,
      canRetry,
      onEditStopped,
      openWorkspaceFile,
      listedSubagents,
      onOpenSubagent,
      onOpenMemory,
      onLocateMemoryChange,
      deletedMemoryKeys,
      workspace,
      files,
      fileActs,
      a2uiActions,
      pricingOf,
      modelPricing,
    ],
  );

  // Calls of subagents that wait for an answer: what the toolbar, the panel's tab and the launcher
  // say, and the way to the first of them. Null while none waits. The table of approvals is changed
  // in place, so it is read anew on every render.
  const waiting = useLastingSubagents(waitingSubagents(stream.pendingApprovals.keys()), (id) =>
    stream.subagents.some((subagent) => subagent.sessionId === id && subagent.running),
  );
  const calls = waitingCalls(waiting);
  const first = waiting[0]?.origin.join("/") ?? "";
  const subagentQuestions = useMemo<SubagentQuestions | null>(() => {
    if (first === "") return null;
    const origin = first.split("/");
    return {
      count: calls,
      onShow: () => onOpenSubagent(origin[origin.length - 1]!, origin.slice(0, -1)),
    };
  }, [calls, first, onOpenSubagent]);
  return {
    ...scope,
    newChat,
    onMoveFolder,
    newChatWithTyped,
    onFork,
    pricingOf,
    modelPricing,
    ctx,
    subagentQuestions,
    failureShown,
    setFailureShown,
    modelAsked,
    setModelAsked,
  };
}
