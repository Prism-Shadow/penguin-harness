import { useCallback, useState } from "react";
import type { ModelRefDto, TracePosition } from "@prismshadow/penguin-server/api";
import {
  ApiError,
  S,
  AttachmentTray,
  adoptDraftUploads,
  api,
  bucketCostUsd,
  createStreamModel,
  draftUploadsWait,
  finalizeHistory,
  machineForSession,
  pushMessage,
  requestModelSettings,
  requestSettings,
  toastApiError,
  toastFailure,
  toldFailure,
  useProject,
} from "@prismshadow/penguin-web/internal";
import { sameModelRef, turnPricing } from "@prismshadow/penguin-web/internal-hub";

import type { StreamRenderContext } from "../message-stream";
import type { ForkTarget } from "../task-stats-line";
import type { FailurePress, RequestFailure } from "../request-failure-report";
import { draftKey, loadDraft, saveDraft } from "../draft-cache";
import { prepareNewChatDraft, prepareNewChatWithText } from "../new-chat";
import type { StoppedMessage } from "../stopped-turn";
import { readStoppedMessage } from "../stopped-turn-content";
import { DRAFT_SESSION_ID } from "../draft-sessions";
import { useListedSubagents } from "../use-listed-subagents";

import { openPanel } from "../../dock";
import type { useMainChatControls } from "./main-chat-controls";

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
  const { currentProject } = useProject();
  // The model picker a failed request's "Choose another model" opens (main-chat-body.tsx).
  const [modelAsked, setModelAsked] = useState(false);
  const {
    navigate,
    user,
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
    statFiles,
    onStop,
    onRetry,
    composerRef,
    keepTyped,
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

  // The same from a conversation that has gone: what was typed in it, if anything, waits unsent in
  // the new chat's box, and the draft of the conversation that has gone goes with it.
  const newChatWithTyped = useCallback(
    (text: string) => {
      if (!text) return newChat();
      if (user && projectId) prepareNewChatWithText(user.userId, projectId, text);
      keepTyped("");
      navigate(`/chat/${DRAFT_SESSION_ID}`);
    },
    [user, projectId, navigate, newChat, keepTyped],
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
      const locate = async () => {
        const history = await api.getMessages(sessionId);
        const model = createStreamModel();
        for (const message of history.messages) pushMessage(model, message);
        finalizeHistory(model);
        const match = [...model.items]
          .reverse()
          .find(
            (item) =>
              item.kind === "task_stats" &&
              item.assistantText === assistantText &&
              item.atMs === atMs &&
              item.forkPosition !== undefined,
          );
        return match?.kind === "task_stats" ? match.forkPosition : undefined;
      };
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
  // A chip whose child's records this page does not hold reads the server's listing instead.
  const listedSubagents = useListedSubagents(
    selected?.sessionId ?? null,
    selected ? machineForSession(selected.sessionId) : null,
    stream.model,
    stream.version,
    JSON.stringify([stream.taskState, stream.subagents.map((s) => [s.sessionId, s.running])]),
  );
  const pricingOf = (ref: ModelRefDto | null) => turnPricing(models?.models, ref);
  const modelPricing = pricingOf(activeModelRef);
  const ctx: StreamRenderContext = {
    pendingApprovals: stream.pendingApprovals,
    bodies: stream.bodies,
    onApprove,
    onSendToBackground,
    origin: [],
    // Any non-idle state (running / compacting) counts as "not yet stopped": compaction can
    // happen mid-turn, and if only running were checked, the trailing group would flash
    // "finished running" during compaction before flipping back to "running".
    taskRunning: stream.taskState !== "idle",
    taskCost: (stats, model) =>
      bucketCostUsd(stats.tokensByBucket, model ? pricingOf(model) : modelPricing),
    // Reconnect countdown controls (live waiting state only): retry-now skips the
    // remaining backoff server-side (benign no-op on timing races), give-up is the
    // ordinary session abort — the engine's abort-during-backoff path ends the turn.
    onRetryNow: () => {
      if (selected) void api.postRetryNow(selected.sessionId).catch(() => undefined);
    },
    onGiveUp: () => {
      void onStop();
    },
    // Retry after a failed run, and Edit beside it after a stopped one, with a Session on screen.
    // Whoever draws them holds them while a run goes on (retryOffer, failureActions).
    ...(selected ? { onRetry, onEditStopped } : {}),
    onShowFailure,
    // What helps with a failed request (failure-help.ts): the model picker, the key's page, or
    // the model's own settings.
    onFixRequest: (fix, model) => {
      const ref = model ?? activeModelRef;
      if (fix === "model") setModelAsked(true);
      else if (fix === "network") requestSettings({ section: "proxy" });
      else if (ref !== null)
        requestModelSettings({
          provider: ref.provider,
          modelId: ref.modelId,
          what: fix === "key" ? "key" : "model",
        });
    },
    lockedSettings: {
      models: currentProject?.role === "member",
      network: user?.isAdmin === false,
    },
    onOpenFile: openWorkspaceFile,
    ...(listedSubagents ? { listedSubagents } : {}),
    onOpenSubagent: (sessionId, origin) => {
      // Chip click: the agents tab focused on that child (the focus chain ends with the
      // child's own id), with the graph pinned to this chip's Task.
      openPanel("agents");
      setSubagentTaskScope({ anchorSessionId: origin[0] ?? sessionId });
      setSubagentFocus({ sessionId, origin: [...origin, sessionId] });
    },
    onOpenMemory: () => {
      // The Memory tab on its list.
      openPanel("memory");
      setMemoryRequest({ target: null });
    },
    onLocateMemoryChange: (row) => {
      openPanel("memory");
      setMemoryRequest({
        target: {
          scope: row.scope,
          ...(row.scopeKey !== undefined ? { scopeKey: row.scopeKey } : {}),
          file: row.file,
        },
      });
    },
    ...(deletedMemoryKeys !== undefined ? { deletedMemoryKeys } : {}),
    workspace: selected?.workspace ?? null,
    statFiles,
    onFork,
    a2uiActions,
  };

  // Any pending approval sitting inside a subagent (approvalKey = "originChain toolCallId";
  // main-session keys start with a space): surfaces an amber dot on the toolbar button so a
  // nested approval stays discoverable while the panel is closed.
  const anySubagentPending = [...stream.pendingApprovals.keys()].some((k) => !k.startsWith(" "));
  return {
    ...scope,
    newChat,
    onMoveFolder,
    newChatWithTyped,
    onFork,
    pricingOf,
    modelPricing,
    ctx,
    anySubagentPending,
    failureShown,
    setFailureShown,
    modelAsked,
    setModelAsked,
  };
}
