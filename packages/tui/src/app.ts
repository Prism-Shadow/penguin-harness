/**
 * Full-screen TUI frontend for PenguinHarness (`runTui`): wires `bootstrapInteractiveSession`,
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
} from "@prismshadow/penguin-server/cli";
import type { Terminal } from "@earendil-works/pi-tui";
import {
  bootstrapInteractiveSession,
  type InteractiveBootstrap,
} from "@prismshadow/penguin-cli-runtime/interactive/bootstrap";
import { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import type {
  BusySendMode,
  InteractiveLaunchOptions,
} from "@prismshadow/penguin-cli-runtime/interactive/types";
import { projectModels } from "@prismshadow/penguin-cli-runtime/server-session";
import { Transcript, type SessionRenderer } from "@prismshadow/penguin-cli-runtime/transcript";
import { createApprovalFlow } from "./approval-flow.js";
import { activeApprovalMode, activeWorkspace, createScreenSync } from "./chrome.js";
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
  createLoginMethodController,
  resolveLoginProviderRoute,
  type ProviderLoginRunner,
  type ProviderLoginRuntimeOptions,
} from "./login-method.js";
import { createModelActionsController, type ModelSetupRunner } from "./model-actions.js";
import { createPermissionsController } from "./permissions.js";
import {
  formatSafeCommandError,
  redactSecretsInText,
  reloadProjectResources,
} from "./pi-commands.js";
import {
  buildAgentPickerOptions,
  buildResumePickerOptions,
  loadPluginComposerModes,
} from "./pickers.js";
import type { LocalNotice } from "./projection.js";
import { mergeRecalledDraft, recallLastQueuedMessage } from "./recall.js";
import { createTuiScreen } from "./screen/index.js";
import type { NoticeTone, PenguinTuiScreen, ScreenIntent, ScreenLocale } from "./screen/types.js";
import {
  runSessionAction,
  type SessionActionCommand,
  type SessionActionRuntime,
} from "./session-actions.js";
import { formatSessionDetails } from "./session-info.js";
import { openSettingsMenu, type SettingsChildPicker } from "./settings-menu.js";
import { openTasksView } from "./tasks.js";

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
  readonly approvalGuardMs?: number;
  readonly footerFlashMs?: number;
  readonly processHooks?: boolean;
  readonly externalEditor?: (draft: string) => ExternalEditorResult;
  readonly modelSetup?: ModelSetupRunner;
  readonly providerLogin?: ProviderLoginRunner;
  readonly providerLoginOptions?: ProviderLoginRuntimeOptions;
  readonly sessionAction?: SessionActionRuntime;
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

  const flashFooter = (text: string, tone: NoticeTone = "success"): void => {
    if (leaving) return;
    if (screen?.flashFooter) {
      screen.flashFooter(text, { tone });
      return;
    }
    addNotice(text, tone);
  };

  const addErrorNotice = (err: unknown): void => {
    const info = formatSafeCommandError(err);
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
        screen?.clearFooterFlash?.();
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
    screen?.clearFooterFlash?.();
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

  const isOverlayCurrent = (gen: number, token: number): boolean =>
    !leaving && gen === sessionGeneration && token === overlayRequestId && !approvalFlow.isActive();

  const canPresentOverlay = (gen: number, token: number): boolean =>
    !leaving && gen === sessionGeneration && token === overlayRequestId && guardOverlayAllowed();

  const loginMethod = createLoginMethodController({
    ...(runtime.modelSetup !== undefined ? { apiKeySetup: runtime.modelSetup } : {}),
    ...(runtime.providerLogin !== undefined ? { accountLogin: runtime.providerLogin } : {}),
    ...(runtime.providerLoginOptions !== undefined
      ? { accountLoginOptions: runtime.providerLoginOptions }
      : {}),
  });
  const effectiveModelSetupRunner: ModelSetupRunner =
    runtime.modelSetup !== undefined && runtime.providerLogin === undefined
      ? runtime.modelSetup
      : loginMethod.runner;

  const modelActions = createModelActionsController({
    locale,
    t,
    copy,
    launch,
    chrome,
    getScreen: () => screen,
    getSession: () => session,
    getTranscript: () => transcript,
    getCachedModels: () => cachedModels,
    setCachedModels: (next) => {
      cachedModels = next;
    },
    getGeneration: () => sessionGeneration,
    isLeaving: () => leaving,
    isApprovalActive: () => approvalFlow.isActive(),
    guardOverlayAllowed,
    nextOverlayToken: () => ++overlayRequestId,
    isOverlayCurrent,
    addNotice,
    flashNotice: flashFooter,
    addErrorNotice,
    modelSetupRunner: effectiveModelSetupRunner,
  });

  const permissions = createPermissionsController({
    locale,
    t,
    copy,
    launch,
    chrome,
    getScreen: () => screen,
    getSession: () => session,
    getTranscript: () => transcript,
    getGeneration: () => sessionGeneration,
    isLeaving: () => leaving,
    isApprovalActive: () => approvalFlow.isActive(),
    guardOverlayAllowed,
    nextOverlayToken: () => ++overlayRequestId,
    isOverlayCurrent,
    addNotice,
    flashNotice: flashFooter,
    addErrorNotice,
  });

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
    if (!canPresentOverlay(gen, token)) return;
    const currentAgent = session.session?.agentId ?? session.agentId;
    const picked = await screen.openPicker(buildAgentPickerOptions(agents, currentAgent, copy));
    if (!picked || leaving || gen !== sessionGeneration) return;
    void launch.enqueue(() => switchToAgent(picked.value.agentId));
  };

  const openResumePickerFlow: SettingsChildPicker = async (parentToken) => {
    if (!screen || !guardOverlayAllowed()) return;
    const gen = sessionGeneration;
    const token = parentToken ?? ++overlayRequestId;
    const agentId = session.session?.agentId ?? session.agentId;
    let sessions;
    try {
      sessions = await listAgentSessions(session.client, session.projectId, agentId);
    } catch (err) {
      if (gen === sessionGeneration && !leaving) addErrorNotice(err);
      return;
    }
    if (!canPresentOverlay(gen, token)) return;
    const picked = await screen.openPicker(
      buildResumePickerOptions(sessions, session.session?.sessionId ?? null, agentId, copy),
    );
    if (!isOverlayCurrent(gen, token)) return;
    if (!picked) return "cancelled";
    void launch.enqueue(() => switchToResumedSession(picked.value.sessionId));
  };

  const requestLeave = (): void => {
    if (leaving) return;
    leaving = true;
    sessionGeneration += 1;
    overlayRequestId += 1;
    chrome.cancelPending();
    screen?.clearFooterFlash?.();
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

  const handleSessionActionCommand = async (
    command: SessionActionCommand,
    arg: string,
    gen: number,
  ): Promise<void> => {
    if (!screen || !guardOverlayAllowed()) return;
    const token = ++overlayRequestId;
    const isCurrent = (): boolean => isOverlayCurrent(gen, token);
    const actionOpts = {
      command,
      arg,
      screen,
      session,
      transcript,
      locale,
      isCurrent,
      notice: (text: string, tone?: NoticeTone): void => {
        if (isCurrent()) {
          addNotice(redactSecretsInText(text), tone);
        }
      },
      flash: (text: string, tone?: NoticeTone): void => {
        if (isCurrent()) {
          flashFooter(redactSecretsInText(text), tone ?? "success");
        }
      },
      resume: async (id: string): Promise<void> => {
        await launch.enqueue(async () => {
          if (!isCurrent()) return;
          await switchToResumedSession(id);
        });
      },
    };
    if (runtime.sessionAction !== undefined) {
      await runSessionAction(actionOpts, runtime.sessionAction);
    } else {
      await runSessionAction(actionOpts);
    }
    if (!leaving && gen === sessionGeneration) {
      chrome.sync();
    }
  };

  const handleReloadCommand = async (gen: number): Promise<void> => {
    const agentId = session.session?.agentId ?? session.agentId;
    const result = await reloadProjectResources(session.client, session.projectId, agentId);
    if (leaving || gen !== sessionGeneration) return;

    if (result.models !== undefined) {
      cachedModels = result.models;
    }
    if (result.pluginModes !== undefined) {
      pluginModes = result.pluginModes;
    }
    if (result.models !== undefined || result.pluginModes !== undefined) {
      chrome.refreshCommands();
      chrome.sync();
    }

    if (result.modelsError !== undefined) {
      addErrorNotice(result.modelsError);
    }
    if (result.pluginsError !== undefined) {
      addErrorNotice(result.pluginsError);
    }
    if (result.models !== undefined) {
      const modelCount = result.models.models.length;
      if (result.pluginsUnsupported || result.pluginsError !== undefined) {
        addNotice(copy.notices.reloadModelsOnly(modelCount), "info");
      } else {
        addNotice(copy.notices.reloadDone(modelCount, result.pluginModes?.length ?? 0), "info");
      }
    }
  };

  const dispatchSlashCommand = async (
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
        flashFooter(expanded ? t.verboseOn() : t.verboseOff(), "info");
        return;
      }
      case "thinking":
        if (command.result.ok && command.result.level === null) {
          await modelActions.openThinkingPicker();
        } else {
          await modelActions.applyThinking(command.result, gen);
        }
        return;
      case "model":
        await modelActions.handleModelCommand(command.result, gen);
        return;
      case "scoped-models":
        await modelActions.handleScopedModelsCommand(command.action);
        return;
      case "login":
        switch (command.result.kind) {
          case "bare":
            await modelActions.runSetup("login");
            return;
          case "target":
            await modelActions.runSetup("login", command.result.target);
            return;
          case "secret_rejected":
            addNotice(t.error(copy.notices.loginSecretRejected), "error");
            return;
          case "usage_error":
            addNotice(t.error(copy.notices.loginUsage), "error");
            return;
          case "provider": {
            const models = cachedModels ?? (await modelActions.refreshModels(gen));
            if (leaving || gen !== sessionGeneration) return;
            const route = resolveLoginProviderRoute(command.result.provider, models);
            switch (route.kind) {
              case "unknown":
                addNotice(t.error(copy.notices.loginUsage), "error");
                return;
              case "account_or_key":
                await loginMethod.withProviderSubtitle(route.provider, () =>
                  modelActions.runSetup("login"),
                );
                return;
              case "api_key_target":
                await modelActions.runSetup("login", route.target);
                return;
              case "api_key_wizard":
                await loginMethod.runDirectApiKey(() => modelActions.runSetup("login"));
                return;
            }
          }
        }
      case "logout":
        await modelActions.runSetup("logout");
        return;
      case "default":
        if (!command.result.ok) {
          addNotice(t.error(copy.notices.defaultUsage), "error");
          return;
        }
        await modelActions.runSetup("default", command.result.target ?? undefined);
        return;
      case "settings":
        await openSettingsMenu({
          t,
          copy,
          getScreen: () => screen,
          getSession: () => session,
          getTranscript: () => transcript,
          getGeneration: () => sessionGeneration,
          guardOverlayAllowed,
          nextOverlayToken: () => ++overlayRequestId,
          isOverlayCurrent,
          refreshModels: (g) => modelActions.refreshModels(g),
          openModelPicker: modelActions.openModelPicker,
          runSetup: (mode) => modelActions.runSetup(mode),
          openThinkingPicker: modelActions.openThinkingPicker,
          openResumePicker: openResumePickerFlow,
          openPermissionsPicker: permissions.openPicker,
          addNotice,
        });
        return;
      case "permissions":
        await permissions.handleCommand(command.result, gen);
        return;
      case "tasks":
        await openTasksView({
          locale,
          getScreen: () => screen,
          getTranscript: () => transcript,
          getGeneration: () => sessionGeneration,
          guardOverlayAllowed,
          nextOverlayToken: () => ++overlayRequestId,
          isOverlayCurrent,
        });
        return;
      case "session":
        addNotice(
          formatSessionDetails({
            session,
            transcript,
            cachedModels,
            pluginModes,
            remote: isRemote(),
            resumeCommand: RESUME_COMMAND,
            t,
            copy,
          }),
          "info",
        );
        return;
      case "reload":
        await handleReloadCommand(gen);
        return;
      case "session-action":
        await handleSessionActionCommand(command.command, command.arg, gen);
        return;
      case "switch-model":
        modelActions.handleSwitchModelCommand(command.result, gen);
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
      case "clear": {
        const commandLabel = rawText === "/new" ? "/new" : "/clear";
        void launch.enqueue(async () => {
          if (gen !== sessionGeneration || leaving) return;
          if (launch.isBusy()) {
            addNotice(copy.notices.busyCannotRun(commandLabel), "warning");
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
      }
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

  const handleSlashCommand = async (
    command: TuiSlashCommand,
    rawText: string,
    gen: number,
  ): Promise<void> => {
    try {
      await dispatchSlashCommand(command, rawText, gen);
    } catch (err) {
      if (!leaving && gen === sessionGeneration) {
        addErrorNotice(err);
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

    const tightenFailureSeq = permissions.getTightenFailureSeq();
    void launch.enqueue(async () => {
      if (gen !== sessionGeneration || leaving) return;
      if (permissions.getTightenFailureSeq() !== tightenFailureSeq) {
        const restored = restoreDraftIfEmpty(messageText);
        addNotice(
          restored ? copy.notices.messageKeptInDraft : copy.notices.messageKeptPreservedDraft,
          "warning",
        );
        return;
      }
      await launch.startMessageTurn(messageText, busyMode, gen);
    });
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
        void modelActions.openModelPicker();
        return;
      case "select-model": {
        const gen = sessionGeneration;
        void modelActions.enqueueActivateModel(
          { provider: intent.provider, modelId: intent.modelId },
          gen,
        );
        return;
      }
      case "cycle-model":
        void modelActions.cycleModel(intent.direction);
        return;
      case "cycle-thinking":
        void modelActions.cycleThinking();
        return;
      case "open-external-editor":
        void handleExternalEditor(intent.draft);
        return;
      case "copy-last": {
        const copyCommand = parseTuiSlashCommand("/copy");
        if (copyCommand !== null) {
          void handleSlashCommand(copyCommand, "/copy", sessionGeneration);
        }
        return;
      }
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
    ...(runtime.approvalGuardMs !== undefined ? { approvalGuardMs: runtime.approvalGuardMs } : {}),
    ...(runtime.footerFlashMs !== undefined ? { footerFlashMs: runtime.footerFlashMs } : {}),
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
    screen?.clearFooterFlash?.();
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
