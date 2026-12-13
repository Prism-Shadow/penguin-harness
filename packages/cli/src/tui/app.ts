/**
 * Main-screen TUI frontend for PenguinHarness (`runTui`): wires `bootstrapInteractiveSession`,
 * `InteractiveSession`, structured `Transcript` projection, and `createTuiScreen` over the
 * existing server API without introducing a parallel runtime or wire protocol.
 */
import {
  buildInfo,
  type AmspRecord,
  type ApprovalDecision,
  type ToolCallPayload,
} from "@prismshadow/penguin-core";
import type { TaskCreateResponse } from "@prismshadow/penguin-server/api";
import {
  ApiError,
  listAgents,
  listAgentSessions,
  resolveSessionRef,
  type Messages,
  type ModelsResponse,
  type SessionInfo,
} from "@prismshadow/penguin-server/cli";
import type { Terminal } from "@earendil-works/pi-tui";
import { abortSessionTurn } from "../interactive/approval.js";
import {
  bootstrapInteractiveSession,
  checkModelReadinessNotice,
  type InteractiveBootstrap,
} from "../interactive/bootstrap.js";
import { describeInteractiveError, InteractiveSession } from "../interactive/session.js";
import type { BusySendMode, InteractiveLaunchOptions, TurnOutcome } from "../interactive/types.js";
import { projectModels } from "../server-session.js";
import { formatModelLabel, type ModelTarget } from "../switch-model-command.js";
import { callKey, Transcript } from "../transcript/index.js";
import {
  buildTuiSlashCommands,
  parseTuiSlashCommand,
  type PluginModeDescriptor,
  type TuiSlashCommand,
} from "./commands.js";
import { getTuiCopy } from "./copy.js";
import {
  editDraftInExternalEditor,
  type ExternalEditorOptions,
  type ExternalEditorResult,
} from "./external-editor.js";
import {
  buildAgentPickerOptions,
  buildModelChoices,
  buildResumePickerOptions,
  buildThinkingPickerOptions,
  loadPluginComposerModes,
} from "./pickers.js";
import {
  projectActivity,
  projectApprovalRequest,
  projectQueuedMessages,
  projectTranscriptItems,
  projectUsage,
  type LocalNotice,
} from "./projection.js";
import { mergeRecalledDraft, recallLastQueuedMessage } from "./recall.js";
import { createTuiScreen } from "./screen/index.js";
import type {
  FooterState,
  ModelChoice,
  NoticeTone,
  PenguinTuiScreen,
  ScreenActivity,
  ScreenIntent,
  ScreenLocale,
  SessionBanner,
} from "./screen/types.js";

/** Optional runtime seams (primarily for edge-fake terminal tests without module mocking). */
export interface TuiRuntimeOptions {
  readonly terminal?: Terminal;
  readonly out?: { write(text: string): unknown };
  readonly color?: boolean;
  readonly env?: NodeJS.ProcessEnv;
  readonly spinnerIntervalMs?: number;
  readonly exitConfirmMs?: number;
  readonly processHooks?: boolean;
  readonly externalEditor?: (draft: string) => ExternalEditorResult;
}

interface Deferred<T = void> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

function createDeferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

interface ActiveApprovalState {
  readonly key: string;
  readonly tc: AmspRecord<ToolCallPayload>;
  readonly settleExternal: (decision: ApprovalDecision) => void;
}

