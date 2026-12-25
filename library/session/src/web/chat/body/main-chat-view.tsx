import {
  agentDisplayName,
  bucketCostUsd,
  machineForSession,
  refusalHandoff,
  sessionActivity,
  sessionBackgroundTasks,
} from "@prismshadow/penguin-web/internal";
import { sameModelRef, sessionThinkingLevel } from "@prismshadow/penguin-web/internal-hub";

import { modelTaskStartCount } from "../agent-topology";
import { ChatInput } from "../chat-input";
import { approvalModeChoices } from "../approval-mode";

import { advanceCostStat } from "../header-stats";

import { lastUsage } from "../session/last-read";
import { headerStats } from "../session/main-chat-helpers";
import type { useChatController } from "../session/use-chat-controller";
import { agentPagePath } from "../session/main-chat-dock";

import { handoffFailure } from "../request-notice";
import { MachineCover } from "../machine-cover";
import { offlineCover } from "../offline-session-history";
import { ownSend } from "../own-send";
import { FolderGoneLine } from "./folder-gone-line";
import { SessionDetails } from "./session-details";

export function createMainChatView(
  scope: ReturnType<typeof useChatController> & {
    projectId: string;
    pageAgentId: string | null;
  },
) {
  const {
    navigate,
    currency,
    agents,
    projectId,
    costHoldRef,
    historyReadRef,
    user,
    modeSaving,
    models,
    modelsRead,
    agentsRead,
    usageBuckets,
    selected,
    pageAgentId,
    activeModelRef,
    stream,
    sessionDraft,
    folder,
    onMoveFolder,
    onDraftTextChange,
    outsideWords,
    takeOver,
    boxText,
    alreadySent,
    sendWaiting,
    sendChecking,
    discardSessionDraft,
    onDraftHandoffChange,
    onDraftPendingModelChange,
    onDraftSkillsChange,
    inputHistory,
    turnThinkingLevel,
    goalPlugin,
    switches,
    agentSkills,
    agentSkillsAnswer,
    agentThinkingLevel,
    agentSettingsRead,
    compactionLimit,
    onChangeCompactionLimit,
    onSend,
    onSwitchModel,
    onHandoff,
    onStop,
    onQueueFollowUp,
    onSteer,
    onInterruptSend,
    onInterruptFollowUp,
    onInterruptSteering,
    composerRef,
    onRecallSteering,
    returned,
    onRecallFollowUp,
    onChangePermission,
    onCompact,
    onPickTurnThinkingLevel,
    onPickSessionModel,
    modelPricing,
    setFailureShown,
    offlineHistory,
    repliesReady,
    streamScrollRef,
  } = scope;

  // Header statistics (chip row + info dropdown), live while a Task runs; recomputed every
  // stream version bump, so the in-place-mutated model stats always read fresh. The cost chip
  // advances its per-session hold with this render's observation (idempotent per observation,
  // so a replayed render converges — see header-stats.ts).
  const liveTaskUsd = stream.model.taskOpen
    ? bucketCostUsd(
        {
          cacheRead: stream.model.stats.taskCacheRead,
          cacheWrite: stream.model.stats.taskCacheWrite,
          output: stream.model.stats.taskOutput,
          ...(stream.model.stats.taskModalities !== undefined
            ? { modalities: stream.model.stats.taskModalities }
            : {}),
        },
        modelPricing,
      )
    : null;
  const hs = headerStats(
    stream.model,
    advanceCostStat(costHoldRef.current, {
      sessionId: selected?.sessionId ?? null,
      // The cost tracker's Task boundary is the MODEL's, not the panel's: a completion notice
      // opens a new Task (zeroing the per-Task usage buckets) even though the panel keeps it
      // inside the launching Task's scope, so it must be counted here or the finished half's
      // live cost is dropped instead of folded.
      taskCount: modelTaskStartCount(stream.model.items),
      taskOpen: stream.model.taskOpen,
      loading: stream.loading,
      liveUsd: liveTaskUsd,
      known: lastUsage.get(user?.userId, selected?.sessionId ?? null),
      currency,
    }),
    { counting: !stream.loading, scope: selected?.sessionId ?? null },
  );
  // Read once it stays read: history read again mid-run keeps the header's figures on screen.
  // With the messages, not before them: beside the figures stands the outline's button, and whether
  // it is needed is measured on the messages.
  if (selected && ((!stream.loading && repliesReady) || stream.error || offlineHistory)) {
    historyReadRef.current = selected.sessionId;
  }
  const historyRead = historyReadRef.current === (selected?.sessionId ?? null);
  // Cache hit rate over the recorded input buckets (cacheRead = hits, cacheWrite =
  // uncached input) — the details card's tokens-line parenthetical. Null until a usage
  // row with any input has applied, so a fresh session shows no "0%" out of thin air.
  const recordedInput = usageBuckets ? usageBuckets.cacheRead + usageBuckets.cacheWrite : 0;
  const cacheHitRate =
    usageBuckets && recordedInput > 0
      ? `${Math.round((100 * usageBuckets.cacheRead) / recordedInput)}%`
      : null;
  // Display name of the Session's own Agent for the details card — null when the Agent has
  // no name of its own (agentDisplayName then returns the id, which the row already shows)
  // or when the Agent list hasn't arrived yet.
  const sessionAgent = agents.find((a) => a.agentId === selected?.agentId);
  const sessionAgentName =
    sessionAgent && sessionAgent.name !== undefined ? agentDisplayName(sessionAgent) : null;
  const modelInfo = models?.models.find((m) => sameModelRef(m, activeModelRef));
  const contextWindow = modelInfo?.contextWindow;
  // Assumed supported by default: only models explicitly marked vision=false show a blocking hint when adding images.
  const vision = modelInfo?.vision !== false;
  const audio = modelInfo?.audio === true;
  const emptyChat =
    selected !== null && !stream.loading && !stream.error && stream.model.items.length === 0;
  // A refusal hand-off raises the composer's notice; its 「[详情]」 opens the refused request's
  // details in this page's failure dialog.
  const handoff = refusalHandoff(stream.model.items);

  // Input area in session state: Agent and Workspace are fixed by the Session. The toolbar's
  // model picker switches this conversation's model in place (confirmed, compacting first);
  // approval mode and the thinking level stay editable; /model opens a NEW conversation on
  // another model and leaves this one as it is.
  const input = selected && (
    <ChatInput
      controlRef={composerRef}
      status={stream.taskState}
      // Each send takes a reader who scrolled up to their message (own-send.ts).
      onSend={ownSend(streamScrollRef, onSend)}
      onSteer={ownSend(streamScrollRef, onSteer)}
      // Steering not delivered yet: the queued tray above the input, fed by the stream
      // controller so a row leaves in the same update that adds its delivered bubble.
      pendingSteering={stream.pendingSteering}
      onInterruptSteering={onInterruptSteering}
      returnedSteering={stream.returnedSteering}
      returned={returned}
      onRecallSteering={onRecallSteering}
      onQueueFollowUp={ownSend(streamScrollRef, onQueueFollowUp)}
      onInterruptSend={ownSend(streamScrollRef, onInterruptSend)}
      onInterruptFollowUp={onInterruptFollowUp}
      queuedFollowUps={stream.queuedFollowUps}
      pendingFollowUps={stream.pendingFollowUps}
      onRecallFollowUp={onRecallFollowUp}
      onStop={onStop}
      onCompact={onCompact}
      modelRef={activeModelRef}
      {...(models !== null ? { models: models.models } : {})}
      modelsRead={modelsRead}
      {...(models?.defaultModel !== undefined ? { defaultModel: models.defaultModel } : {})}
      onSwitchModel={onSwitchModel}
      onPickSessionModel={onPickSessionModel}
      // Display value: the level pinned on this Session, else the Agent config's level
      // (auto-follow while unpinned; the send path uses the raw pin — see onSend).
      turnThinkingLevel={sessionThinkingLevel(turnThinkingLevel, agentThinkingLevel)}
      // Guarded: a mid-chat change stages behind the prefix-cache confirm dialog (issue #310).
      onChangeTurnThinkingLevel={onPickTurnThinkingLevel}
      {...(contextWindow !== undefined ? { contextWindow } : {})}
      {...(compactionLimit !== undefined ? { compactionLimit } : {})}
      onChangeCompactionLimit={onChangeCompactionLimit}
      onOpenAgentSettings={() =>
        navigate(agentPagePath(selected.agentId, machineForSession(selected.sessionId), "runtime"))
      }
      refusalHandoff={
        handoff && { occurrence: handoff.occurrence, message: handoff.item.errorMessage }
      }
      {...(handoff !== null
        ? {
            onShowRefusal: () =>
              setFailureShown({ failure: handoffFailure(handoff.item), press: null }),
          }
        : {})}
      contextNow={stream.model.stats.contextNow}
      contextStale={stream.model.stats.contextStale}
      sessionId={selected.sessionId}
      onLeaveTray={(tray) => scope.leftFiles.take(selected.sessionId, tray)}
      vision={vision}
      audio={audio}
      approvalMode={selected.approvalMode}
      // An organization's Session is not offered always-ask: nobody is there to be asked.
      approvalModes={approvalModeChoices(selected.client, selected.approvalMode)}
      sandbox={selected.sandbox}
      onChangePermission={onChangePermission}
      modeSaving={modeSaving}
      autoFocus={!scope.sentHere}
      agents={agents}
      agentsRead={agentsRead}
      machineId={machineForSession(selected.sessionId)}
      currentAgentId={selected.agentId}
      skills={agentSkills}
      skillsAnswer={agentSkillsAnswer}
      {...(sessionDraft.skills && sessionDraft.skills.length > 0
        ? { initialSkills: sessionDraft.skills }
        : {})}
      goalPlugin={goalPlugin}
      switches={switches}
      initialSteeringSkills={sessionDraft.steeringSkills}
      onSkillsChange={onDraftSkillsChange}
      onHandoff={onHandoff}
      initialText={boxText()}
      onTextChange={onDraftTextChange}
      outsideWords={outsideWords}
      onTakeOver={takeOver}
      alreadySent={alreadySent}
      sendWaiting={sendWaiting}
      sendChecking={sendChecking}
      onAlreadySent={discardSessionDraft}
      history={inputHistory}
      {...(sessionDraft.handoffAgentId
        ? { initialHandoffTargetId: sessionDraft.handoffAgentId }
        : {})}
      onHandoffTargetChange={onDraftHandoffChange}
      {...(sessionDraft.switchModelRef
        ? { initialPendingModelRef: sessionDraft.switchModelRef }
        : {})}
      onPendingModelChange={onDraftPendingModelChange}
      detailsRead={
        agentsRead?.state !== "loading" && modelsRead?.state !== "loading" && agentSettingsRead
      }
      // The home's pickers, settled: where this conversation runs (session-details.tsx).
      details={
        <SessionDetails
          session={selected}
          agent={sessionAgent}
          agentsComing={agentsRead?.state === "loading"}
          onOpenAgent={() =>
            navigate(agentPagePath(selected.agentId, machineForSession(selected.sessionId)))
          }
        />
      }
      // The conversation's machine out of reach: the box says where it stands, over what is
      // typed in it, which stays as it was until the machine is back.
      cover={
        offlineHistory
          ? (drafted) => (
              <MachineCover
                projectId={projectId}
                reading={offlineCover(offlineHistory, !stream.loading && !stream.error)}
                drafted={drafted}
              />
            )
          : null
      }
    />
  );

  /** Over the message box while the conversation's folder can't be used. */
  const folderNotice = selected !== null && folder.trouble !== null && (
    <FolderGoneLine
      projectId={projectId}
      session={selected}
      trouble={folder.trouble}
      machineId={machineForSession(selected.sessionId)}
      refusals={folder.refusals}
      onMove={onMoveFolder}
    />
  );

  /**
   * Header glyph state. Never unread: this is the Session on screen, so its last reply is being
   * read right now — the read/unread split is a sidebar affordance, and passing the live marker
   * here would only flash the unread tone for the frame before the effect above stamps it.
   */
  const headerActivity =
    selected === null ? null : sessionActivity(stream.taskState, selected.hasTrace, false);
  /** Background tasks the conversation still owns — the same live count the sidebar row's mark carries. */
  const backgroundCount = selected === null ? 0 : sessionBackgroundTasks(selected);
  return {
    ...scope,
    liveTaskUsd,
    hs,
    historyRead,
    recordedInput,
    cacheHitRate,
    sessionAgent,
    sessionAgentName,
    modelInfo,
    contextWindow,
    vision,
    audio,
    emptyChat,
    input,
    folderNotice,
    headerActivity,
    backgroundCount,
  };
}
export type MainChatView = ReturnType<typeof createMainChatView>;
