/**
 * Main-screen TUI frontend for PenguinHarness (`runTui`): wires `bootstrapInteractiveSession`,
 * `InteractiveSession`, structured `Transcript` projection, and `createTuiScreen` over the
 * existing server API without introducing a parallel runtime or wire protocol.
 */
import { buildInfo } from "@prismshadow/penguin-core";
import {
  listAgents,
  listAgentSessions,
  resolveSessionRef,
  type Messages,
  type ModelsResponse,
  type SessionInfo,
} from "@prismshadow/penguin-server/cli";
import type { Terminal } from "@earendil-works/pi-tui";
import {
  bootstrapInteractiveSession,
  type InteractiveBootstrap,
} from "../interactive/bootstrap.js";
import { describeInteractiveError, InteractiveSession } from "../interactive/session.js";
import type { BusySendMode, InteractiveLaunchOptions } from "../interactive/types.js";
import { projectModels } from "../server-session.js";
import { Transcript, type SessionRenderer } from "../transcript/index.js";
import { createApprovalFlow } from "./approval-flow.js";
import {
  activeApprovalMode,
  activeModelTarget,
  activeThinkingDisplay,
  activeWorkspace,
  createScreenSync,
} from "./chrome.js";
import {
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
import { createLaunchController } from "./launch.js";
import {
  buildAgentPickerOptions,
  buildResumePickerOptions,
  buildThinkingPickerOptions,
  loadPluginComposerModes,
} from "./pickers.js";
import type { LocalNotice } from "./projection.js";
import { mergeRecalledDraft, recallLastQueuedMessage } from "./recall.js";
import { createTuiScreen } from "./screen/index.js";
import type { NoticeTone, PenguinTuiScreen, ScreenIntent, ScreenLocale } from "./screen/types.js";

const RESUME_COMMAND = "penguin tui";
const DETACHED_RENDERER: SessionRenderer = {
  handle() {},
};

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
  let sessionGeneration = 0;
  let overlayRequestId = 0;
  let recalling = false;
  let externalEditorOpen = false;
  let leaving = false;

  let resolveClosing!: () => void;
  const closingPromise = new Promise<void>((res) => {
    resolveClosing = res;
  });

  let screen: PenguinTuiScreen | undefined;
  let session!: InteractiveSession;
  let unsubscribeTranscript: (() => void) | null = null;
  let unsubscribeIntent: (() => void) | null = null;

  const chrome = createScreenSync({
    version,
    t,
    copy,
    getScreen: () => screen,
    getSession: () => session,
    getTranscript: () => transcript,
    getLocalNotices: () => localNotices,
    getCachedModels: () => cachedModels,
    getPluginModes: () => pluginModes,
    getActivityOverride: () => launch.getActivityOverride(),
    isRemote,
    isLeaving: () => leaving,
  });

  const approvalFlow = createApprovalFlow({
    getScreen: () => screen,
    getTranscript: () => transcript,
    isLeaving: () => leaving,
    onBeforePrompt: () => {
      overlayRequestId += 1;
    },
  });

  const addNotice = (text: string, tone: NoticeTone = "info"): void => {
    if (leaving) return;
    localNotices = [
      ...localNotices,
      {
        id: `n-${nextNoticeSeq++}`,
        text,
        tone,
        afterIndex: transcript.entries.length,
      },
    ];
    chrome.sync();
  };

  const addErrorNotice = (err: unknown): void => {
    const info = describeInteractiveError(err);
    addNotice(t.error(info.message), "error");
    if (info.serverTooOld) {
      addNotice(t.chatServerTooOld(), "warning");
    }
  };

  const restoreDraftIfEmpty = (text: string): boolean => {
    if (screen && screen.getDraft().trim().length === 0) {
      screen.setDraft(text);
      return true;
    }
    return false;
  };

  const launch = createLaunchController({
    t,
    copy,
    closing: closingPromise,
    getSession: () => session,
    getTranscript: () => transcript,
    getGeneration: () => sessionGeneration,
    isLeaving: () => leaving,
    isApprovalActive: () => approvalFlow.isActive(),
    addNotice,
    addErrorNotice,
    restoreDraftIfEmpty,
    syncScreen: () => chrome.sync(),
  });

  const unbindTranscript = (): void => {
    unsubscribeTranscript?.();
    unsubscribeTranscript = null;
  };

  const bindTranscript = (next: Transcript): void => {
    unbindTranscript();
    transcript = next;
    unsubscribeTranscript = transcript.subscribe(() => {
      if (transcript.status === "idle") {
        launch.onTranscriptIdle();
      }
      approvalFlow.settleIfResolved();
      chrome.scheduleSync();
    });
  };

  const createSessionController = (nextBootstrap: InteractiveBootstrap): InteractiveSession => {
    let controller!: InteractiveSession;
    controller = new InteractiveSession(nextBootstrap, t, {
      renderer: () => {
        if (leaving || controller !== session) {
          queueMicrotask(() => controller.detach());
          return DETACHED_RENDERER;
        }
        return transcript;
      },
      approvalPrompt: (tc) => {
        const promptGen = sessionGeneration;
        return approvalFlow.prompt(
          tc,
          () => leaving || controller !== session || promptGen !== sessionGeneration,
        );
      },
      onBusy: () => launch.onBusy(controller),
      onCompactEnd: (elapsedMs) => {
        if (leaving || controller !== session) return;
        transcript.endCompact(elapsedMs);
      },
      onReset: () => {
        if (leaving || controller !== session) return;
        sessionGeneration += 1;
        overlayRequestId += 1;
        localNotices = [];
        approvalFlow.clear();
        launch.resetState();
        bindTranscript(new Transcript());
      },
    });
    return controller;
  };

  const refreshAgentContext = (gen: number, projectId: string, agentId: string): void => {
    void loadPluginComposerModes(currentBootstrap.client, projectId, agentId).then((modes) => {
      if (gen !== sessionGeneration || leaving) return;
      pluginModes = modes;
      chrome.refreshCommands();
    });
    if (cachedModels === undefined) {
      void projectModels(currentBootstrap.client, projectId).then((models) => {
        if (gen !== sessionGeneration || leaving || models === undefined) return;
        cachedModels = models;
        chrome.refreshCommands();
        chrome.sync();
      });
    }
  };

  const ensureModelsLoaded = async (gen: number): Promise<ModelsResponse | undefined> => {
    const fresh = await projectModels(session.client, session.projectId);
    if (gen !== sessionGeneration || leaving) return undefined;
    if (fresh !== undefined) {
      cachedModels = fresh;
      chrome.refreshCommands();
      chrome.sync();
    }
    return cachedModels;
  };

  const attachResumedCurrent = async (gen: number): Promise<void> => {
    const targetSession = session;
    if (gen !== sessionGeneration || leaving || targetSession.session === null) return;
    const joined = await targetSession.attachResumed();
    if (gen !== sessionGeneration || leaving || targetSession !== session) {
      targetSession.detach();
      return;
    }

    transcript.loadHistory(joined.messages, {
      sessionId: targetSession.session.sessionId,
      activeRun: joined.running && joined.legacy,
    });
    addNotice(t.resumedBanner(targetSession.session.sessionId, joined.count), "info");
    if (joined.running) {
      if (joined.legacy) addNotice(t.chatServerTooOld(), "warning");
      addNotice(t.chatFollowingResumed(), "info");
      if (joined.omitted > 0) addNotice(t.chatRunOmitted(joined.omitted), "warning");
    }

    targetSession.startView();
    if (joined.running && targetSession.busy) {
      launch.followExternalRun(gen);
    }
    chrome.sync();
  };

  const applyThinkingOutcome = async (
    parsed: Parameters<InteractiveSession["applyThinkingCommand"]>[0],
    gen: number,
  ): Promise<void> => {
    const outcome = await session.applyThinkingCommand(parsed);
    if (gen !== sessionGeneration || leaving) return;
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
    chrome.sync();
  };

  const replaceSession = (
    nextBootstrap: InteractiveBootstrap,
    nextTranscript: Transcript,
  ): number => {
    sessionGeneration += 1;
    overlayRequestId += 1;
    approvalFlow.clear();
    session.detach();
    launch.resetState();

    currentBootstrap = nextBootstrap;
    localNotices = [];
    bindTranscript(nextTranscript);
    session = createSessionController(nextBootstrap);
    pluginModes = [];
    return sessionGeneration;
  };

  const switchToAgent = async (agentId: string): Promise<void> => {
    if (leaving) return;
    const currentAgent = session.session?.agentId ?? session.agentId;
    if (agentId === currentAgent) {
      addNotice(copy.notices.agentAlreadyCurrent(agentId), "muted");
      return;
    }
    const previousHint = session.resumeHintCommand(RESUME_COMMAND);
    const approvalMode = activeApprovalMode(session);
    const nextOptions: InteractiveLaunchOptions = {
      ...options,
      projectId: session.projectId,
      agentId,
      workspace: activeWorkspace(session),
      ...(approvalMode !== undefined
        ? { approve: approvalMode, approvalMode }
        : { approvalMode: options.approvalMode }),
      resume: undefined,
    };

    let nextBoot;
    try {
      nextBoot = await bootstrapInteractiveSession(nextOptions, t);
    } catch (err) {
      if (!leaving) addErrorNotice(err);
      return;
    }
    if (leaving || !nextBoot.ok) return;

    cachedModels = nextBoot.bootstrap.models ?? cachedModels;
    const gen = replaceSession(nextBoot.bootstrap, new Transcript());

    if (previousHint !== null) {
      addNotice(t.resumeHint(previousHint), "muted");
    }
    addNotice(copy.notices.agentSwitched(agentId), "info");
    chrome.refreshCommands();
    chrome.sync();
    refreshAgentContext(gen, session.projectId, session.agentId);
  };

  const switchToResumedSession = async (sessionRef: string): Promise<void> => {
    if (leaving) return;
    let targetId: string;
    try {
      targetId = await resolveSessionRef(session.client, session.projectId, sessionRef, t);
    } catch (err) {
      if (!leaving) addErrorNotice(err);
      return;
    }
    if (leaving) return;
    if (session.session?.sessionId === targetId) {
      addNotice(copy.notices.sessionAlreadyCurrent(targetId), "muted");
      return;
    }

    const nextOptions: InteractiveLaunchOptions = {
      projectId: session.projectId,
      agentId: session.session?.agentId ?? session.agentId,
      approvalMode: options.approvalMode,
      verbose: screen?.getToolsExpanded() ?? options.verbose,
      resume: targetId,
      ...(options.server !== undefined ? { server: options.server } : {}),
    };

    let nextBoot;
    try {
      nextBoot = await bootstrapInteractiveSession(nextOptions, t);
    } catch (err) {
      if (!leaving) addErrorNotice(err);
      return;
    }
    if (leaving) return;
    if (!nextBoot.ok || nextBoot.bootstrap.session === null) {
      addNotice(t.error(t.resumeNoSession()), "error");
      return;
    }

    const gen = replaceSession(
      nextBoot.bootstrap,
      new Transcript({ sessionId: nextBoot.bootstrap.session.sessionId }),
    );
    chrome.refreshCommands();
    chrome.sync();

    try {
      await attachResumedCurrent(gen);
    } catch (err) {
      if (gen !== sessionGeneration || leaving) return;
      addErrorNotice(err);
    }
    if (gen === sessionGeneration && !leaving) {
      refreshAgentContext(gen, session.projectId, session.session?.agentId ?? session.agentId);
    }
  };

  const guardOverlayAllowed = (): boolean => {
    if (approvalFlow.isActive()) {
      addNotice(copy.notices.approvalInProgress, "warning");
      return false;
    }
    return true;
  };

  const openModelPickerFlow = async (): Promise<void> => {
    if (!screen || !guardOverlayAllowed()) return;
    if (session.session !== null && launch.isBusy()) {
      addNotice(t.switchModelBusy(), "warning");
      return;
    }
    const gen = sessionGeneration;
    const token = ++overlayRequestId;
    await ensureModelsLoaded(gen);
    if (
      leaving ||
      gen !== sessionGeneration ||
      token !== overlayRequestId ||
      !guardOverlayAllowed()
    ) {
      return;
    }
    const choices = chrome.getModelChoices();
    if (choices.length === 0) {
      addNotice(copy.pickers.modelNoConfigured, "muted");
      return;
    }
    const current = activeModelTarget(session);
    const chosen = await screen.openModelPicker({
      items: choices,
      ...(current ? { currentProvider: current.provider, currentModelId: current.modelId } : {}),
    });
    if (!chosen || leaving || gen !== sessionGeneration) return;
    void launch.enqueue(() =>
      launch.runSwitchModel({ provider: chosen.provider, modelId: chosen.modelId }, gen),
    );
  };

  const openAgentPickerFlow = async (): Promise<void> => {
    if (!screen || !guardOverlayAllowed()) return;
    const gen = sessionGeneration;
    const token = ++overlayRequestId;
    let agents;
    try {
      agents = await listAgents(session.client, session.projectId);
    } catch (err) {
      if (gen === sessionGeneration && !leaving) addErrorNotice(err);
      return;
    }
    if (
      leaving ||
      gen !== sessionGeneration ||
      token !== overlayRequestId ||
      !guardOverlayAllowed()
    ) {
      return;
    }
    const currentAgent = session.session?.agentId ?? session.agentId;
    const picked = await screen.openPicker(buildAgentPickerOptions(agents, currentAgent, copy));
    if (!picked || leaving || gen !== sessionGeneration) return;
    void launch.enqueue(() => switchToAgent(picked.value.agentId));
  };

  const openResumePickerFlow = async (): Promise<void> => {
    if (!screen || !guardOverlayAllowed()) return;
    const gen = sessionGeneration;
    const token = ++overlayRequestId;
    const agentId = session.session?.agentId ?? session.agentId;
    let sessions: SessionInfo[];
    try {
      sessions = await listAgentSessions(session.client, session.projectId, agentId);
    } catch (err) {
      if (gen === sessionGeneration && !leaving) addErrorNotice(err);
      return;
    }
    if (
      leaving ||
      gen !== sessionGeneration ||
      token !== overlayRequestId ||
      !guardOverlayAllowed()
    ) {
      return;
    }
    const picked = await screen.openPicker(
      buildResumePickerOptions(sessions, session.session?.sessionId ?? null, agentId, copy),
    );
    if (!picked || leaving || gen !== sessionGeneration) return;
    void launch.enqueue(() => switchToResumedSession(picked.value.sessionId));
  };

  const openThinkingPickerFlow = async (): Promise<void> => {
    if (!screen || !guardOverlayAllowed()) return;
    const gen = sessionGeneration;
    overlayRequestId += 1;
    const current = activeThinkingDisplay(session, transcript);
    const picked = await screen.openPicker(buildThinkingPickerOptions(current, copy));
    if (!picked || leaving || gen !== sessionGeneration) return;
    if (picked.value === current) {
      addNotice(t.thinkingCurrent(session.thinkingLevelLabel()), "info");
      return;
    }
    await applyThinkingOutcome({ ok: true, level: picked.value }, gen);
  };

  const requestLeave = (): void => {
    if (leaving) return;
    leaving = true;
    sessionGeneration += 1;
    overlayRequestId += 1;
    chrome.cancelPending();
    approvalFlow.clear();
    resolveClosing();
  };

  const handleRecall = async (): Promise<void> => {
    if (!screen || leaving || recalling || approvalFlow.isActive()) return;
    const liveSession = session.session;
    if (liveSession === null) return;
    const gen = sessionGeneration;

    recalling = true;
    try {
      const outcome = await recallLastQueuedMessage(
        session.client,
        liveSession.sessionId,
        {
          pendingFollowUps: transcript.pendingFollowUps,
          pendingSteering: transcript.pendingSteering,
        },
        locale,
      );
      if (leaving || gen !== sessionGeneration) return;
      switch (outcome.status) {
        case "empty":
          return;
        case "recalled":
          screen.setDraft(mergeRecalledDraft(outcome.text, screen.getExpandedDraft()));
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
    if (!screen || externalEditorOpen || !guardOverlayAllowed()) return;
    const gen = sessionGeneration;
    externalEditorOpen = true;
    try {
      const editorFn =
        runtime.externalEditor ??
        ((text: string) =>
          editDraftInExternalEditor(text, {
            ...(runtime.env ? { env: runtime.env } : {}),
          } satisfies ExternalEditorOptions));
      const result = await screen.runSuspended(() => editorFn(draft));
      if (leaving || gen !== sessionGeneration) return;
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
    } catch (err) {
      if (!leaving && gen === sessionGeneration) addErrorNotice(err);
    } finally {
      externalEditorOpen = false;
    }
  };

  const handleSwitchModelCommand = (
    result: Extract<TuiSlashCommand, { kind: "switch-model" }>["result"],
    gen: number,
  ): void => {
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
        chrome.sync();
        return;
      case "needs_turn":
        void launch.enqueue(() => launch.runSwitchModel(outcome.target, gen));
        return;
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
        if (screen && guardOverlayAllowed()) {
          overlayRequestId += 1;
          screen.openHelp();
        }
        return;
      case "verbose": {
        if (!screen) return;
        const expanded = !screen.getToolsExpanded();
        screen.setToolsExpanded(expanded);
        addNotice(expanded ? t.verboseOn() : t.verboseOff(), "muted");
        return;
      }
      case "thinking":
        if (command.result.ok && command.result.level === null) {
          await openThinkingPickerFlow();
        } else {
          await applyThinkingOutcome(command.result, gen);
        }
        return;
      case "model":
        if (command.result.ok && command.result.target === null) {
          await openModelPickerFlow();
          return;
        }
        handleSwitchModelCommand(command.result, gen);
        return;
      case "switch-model":
        handleSwitchModelCommand(command.result, gen);
        return;
      case "agent":
        if (command.agentId === null) {
          await openAgentPickerFlow();
          return;
        }
        if (!guardOverlayAllowed()) return;
        {
          const targetAgent = command.agentId;
          void launch.enqueue(async () => {
            if (leaving || !guardOverlayAllowed()) return;
            try {
              const agents = await listAgents(session.client, session.projectId);
              if (leaving) return;
              if (!agents.some((a) => a.agentId === targetAgent)) {
                addNotice(copy.notices.agentNotFound(targetAgent), "error");
                return;
              }
              await switchToAgent(targetAgent);
            } catch (err) {
              if (!leaving) addErrorNotice(err);
            }
          });
        }
        return;
      case "resume":
        if (command.sessionRef === null) {
          await openResumePickerFlow();
          return;
        }
        if (!guardOverlayAllowed()) return;
        {
          const targetRef = command.sessionRef;
          void launch.enqueue(async () => {
            if (leaving || !guardOverlayAllowed()) return;
            await switchToResumedSession(targetRef);
          });
        }
        return;
      case "compact":
        void launch.enqueue(() => launch.runCompactTurn(gen));
        return;
      case "clear":
        void launch.enqueue(async () => {
          if (gen !== sessionGeneration || leaving) return;
          if (launch.isBusy()) {
            addNotice(copy.notices.busyCannotRun("/clear"), "warning");
            return;
          }
          if (session.session === null) {
            addNotice(t.chatNoConversation(), "muted");
            return;
          }
          const cleared = session.clearConversation(RESUME_COMMAND);
          if (cleared.resumeCommand !== null) {
            addNotice(t.resumeHint(cleared.resumeCommand), "muted");
          }
          addNotice(t.clearDone(), "info");
          chrome.sync();
        });
        return;
      case "goal": {
        const parsedGoal = command.result;
        if (!parsedGoal.ok) {
          const message =
            parsedGoal.reason === "budget" ? t.goalBudgetInvalid(parsedGoal.value) : t.goalUsage();
          addNotice(t.error(message), "error");
          return;
        }
        void launch.enqueue(() =>
          launch.startGoalTurn(parsedGoal.objective, parsedGoal.budget, rawText, gen),
        );
        return;
      }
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
            chrome.sync();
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

    void launch.enqueue(() => launch.startMessageTurn(messageText, busyMode, gen));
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
          void handleRecall();
        }
        return;
      case "interrupt":
        launch.requestInterrupt();
        return;
      case "leave":
        requestLeave();
        return;
      case "open-model-picker":
        void openModelPickerFlow();
        return;
      case "select-model": {
        const gen = sessionGeneration;
        void launch.enqueue(() =>
          launch.runSwitchModel({ provider: intent.provider, modelId: intent.modelId }, gen),
        );
        return;
      }
      case "open-external-editor":
        void handleExternalEditor(intent.draft);
        return;
      case "open-help":
        overlayRequestId += 1;
        return;
      case "approval":
      case "toggle-tools":
      case "toggle-thinking":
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
    ...(!remote ? { workspacePath: activeWorkspace(session) } : {}),
    autoOpenModelPicker: false,
    ...(runtime.spinnerIntervalMs !== undefined
      ? { spinnerIntervalMs: runtime.spinnerIntervalMs }
      : {}),
    ...(runtime.exitConfirmMs !== undefined ? { exitConfirmMs: runtime.exitConfirmMs } : {}),
    ...(runtime.processHooks !== undefined ? { processHooks: runtime.processHooks } : {}),
    initialState: chrome.buildInitialState({ toolsExpanded: options.verbose }),
  });

  unsubscribeIntent = screen.onIntent(handleIntent);

  try {
    // Queue initial resume subscription ahead of any user submissions accepted once screen starts.
    const initialAttach =
      boot.bootstrap.resumed && session.session !== null
        ? launch.enqueue(() => attachResumedCurrent(sessionGeneration))
        : null;
    screen.start();
    if (initialAttach !== null) {
      await Promise.race([initialAttach, closingPromise]);
      if (leaving) {
        void initialAttach.catch(() => undefined);
      } else {
        await initialAttach;
      }
    }
    if (!leaving) {
      refreshAgentContext(
        sessionGeneration,
        session.projectId,
        session.session?.agentId ?? session.agentId,
      );
    }
    await closingPromise;
  } finally {
    leaving = true;
    sessionGeneration += 1;
    chrome.cancelPending();
    approvalFlow.clear();
    unsubscribeIntent?.();
    unbindTranscript();
    // Detach only closes the SSE subscription: any running Task continues on the server.
    session.detach();
    await screen.dispose();

    const hintCommand = session.resumeHintCommand(RESUME_COMMAND);
    if (hintCommand !== null) {
      out.write(`${t.resumeHint(hintCommand)}\n`);
    }
  }
}