/** Runs the interactive full-screen TUI backed by an existing PenguinHarness server session. */
export async function runTui(
  options: InteractiveLaunchOptions,
  t: Messages,
  runtime: TuiRuntimeOptions = {},
): Promise<void> {
  const out = runtime.out ?? process.stdout;
  const boot = await bootstrapInteractiveSession(options, t);
  if (!boot.ok) {
    out.write(`${t.error(t.resumeNoSession())}\n`);
    process.exitCode = 1;
    return;
  }

  const locale: ScreenLocale = t.language === "zh" ? "zh" : "en";
  const copy = getTuiCopy(locale);
  const version = buildInfo().describe;

  let currentBootstrap: InteractiveBootstrap = boot.bootstrap;
  const isRemote = (): boolean => !currentBootstrap.client.conn.loopback;

  let transcript = new Transcript({
    ...(boot.bootstrap.session ? { sessionId: boot.bootstrap.session.sessionId } : {}),
  });
  let localNotices: LocalNotice[] = [];
  let nextNoticeSeq = 1;
  let cachedModels: ModelsResponse | undefined = boot.bootstrap.models;
  let pluginModes: PluginModeDescriptor[] = [];
  let activityOverride: ScreenActivity | null = null;
  let sessionGeneration = 0;
  let ownTurnActive = false;
  let followingExternal = false;
  let abortSentForRun = false;
  let recalling = false;
  let activeApproval: ActiveApprovalState | null = null;
  let leaving = false;
  let launchTail: Promise<void> = Promise.resolve();
  let startSignal: Deferred<void> | null = null;

  const closing = createDeferred<void>();
  let screen!: PenguinTuiScreen;
  let session!: InteractiveSession;
  let unsubscribeTranscript: (() => void) | null = null;
  let unsubscribeIntent: (() => void) | null = null;

  const activeWorkspace = (): string =>
    session.session?.workspace ?? session.pending?.workspace ?? session.banner.workspace;

  const activeModelTarget = (): ModelTarget | undefined => {
    if (session.session !== null) {
      return { provider: session.session.provider, modelId: session.session.modelId };
    }
    if (session.pending?.modelId !== undefined) {
      return { provider: session.pending.provider ?? "", modelId: session.pending.modelId };
    }
    return session.projectDefault ?? undefined;
  };

  const activeApprovalMode = (): string | undefined =>
    session.session?.approvalMode ?? session.pending?.approvalMode;

  const activeThinkingDisplay = (): string | undefined => {
    if (session.session !== null) {
      return session.session.thinkingLevel ?? transcript.session.thinkingLevel;
    }
    return session.pending?.thinkingLevel;
  };

  const modelChoices = (): ModelChoice[] =>
    buildModelChoices(cachedModels, activeModelTarget(), copy);

  const buildBanner = (): SessionBanner => {
    const remote = isRemote();
    const notices: Array<{ readonly text: string; readonly tone?: NoticeTone }> = [];
    const readinessNotice =
      session.session === null
        ? checkModelReadinessNotice(
            cachedModels,
            session.pending?.modelId !== undefined
              ? { provider: session.pending.provider ?? "", modelId: session.pending.modelId }
              : undefined,
            session.projectId,
            session.client,
            t,
          )
        : null;
    if (readinessNotice !== null) {
      notices.push({ text: readinessNotice, tone: "warning" });
    }
    if (session.session === null) {
      notices.push({ text: t.chatNewConversation(), tone: "muted" });
    }
    return {
      version,
      agent: session.session?.agentId ?? session.agentId,
      model: session.modelLabel(),
      workspace: activeWorkspace(),
      remote,
      connection: session.banner.connectionLabel,
      ...(session.session ? { sessionId: session.session.sessionId } : {}),
      ...(notices.length > 0 ? { notices } : {}),
    };
  };

  const buildFooter = (state = transcript.snapshot()): FooterState => {
    const remote = isRemote();
    const usage = projectUsage(state.usage);
    const activeModes = [...session.composerModes].map(
      (name) => pluginModes.find((m) => m.name === name)?.command ?? name,
    );
    const statusText =
      activeModes.length > 0 ? copy.notices.composerModesActive(activeModes) : undefined;
    const thinkingLevel = activeThinkingDisplay();
    const approvalMode = activeApprovalMode();
    return {
      agent: session.session?.agentId ?? session.agentId,
      model: session.modelLabel(),
      ...(thinkingLevel ? { thinkingLevel } : {}),
      workspace: activeWorkspace(),
      remote,
      connection: session.banner.connectionLabel,
      ...(approvalMode ? { approvalMode } : {}),
      ...(usage !== undefined ? { usage } : {}),
      ...(statusText !== undefined ? { statusText } : {}),
    };
  };

  const isBusy = (): boolean =>
    session.busy || ownTurnActive || activityOverride !== null || transcript.status !== "idle";

  const syncScreen = (): void => {
    if (!screen || leaving) return;
    const state = transcript.snapshot();
    const activity = projectActivity(state, copy, activityOverride);
    const busyNow = activity.status !== "idle";
    screen.update({
      banner: buildBanner(),
      items: projectTranscriptItems(state.entries, localNotices, t, copy, transcript.subagents),
      queued: projectQueuedMessages(state),
      activity,
      footer: buildFooter(state),
      models: modelChoices(),
      editorPlaceholder: busyNow ? copy.placeholders.busy : copy.placeholders.idle,
    });
  };

  const refreshCommands = (): void => {
    if (!screen || leaving) return;
    screen.setCommands(
      buildTuiSlashCommands({
        copy,
        getModels: modelChoices,
        pluginModes,
      }),
    );
  };

  const addNotice = (text: string, tone: NoticeTone = "info"): void => {
    localNotices = [
      ...localNotices,
      {
        id: `n-${nextNoticeSeq++}`,
        text,
        tone,
        afterIndex: transcript.entries.length,
      },
    ];
    syncScreen();
  };

  const addErrorNotice = (err: unknown): void => {
    const info = describeInteractiveError(err);
    addNotice(t.error(info.message), "error");
    if (info.serverTooOld) {
      addNotice(t.chatServerTooOld(), "warning");
    }
  };

  const restoreDraftIfEmpty = (text: string): boolean => {
    if (screen.getDraft().trim().length === 0) {
      screen.setDraft(text);
      return true;
    }
    return false;
  };

  const settleActiveApprovalIfResolved = (): void => {
    const current = activeApproval;
    if (current === null) return;
    const entry = transcript.findToolCall(current.tc.payload.tool_call_id, current.tc.origin);
    if (entry?.decision !== undefined) {
      const decision: ApprovalDecision = entry.decision === "allow" ? "allow" : "deny";
      current.settleExternal(decision);
      return;
    }
    if (transcript.status === "idle" && !session.busy) {
      current.settleExternal("deny");
    }
  };

  const unbindTranscript = (): void => {
    unsubscribeTranscript?.();
    unsubscribeTranscript = null;
  };

  const bindTranscript = (next: Transcript): void => {
    unbindTranscript();
    transcript = next;
    unsubscribeTranscript = transcript.subscribe(() => {
      if (transcript.status === "idle") {
        abortSentForRun = false;
      }
      settleActiveApprovalIfResolved();
      syncScreen();
    });
  };

  const clearActiveApproval = (decision: ApprovalDecision = "deny"): void => {
    const current = activeApproval;
    if (current !== null) {
      current.settleExternal(decision);
    } else if (screen?.hasActiveApproval()) {
      screen.clearApproval();
    }
  };

  const handleApprovalPrompt = async (
    tc: AmspRecord<ToolCallPayload>,
  ): Promise<ApprovalDecision> => {
    const gen = sessionGeneration;
    if (leaving) return "deny";

    const key = callKey(tc.payload.tool_call_id, tc.origin);
    const existing = transcript.findToolCall(tc.payload.tool_call_id, tc.origin)?.decision;
    if (existing !== undefined) {
      return existing === "allow" ? "allow" : "deny";
    }

    // Approvals take precedence over non-blocking overlays (Help / Pickers) without touching draft.
    if (screen.hasOverlay()) {
      screen.closeOverlay();
    }

    const req = projectApprovalRequest(tc, transcript.pendingApprovals.get(key));
    const external = createDeferred<ApprovalDecision>();
    let settled = false;
    const settleExternal = (decision: ApprovalDecision): void => {
      if (settled) return;
      settled = true;
      activeApproval = null;
      if (screen.hasActiveApproval()) {
        screen.clearApproval();
      }
      external.resolve(decision);
    };

    activeApproval = { key, tc, settleExternal };
    try {
      const decision = await Promise.race([
        screen.requestApproval(req).then((res) => res.decision),
        external.promise,
      ]);
      if (gen !== sessionGeneration || leaving) return "deny";
      return decision;
    } finally {
      settled = true;
      if (activeApproval?.key === key) {
        activeApproval = null;
      }
    }
  };

  const followExternalRun = (gen: number): void => {
    if (followingExternal || leaving || gen !== sessionGeneration) return;
    if (!session.view || !session.busy) return;
    followingExternal = true;
    abortSentForRun = false;
    void session
      .followCurrentRun(closing.promise)
      .catch((err: unknown) => {
        if (gen !== sessionGeneration || leaving) return;
        session.detach();
        addErrorNotice(err);
      })
      .finally(() => {
        followingExternal = false;
        abortSentForRun = false;
        if (gen === sessionGeneration && !leaving) {
          syncScreen();
        }
      });
  };

  const createSessionController = (nextBootstrap: InteractiveBootstrap): InteractiveSession =>
    new InteractiveSession(nextBootstrap, t, {
      renderer: () => transcript,
      approvalPrompt: handleApprovalPrompt,
      onBusy: () => {
        startSignal?.resolve();
        startSignal = null;
        if (!ownTurnActive) {
          followExternalRun(sessionGeneration);
        }
        syncScreen();
      },
      onCompactEnd: (elapsedMs) => {
        transcript.endCompact(elapsedMs);
      },
      onReset: () => {
        localNotices = [];
        abortSentForRun = false;
        clearActiveApproval("deny");
        bindTranscript(new Transcript());
      },
    });

  const refreshAgentContext = (gen: number, projectId: string, agentId: string): void => {
    void loadPluginComposerModes(currentBootstrap.client, projectId, agentId).then((modes) => {
      if (gen !== sessionGeneration || leaving) return;
      pluginModes = modes;
      refreshCommands();
    });
    if (cachedModels === undefined) {
      void projectModels(currentBootstrap.client, projectId).then((models) => {
        if (gen !== sessionGeneration || leaving || models === undefined) return;
        cachedModels = models;
        refreshCommands();
        syncScreen();
      });
    }
  };

  const ensureModelsLoaded = async (): Promise<ModelsResponse | undefined> => {
    const fresh = await projectModels(session.client, session.projectId);
    if (fresh !== undefined) {
      cachedModels = fresh;
      refreshCommands();
      syncScreen();
    }
    return cachedModels;
  };

  const serializeLaunch = (task: () => Promise<void>): void => {
    const run = async (): Promise<void> => {
      if (leaving) return;
      await task();
    };
    launchTail = launchTail.then(run, run);
  };

  const attachResumedCurrent = async (gen: number): Promise<void> => {
    if (session.session === null) return;
    const joined = await session.attachResumed();
    if (gen !== sessionGeneration || leaving) return;

    transcript.loadHistory(joined.messages, {
      sessionId: session.session.sessionId,
      activeRun: joined.running && joined.legacy,
    });
    addNotice(t.resumedBanner(session.session.sessionId, joined.count), "info");
    if (joined.running) {
      if (joined.legacy) addNotice(t.chatServerTooOld(), "warning");
      addNotice(t.chatFollowingResumed(), "info");
      if (joined.omitted > 0) addNotice(t.chatRunOmitted(joined.omitted), "warning");
    }

    session.startView();
    if (joined.running && session.busy) {
      followExternalRun(gen);
    }
    syncScreen();
  };

  const reportPostResult = (text: string, res: TaskCreateResponse): void => {
    if (res.steered === true && transcript.pendingSteering.length === 0) {
      addNotice(t.steerQueued(text), "muted");
    } else if (res.queued === true && transcript.pendingFollowUps.length === 0) {
      addNotice(t.messageQueued(text), "muted");
    }
  };

  const handleTurnOutcome = (outcome: TurnOutcome, rawText: string): void => {
    if (outcome.status === "completed") return;
    const kept = session.consumeKeptMessage();
    if (outcome.status === "session_create_failed") {
      addNotice(
        t.error(outcome.error instanceof Error ? outcome.error.message : String(outcome.error)),
        "error",
      );
      const restored = restoreDraftIfEmpty(kept ?? rawText);
      addNotice(
        restored ? copy.notices.messageKeptInDraft : copy.notices.messageKeptPreservedDraft,
        "warning",
      );
      return;
    }
    // Stream failures leave the old SessionView dead: detach so the next message re-joins cleanly.
    if (!(outcome.error instanceof ApiError)) {
      session.detach();
    }
    if (outcome.messageKept && session.session === null) {
      transcript.reset();
    }
    addErrorNotice(outcome.error);
    if (outcome.messageKept) {
      const restored = restoreDraftIfEmpty(kept ?? rawText);
      addNotice(
        restored ? copy.notices.messageKeptInDraft : copy.notices.messageKeptPreservedDraft,
        "warning",
      );
    }
  };

  const sendBusyMessage = async (
    text: string,
    busyMode: BusySendMode,
    gen: number,
  ): Promise<void> => {
    try {
      const response = await session.postMessage(text, {
        promptHooks: [...session.composerModes],
        busyMode,
      });
      if (gen !== sessionGeneration || leaving) return;
      reportPostResult(text, response);
      syncScreen();
    } catch (err) {
      if (gen !== sessionGeneration || leaving) return;
      addErrorNotice(err);
      restoreDraftIfEmpty(text);
    }
  };

  const startMessageTurn = async (
    text: string,
    busyMode: BusySendMode,
    gen: number,
  ): Promise<void> => {
    if (gen !== sessionGeneration || leaving) return;
    if (session.session !== null && (session.busy || ownTurnActive)) {
      await sendBusyMessage(text, busyMode, gen);
      return;
    }

    const started = createDeferred<void>();
    startSignal = started;
    ownTurnActive = true;
    abortSentForRun = false;
    activityOverride = {
      status: "connecting",
      label: copy.notices.connectingSession,
      interruptible: false,
    };
    syncScreen();

    const turnPromise = session
      .executeMessageTurn(text, closing.promise, {
        busyMode,
        onPostResult: (res) => {
          activityOverride = null;
          reportPostResult(text, res);
          started.resolve();
          syncScreen();
        },
      })
      .then((outcome) => {
        if (gen !== sessionGeneration || leaving) return;
        handleTurnOutcome(outcome, text);
      })
      .catch((err: unknown) => {
        if (gen !== sessionGeneration || leaving) return;
        session.detach();
        addErrorNotice(err);
      })
      .finally(() => {
        if (gen === sessionGeneration) {
          ownTurnActive = false;
          abortSentForRun = false;
          activityOverride = null;
        }
        if (startSignal === started) startSignal = null;
        started.resolve();
        if (gen === sessionGeneration && !leaving) {
          syncScreen();
          if (session.busy) followExternalRun(gen);
        }
      });

    // Hold the launch lock only until the Session exists and POST /tasks settles (or fails),
    // so mid-run steering, follow-ups, and Esc abort remain immediately responsive.
    await Promise.race([started.promise, turnPromise]);
  };

  const startGoalTurn = async (
    objective: string,
    budget: number,
    rawCommandText: string,
    gen: number,
  ): Promise<void> => {
    if (gen !== sessionGeneration || leaving) return;
    if (isBusy()) {
      addNotice(copy.notices.busyCannotRun("/goal"), "warning");
      restoreDraftIfEmpty(rawCommandText);
      return;
    }

    const started = createDeferred<void>();
    startSignal = started;
    ownTurnActive = true;
    abortSentForRun = false;
    activityOverride = {
      status: "connecting",
      label: copy.notices.connectingSession,
      interruptible: false,
    };
    syncScreen();

    const turnPromise = session
      .executeGoalTurn(objective, budget, rawCommandText, closing.promise)
      .then((outcome) => {
        if (gen !== sessionGeneration || leaving) return;
        handleTurnOutcome(outcome, rawCommandText);
      })
      .catch((err: unknown) => {
        if (gen !== sessionGeneration || leaving) return;
        session.detach();
        addErrorNotice(err);
      })
      .finally(() => {
        if (gen === sessionGeneration) {
          ownTurnActive = false;
          abortSentForRun = false;
          activityOverride = null;
        }
        if (startSignal === started) startSignal = null;
        started.resolve();
        if (gen === sessionGeneration && !leaving) {
          syncScreen();
          if (session.busy) followExternalRun(gen);
        }
      });

    await Promise.race([started.promise, turnPromise]);
  };

  const runCompactTurn = async (gen: number): Promise<void> => {
    if (gen !== sessionGeneration || leaving) return;
    if (isBusy()) {
      addNotice(copy.notices.busyCannotRun("/compact"), "warning");
      return;
    }
    if (session.session === null) {
      addNotice(t.chatNoConversation(), "muted");
      return;
    }
    ownTurnActive = true;
    abortSentForRun = false;
    activityOverride = { status: "compacting", interruptible: true };
    syncScreen();
    try {
      const outcome = await session.compact(closing.promise);
      if (gen !== sessionGeneration || leaving) return;
      if (outcome.kind === "nothing") {
        addNotice(t.compactNothing(), "muted");
      }
    } catch (err) {
      if (gen !== sessionGeneration || leaving) return;
      if (!(err instanceof ApiError)) session.detach();
      addErrorNotice(err);
    } finally {
      if (gen === sessionGeneration) {
        ownTurnActive = false;
        abortSentForRun = false;
        activityOverride = null;
        if (!leaving) syncScreen();
      }
    }
  };

  const runSwitchModel = async (target: ModelTarget, gen: number): Promise<void> => {
    if (gen !== sessionGeneration || leaving) return;
    if (session.session === null) {
      const outcome = session.prepareSwitchModelCommand({ ok: true, target });
      if (outcome.kind === "held") {
        addNotice(t.switchModelHeld(outcome.label), "info");
        if (outcome.readinessNotice !== null) {
          addNotice(outcome.readinessNotice, "warning");
        }
        syncScreen();
      }
      return;
    }
    if (isBusy()) {
      addNotice(t.switchModelBusy(), "warning");
      return;
    }
    const current = activeModelTarget();
    if (current && current.provider === target.provider && current.modelId === target.modelId) {
      addNotice(
        copy.notices.modelAlreadyCurrent(formatModelLabel(target.provider, target.modelId)),
        "muted",
      );
      return;
    }

    ownTurnActive = true;
    abortSentForRun = false;
    activityOverride = {
      status: "compacting",
      label: copy.notices.switchingModel,
      interruptible: true,
    };
    syncScreen();
    try {
      const outcome = await session.switchModel(target, closing.promise);
      if (gen !== sessionGeneration || leaving) return;
      if (outcome.kind === "refused") {
        addNotice(outcome.message, "warning");
      } else if (outcome.changed) {
        addNotice(t.switchModelDone(outcome.previousLabel, outcome.currentLabel), "success");
      }
    } catch (err) {
      if (gen !== sessionGeneration || leaving) return;
      if (!(err instanceof ApiError)) session.detach();
      addErrorNotice(err);
    } finally {
      if (gen === sessionGeneration) {
        ownTurnActive = false;
        abortSentForRun = false;
        activityOverride = null;
        if (!leaving) syncScreen();
      }
    }
  };

  const applyThinkingOutcome = async (
    parsed: Parameters<InteractiveSession["applyThinkingCommand"]>[0],
  ): Promise<void> => {
    const outcome = await session.applyThinkingCommand(parsed);
    if (leaving) return;
    switch (outcome.kind) {
      case "invalid":
        addNotice(t.error(t.thinkingInvalid(outcome.value)), "error");
        break;
      case "current":
        addNotice(t.thinkingCurrent(outcome.label), "info");
        break;
      case "held":
        addNotice(t.thinkingHeld(outcome.level), "info");
        break;
      case "pinned":
        addNotice(t.thinkingSet(outcome.level), "info");
        break;
      case "error":
        addNotice(t.error(outcome.message), "error");
        break;
    }
    syncScreen();
  };

  const switchToAgent = async (agentId: string): Promise<void> => {
    const currentAgent = session.session?.agentId ?? session.agentId;
    if (agentId === currentAgent) {
      addNotice(copy.notices.agentAlreadyCurrent(agentId), "muted");
      return;
    }
    const previousHint = session.resumeHintCommand();
    const approvalMode = activeApprovalMode();
    const nextOptions: InteractiveLaunchOptions = {
      ...options,
      projectId: session.projectId,
      agentId,
      workspace: activeWorkspace(),
      ...(approvalMode !== undefined
        ? { approve: approvalMode, approvalMode }
        : { approvalMode: options.approvalMode }),
      resume: undefined,
    };

    const nextBoot = await bootstrapInteractiveSession(nextOptions, t);
    if (leaving || !nextBoot.ok) return;

    sessionGeneration += 1;
    const gen = sessionGeneration;
    clearActiveApproval("deny");
    session.detach();
    ownTurnActive = false;
    followingExternal = false;
    abortSentForRun = false;
    activityOverride = null;

    currentBootstrap = nextBoot.bootstrap;
    cachedModels = nextBoot.bootstrap.models ?? cachedModels;
    localNotices = [];
    bindTranscript(new Transcript());
    session = createSessionController(nextBoot.bootstrap);
    pluginModes = [];

    if (previousHint !== null) {
      addNotice(t.resumeHint(previousHint), "muted");
    }
    addNotice(copy.notices.agentSwitched(agentId), "info");
    refreshCommands();
    syncScreen();
    refreshAgentContext(gen, session.projectId, session.agentId);
  };

  const switchToResumedSession = async (sessionRef: string): Promise<void> => {
    let targetId: string;
    try {
      targetId = await resolveSessionRef(session.client, session.projectId, sessionRef, t);
    } catch (err) {
      addErrorNotice(err);
      return;
    }
    if (leaving) return;
    if (session.session?.sessionId === targetId) {
      addNotice(copy.notices.sessionAlreadyCurrent(targetId), "muted");
      return;
    }

    const nextOptions: InteractiveLaunchOptions = {
      projectId: session.projectId,
      agentId: session.agentId,
      approvalMode: options.approvalMode,
      verbose: screen.getToolsExpanded(),
      resume: targetId,
      ...(options.server !== undefined ? { server: options.server } : {}),
    };

    const nextBoot = await bootstrapInteractiveSession(nextOptions, t);
    if (leaving) return;
    if (!nextBoot.ok || nextBoot.bootstrap.session === null) {
      addNotice(t.error(t.resumeNoSession()), "error");
      return;
    }

    sessionGeneration += 1;
    const gen = sessionGeneration;
    clearActiveApproval("deny");
    session.detach();
    ownTurnActive = false;
    followingExternal = false;
    abortSentForRun = false;
    activityOverride = null;

    currentBootstrap = nextBoot.bootstrap;
    localNotices = [];
    bindTranscript(new Transcript({ sessionId: nextBoot.bootstrap.session.sessionId }));
    session = createSessionController(nextBoot.bootstrap);
    pluginModes = [];
    refreshCommands();
    syncScreen();

    try {
      await attachResumedCurrent(gen);
    } catch (err) {
      if (gen !== sessionGeneration || leaving) return;
      addErrorNotice(err);
    }
    refreshAgentContext(gen, session.projectId, session.session?.agentId ?? session.agentId);
  };

  const guardOverlayAllowed = (): boolean => {
    if (activeApproval !== null || screen.hasActiveApproval()) {
      addNotice(copy.notices.approvalInProgress, "warning");
      return false;
    }
    return true;
  };

  const openModelPickerFlow = async (): Promise<void> => {
    if (!guardOverlayAllowed()) return;
    if (session.session !== null && isBusy()) {
      addNotice(t.switchModelBusy(), "warning");
      return;
    }
    await ensureModelsLoaded();
    if (leaving || !guardOverlayAllowed()) return;
    const choices = modelChoices();
    if (choices.length === 0) {
      addNotice(copy.pickers.modelNoConfigured, "muted");
      return;
    }
    const current = activeModelTarget();
    const chosen = await screen.openModelPicker({
      items: choices,
      ...(current ? { currentProvider: current.provider, currentModelId: current.modelId } : {}),
    });
    if (!chosen || leaving) return;
    serializeLaunch(() =>
      runSwitchModel({ provider: chosen.provider, modelId: chosen.modelId }, sessionGeneration),
    );
  };

  const openAgentPickerFlow = async (): Promise<void> => {
    if (!guardOverlayAllowed()) return;
    let agents;
    try {
      agents = await listAgents(session.client, session.projectId);
    } catch (err) {
      addErrorNotice(err);
      return;
    }
    if (leaving || !guardOverlayAllowed()) return;
    const currentAgent = session.session?.agentId ?? session.agentId;
    const picked = await screen.openPicker(buildAgentPickerOptions(agents, currentAgent, copy));
    if (!picked || leaving) return;
    await switchToAgent(picked.value.agentId);
  };

  const openResumePickerFlow = async (): Promise<void> => {
    if (!guardOverlayAllowed()) return;
    const agentId = session.session?.agentId ?? session.agentId;
    let sessions: SessionInfo[];
    try {
      sessions = await listAgentSessions(session.client, session.projectId, agentId);
    } catch (err) {
      addErrorNotice(err);
      return;
    }
    if (leaving || !guardOverlayAllowed()) return;
    const picked = await screen.openPicker(
      buildResumePickerOptions(sessions, session.session?.sessionId ?? null, agentId, copy),
    );
    if (!picked || leaving) return;
    await switchToResumedSession(picked.value.sessionId);
  };

  const openThinkingPickerFlow = async (): Promise<void> => {
    if (!guardOverlayAllowed()) return;
    const current = activeThinkingDisplay();
    const picked = await screen.openPicker(buildThinkingPickerOptions(current, copy));
    if (!picked || leaving) return;
    if (picked.value === current) {
      addNotice(t.thinkingCurrent(session.thinkingLevelLabel()), "info");
      return;
    }
    await applyThinkingOutcome({ ok: true, level: picked.value });
  };

  const requestLeave = (): void => {
    if (leaving) return;
    leaving = true;
    sessionGeneration += 1;
    clearActiveApproval("deny");
    closing.resolve();
  };

  const requestInterrupt = (): void => {
    if (leaving || activeApproval !== null || screen.hasActiveApproval()) return;
    if (abortSentForRun) return;
    const dispatched = session.abortActiveTurn();
    if (dispatched) {
      abortSentForRun = true;
      addNotice(t.taskInterrupted(), "warning");
      return;
    }
    if (session.session !== null && (session.busy || transcript.status !== "idle")) {
      abortSentForRun = true;
      void abortSessionTurn(session.client, session.session.sessionId);
      addNotice(t.taskInterrupted(), "warning");
    }
  };

  const handleRecall = async (currentDraft: string): Promise<void> => {
    if (leaving || recalling || activeApproval !== null || screen.hasActiveApproval()) return;
    const liveSession = session.session;
    if (liveSession === null) return;

    recalling = true;
    try {
      const outcome = await recallLastQueuedMessage(session.client, liveSession.sessionId, {
        pendingFollowUps: transcript.pendingFollowUps,
        pendingSteering: transcript.pendingSteering,
      });
      if (leaving) return;
      switch (outcome.status) {
        case "empty":
          return;
        case "recalled":
          screen.setDraft(mergeRecalledDraft(outcome.text, currentDraft));
          addNotice(copy.notices.queueRecalled, "muted");
          return;
        case "already_started":
          addNotice(copy.notices.queueRecallAlreadyStarted, "muted");
          return;
        case "error":
          addNotice(copy.notices.queueRecallFailed(outcome.message), "error");
          return;
      }
    } finally {
      recalling = false;
    }
  };

  const handleExternalEditor = async (draft: string): Promise<void> => {
    if (!guardOverlayAllowed()) return;
    const editorFn =
      runtime.externalEditor ??
      ((text: string) =>
        editDraftInExternalEditor(text, {
          ...(runtime.env ? { env: runtime.env } : {}),
        } satisfies ExternalEditorOptions));
    const result = await screen.runSuspended(() => editorFn(draft));
    if (leaving) return;
    if (!result.ok) {
      addNotice(
        result.reason === "missing_editor"
          ? copy.notices.externalEditorMissing
          : copy.notices.externalEditorFailed(result.detail ?? "unknown error"),
        result.reason === "missing_editor" ? "warning" : "error",
      );
      return;
    }
    if (result.text !== draft) {
      screen.setDraft(result.text);
    }
  };

  const handleSlashCommand = async (
    command: TuiSlashCommand,
    rawText: string,
    gen: number,
  ): Promise<void> => {
    switch (command.kind) {
      case "exit":
        requestLeave();
        return;
      case "help":
        if (guardOverlayAllowed()) screen.openHelp();
        return;
      case "verbose": {
        const expanded = !screen.getToolsExpanded();
        screen.setToolsExpanded(expanded);
        addNotice(expanded ? t.verboseOn() : t.verboseOff(), "muted");
        return;
      }
      case "thinking":
        if (command.result.ok && command.result.level === null) {
          await openThinkingPickerFlow();
        } else {
          await applyThinkingOutcome(command.result);
        }
        return;
      case "model":
        if (command.result.ok && command.result.target === null) {
          await openModelPickerFlow();
          return;
        }
        await handleSwitchModelCommand(command.result, gen);
        return;
      case "switch-model":
        await handleSwitchModelCommand(command.result, gen);
        return;
      case "agent":
        if (command.agentId === null) {
          await openAgentPickerFlow();
          return;
        }
        if (!guardOverlayAllowed()) return;
        try {
          const agents = await listAgents(session.client, session.projectId);
          if (!agents.some((a) => a.agentId === command.agentId)) {
            addNotice(copy.notices.agentNotFound(command.agentId), "error");
            return;
          }
          await switchToAgent(command.agentId);
        } catch (err) {
          addErrorNotice(err);
        }
        return;
      case "resume":
        if (command.sessionRef === null) {
          await openResumePickerFlow();
          return;
        }
        if (!guardOverlayAllowed()) return;
        await switchToResumedSession(command.sessionRef);
        return;
      case "compact":
        serializeLaunch(() => runCompactTurn(gen));
        return;
      case "clear":
        if (isBusy()) {
          addNotice(copy.notices.busyCannotRun("/clear"), "warning");
          return;
        }
        if (session.session === null) {
          addNotice(t.chatNoConversation(), "muted");
          return;
        }
        {
          const cleared = session.clearConversation();
          if (cleared.resumeCommand !== null) {
            addNotice(t.resumeHint(cleared.resumeCommand), "muted");
          }
          addNotice(t.clearDone(), "info");
          syncScreen();
        }
        return;
      case "goal": {
        const parsedGoal = command.result;
        if (!parsedGoal.ok) {
          const message =
            parsedGoal.reason === "budget" ? t.goalBudgetInvalid(parsedGoal.value) : t.goalUsage();
          addNotice(t.error(message), "error");
          return;
        }
        serializeLaunch(() => startGoalTurn(parsedGoal.objective, parsedGoal.budget, rawText, gen));
        return;
      }
    }
  };

  const handleSwitchModelCommand = async (
    result: Extract<TuiSlashCommand, { kind: "switch-model" }>["result"],
    gen: number,
  ): Promise<void> => {
    const outcome = session.prepareSwitchModelCommand(result);
    switch (outcome.kind) {
      case "usage_error":
        addNotice(t.error(t.switchModelUsage()), "error");
        return;
      case "current":
        addNotice(t.switchModelCurrent(outcome.label), "info");
        return;
      case "held":
        addNotice(t.switchModelHeld(outcome.label), "info");
        if (outcome.readinessNotice !== null) {
          addNotice(outcome.readinessNotice, "warning");
        }
        syncScreen();
        return;
      case "needs_turn":
        serializeLaunch(() => runSwitchModel(outcome.target, gen));
        return;
    }
  };

  const handleUserInput = async (rawText: string, busyMode: BusySendMode): Promise<void> => {
    const text = rawText.trim();
    if (text.length === 0 || leaving) return;
    const gen = sessionGeneration;

    const command = parseTuiSlashCommand(text);
    if (command !== null) {
      await handleSlashCommand(command, text, gen);
      return;
    }

    // Check installed plugin composer modes (e.g. `/plan`, `/outline`) before sending.
    let messageText = text;
    if (text.startsWith("/")) {
      try {
        const mode = await session.resolveComposerModeInput(text);
        if (gen !== sessionGeneration || leaving) return;
        if (mode.matched) {
          addNotice(t.composerModeState(mode.command, mode.enabled), "info");
          if (!mode.body.trim()) {
            syncScreen();
            return;
          }
          messageText = mode.body.trim();
        }
      } catch (err) {
        if (gen !== sessionGeneration || leaving) return;
        addErrorNotice(err);
        restoreDraftIfEmpty(text);
        return;
      }
    }

    serializeLaunch(() => startMessageTurn(messageText, busyMode, gen));
  };

  const handleIntent = (intent: ScreenIntent): void => {
    if (leaving) return;
    switch (intent.type) {
      case "submit":
        void handleUserInput(intent.text, "steer");
        return;
      case "followup":
        void handleUserInput(intent.text, "queue");
        return;
      case "recall":
        if (intent.source === "queue") {
          void handleRecall(intent.currentDraft);
        }
        return;
      case "interrupt":
        requestInterrupt();
        return;
      case "leave":
        requestLeave();
        return;
      case "open-model-picker":
        void openModelPickerFlow();
        return;
      case "select-model":
        serializeLaunch(() =>
          runSwitchModel({ provider: intent.provider, modelId: intent.modelId }, sessionGeneration),
        );
        return;
      case "open-external-editor":
        void handleExternalEditor(intent.draft);
        return;
      case "approval":
      case "toggle-tools":
      case "toggle-thinking":
      case "open-help":
        return;
    }
  };

  session = createSessionController(boot.bootstrap);
  bindTranscript(transcript);

  const remote = isRemote();
  screen = createTuiScreen({
    ...(runtime.terminal !== undefined ? { terminal: runtime.terminal } : {}),
    locale,
    ...(runtime.color !== undefined ? { color: runtime.color } : {}),
    ...(runtime.env !== undefined ? { env: runtime.env } : {}),
    remote,
    ...(!remote ? { workspacePath: activeWorkspace() } : {}),
    autoOpenModelPicker: false,
    ...(runtime.spinnerIntervalMs !== undefined
      ? { spinnerIntervalMs: runtime.spinnerIntervalMs }
      : {}),
    ...(runtime.exitConfirmMs !== undefined ? { exitConfirmMs: runtime.exitConfirmMs } : {}),
    ...(runtime.processHooks !== undefined ? { processHooks: runtime.processHooks } : {}),
    initialState: {
      banner: buildBanner(),
      items: [],
      queued: [],
      activity: { status: "idle" },
      footer: buildFooter(),
      commands: buildTuiSlashCommands({ copy, getModels: modelChoices, pluginModes }),
      models: modelChoices(),
      toolsExpanded: options.verbose,
      thinkingVisible: false,
      editorPlaceholder: copy.placeholders.idle,
    },
  });

  unsubscribeIntent = screen.onIntent(handleIntent);

  try {
    screen.start();
    if (boot.bootstrap.resumed && session.session !== null) {
      await attachResumedCurrent(sessionGeneration);
    }
    refreshAgentContext(
      sessionGeneration,
      session.projectId,
      session.session?.agentId ?? session.agentId,
    );
    await closing.promise;
  } finally {
    leaving = true;
    clearActiveApproval("deny");
    unsubscribeIntent?.();
    unbindTranscript();
    // Detach only closes the SSE subscription: any running Task continues on the server.
    session.detach();
    await screen.dispose();

    const hintCommand = session.resumeHintCommand();
    if (hintCommand !== null) {
      out.write(`${t.resumeHint(hintCommand)}\n`);
    }
  }
}
