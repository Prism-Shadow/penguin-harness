/**
 * Banner, footer, model-choice cache, and incremental screen-state synchronization for `runTui`.
 *
 * Keeps per-token streaming updates cheap by diffing each `ScreenState` slice and omitting
 * unchanged `banner`, `footer`, `queued`, `activity`, `models`, `editorPlaceholder`, and `items`
 * fields so `BannerComponent`, `FooterBar`, and `QueueBar` retain their cached rendered lines.
 */
import {
  DEFAULT_CHAT_THINKING_LEVELS,
  type DefaultChatThinkingLevel,
} from "@prismshadow/penguin-core";
import type { Messages, ModelsResponse } from "@prismshadow/penguin-server/cli";
import { formatNoModelLabel } from "@prismshadow/penguin-cli-runtime/interactive/bootstrap";
import type { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import {
  modelReadiness,
  type ModelReadiness,
} from "@prismshadow/penguin-cli-runtime/model-readiness";
import {
  formatModelLabel,
  type ModelTarget,
} from "@prismshadow/penguin-cli-runtime/switch-model-command";
import {
  thinkingChoices,
  type ModelThinkingFacts,
} from "@prismshadow/penguin-cli-runtime/thinking-command";
import type { Transcript, TranscriptState } from "@prismshadow/penguin-cli-runtime/transcript";
import { buildTuiSlashCommands, type PluginModeDescriptor } from "./commands.js";
import type { TuiCopy } from "./copy.js";
import { projectFooterAgents } from "./footer-agents.js";
import {
  createFooterDataController,
  mergeFooterUsageCost,
  normalizeFooterText,
  type FooterDataSnapshot,
} from "./footer-data.js";
import { buildModelChoices } from "./pickers.js";
import {
  projectActivity,
  projectQueuedMessages,
  projectTranscriptItems,
  projectUsage,
  type LocalNotice,
} from "./projection.js";
import { isReadyChatModel } from "./scoped-models.js";
import type {
  FooterAgent,
  FooterState,
  ModelChoice,
  NoticeTone,
  PenguinTuiScreen,
  QueuedMessage,
  ScreenActivity,
  ScreenState,
  SessionBanner,
  UsageSummary,
} from "./screen/types.js";

/** Active workspace path for the live or pending session. */
export function activeWorkspace(session: InteractiveSession): string {
  return session.session?.workspace ?? session.pending?.workspace ?? session.banner.workspace;
}

/** Active model target for the live, pending, or latest project-default session. */
export function activeModelTarget(
  session: InteractiveSession,
  cachedModels?: ModelsResponse,
): ModelTarget | undefined {
  if (session.session !== null) {
    return { provider: session.session.provider, modelId: session.session.modelId };
  }
  if (session.pending?.modelId !== undefined) {
    return { provider: session.pending.provider ?? "", modelId: session.pending.modelId };
  }
  if (cachedModels !== undefined) {
    return cachedModels.defaultModel ?? undefined;
  }
  return session.projectDefault ?? undefined;
}

/** Active model display label reflecting live reloaded Project defaults when no Session exists yet. */
export function activeModelLabel(
  session: InteractiveSession,
  cachedModels: ModelsResponse | undefined,
  t: Messages,
): string {
  if (session.session !== null) {
    return formatModelLabel(session.session.provider, session.session.modelId);
  }
  if (session.pending?.modelId !== undefined) {
    return formatModelLabel(session.pending.provider ?? "", session.pending.modelId);
  }
  if (cachedModels !== undefined) {
    return cachedModels.defaultModel
      ? formatModelLabel(cachedModels.defaultModel.provider, cachedModels.defaultModel.modelId)
      : formatNoModelLabel(null, t);
  }
  return session.modelLabel();
}

/** True when at least one chat-eligible Project model is ready to use right now. */
export function hasReadyChatModel(
  models: ModelsResponse | undefined,
  current?: ModelTarget,
): boolean {
  if (!models || models.models.length === 0) return false;
  return models.models.some((row) => isReadyChatModel(models, row, current));
}

/** Evaluates model readiness for the current live, pending, or Project-default model. */
export function resolveSessionModelReadiness(
  session: InteractiveSession,
  cachedModels: ModelsResponse | undefined,
): ModelReadiness | undefined {
  if (cachedModels === undefined) return undefined;
  const explicitTarget: ModelTarget | undefined =
    session.session !== null
      ? { provider: session.session.provider, modelId: session.session.modelId }
      : session.pending?.modelId !== undefined
        ? { provider: session.pending.provider ?? "", modelId: session.pending.modelId }
        : undefined;
  return modelReadiness(cachedModels, explicitTarget);
}

/** Maps `ModelReadiness` into `SessionBanner.setup` so the screen renders actionable startup guidance. */
export function bannerSetupState(readiness: ModelReadiness | undefined): SessionBanner["setup"] {
  if (readiness === undefined) return undefined;
  switch (readiness.kind) {
    case "ready":
      return "ready";
    case "no_key":
      return "unavailable";
    case "no_default_model":
    case "not_configured":
      return "missing";
  }
}

/** Active approval mode for the live or pending session. */
export function activeApprovalMode(session: InteractiveSession): string | undefined {
  return normalizeFooterText(session.session?.approvalMode ?? session.pending?.approvalMode);
}

/** Active thinking level display value for the live or pending session. */
export function activeThinkingDisplay(
  session: InteractiveSession,
  transcript: Transcript,
): string | undefined {
  if (session.session !== null) {
    return session.session.thinkingLevel ?? transcript.session.thinkingLevel;
  }
  return session.pending?.thinkingLevel;
}

/**
 * Looks up the active model's thinking facts from the cached model list (`cachedModels`, falling
 * back to `session.models`). Returns `known: true` when the cached list matches the session's
 * project and covers the active model (or no model is active), and `known: false` when a fetch
 * is needed before relying on the fallback ladder.
 */
export function lookupActiveModelThinking(
  session: InteractiveSession,
  cachedModels: ModelsResponse | undefined,
): { readonly known: boolean; readonly thinking: ModelThinkingFacts | undefined } {
  const models = cachedModels ?? session.models;
  if (models === undefined) return { known: false, thinking: undefined };
  if (session.session !== null && session.session.projectId !== session.projectId) {
    return { known: false, thinking: undefined };
  }
  const target = activeModelTarget(session, models);
  if (target === undefined) return { known: true, thinking: undefined };
  const row = models.models.find(
    (m) => m.provider === target.provider && m.modelId === target.modelId,
  );
  if (row === undefined) return { known: false, thinking: undefined };
  return { known: true, thinking: row.thinking };
}

/** Active model's thinking facts from the cached model list (synchronous, no network I/O). */
export function activeModelThinking(
  session: InteractiveSession,
  cachedModels: ModelsResponse | undefined,
): ModelThinkingFacts | undefined {
  return lookupActiveModelThinking(session, cachedModels).thinking;
}

/**
 * Selectable thinking levels for a model: its distinct reported levels where at least two are
 * known, otherwise core's full six-level `DEFAULT_CHAT_THINKING_LEVELS` fallback.
 */
export function resolveThinkingLevels(
  thinking: ModelThinkingFacts | undefined,
): readonly DefaultChatThinkingLevel[] {
  const choices = thinkingChoices(thinking);
  if (choices === undefined) return DEFAULT_CHAT_THINKING_LEVELS;
  const valid: DefaultChatThinkingLevel[] = [];
  for (const level of choices) {
    if (
      (DEFAULT_CHAT_THINKING_LEVELS as readonly string[]).includes(level) &&
      !valid.includes(level as DefaultChatThinkingLevel)
    ) {
      valid.push(level as DefaultChatThinkingLevel);
    }
  }
  return valid.length >= 2 ? valid : DEFAULT_CHAT_THINKING_LEVELS;
}

function bannerModelLabel(
  session: InteractiveSession,
  cachedModels: ModelsResponse | undefined,
  t: Messages,
): string | undefined {
  if (session.session !== null) {
    return formatModelLabel(session.session.provider, session.session.modelId);
  }
  if (session.pending?.modelId !== undefined) {
    return formatModelLabel(session.pending.provider ?? "", session.pending.modelId);
  }
  if (cachedModels !== undefined) {
    return cachedModels.defaultModel
      ? formatModelLabel(cachedModels.defaultModel.provider, cachedModels.defaultModel.modelId)
      : undefined;
  }
  if (session.projectDefault) {
    return formatModelLabel(session.projectDefault.provider, session.projectDefault.modelId);
  }
  if (session.projectDefault === null) return undefined;
  return formatNoModelLabel(undefined, t);
}

function footerModelLabel(
  session: InteractiveSession,
  cachedModels: ModelsResponse | undefined,
  t: Messages,
  locale: "en" | "zh",
): string | undefined {
  if (session.session !== null) {
    return formatModelLabel(session.session.provider, session.session.modelId);
  }
  if (session.pending?.modelId !== undefined) {
    return formatModelLabel(session.pending.provider ?? "", session.pending.modelId);
  }
  if (cachedModels !== undefined) {
    if (cachedModels.defaultModel) {
      return formatModelLabel(
        cachedModels.defaultModel.provider,
        cachedModels.defaultModel.modelId,
      );
    }
    if (hasReadyChatModel(cachedModels)) {
      return locale === "zh" ? "/model 选择模型" : "/model to choose";
    }
    return locale === "zh" ? "/login 配置模型" : "/login to connect";
  }
  if (session.projectDefault) {
    return formatModelLabel(session.projectDefault.provider, session.projectDefault.modelId);
  }
  if (session.projectDefault === null) {
    return locale === "zh" ? "/login 配置模型" : "/login to connect";
  }
  return formatNoModelLabel(undefined, t);
}

function buildBannerReadinessNotice(
  readiness: ModelReadiness | undefined,
  remoteUrl: string | undefined,
  locale: "en" | "zh",
): string | null {
  if (readiness === undefined || readiness.kind === "ready") return null;
  switch (readiness.kind) {
    case "no_default_model":
      return null;
    case "not_configured": {
      if (remoteUrl === undefined) return null;
      const label = formatModelLabel(readiness.model.provider, readiness.model.modelId);
      return locale === "zh"
        ? `${remoteUrl} 上未配置模型 ${label}。`
        : `${label} is not configured on ${remoteUrl}.`;
    }
    case "no_key": {
      if (!readiness.envKey) return null;
      if (remoteUrl !== undefined) {
        return locale === "zh"
          ? `或在 ${remoteUrl} 设置 ${readiness.envKey}。`
          : `Or set ${readiness.envKey} on ${remoteUrl}.`;
      }
      return locale === "zh"
        ? `或在服务端设置 ${readiness.envKey}。`
        : `Or set ${readiness.envKey} in the server environment.`;
    }
  }
}

/** Builds the session banner shown at the top of scrollback. */
export function buildSessionBanner(input: {
  readonly session: InteractiveSession;
  readonly cachedModels: ModelsResponse | undefined;
  readonly version: string;
  readonly remote: boolean;
  readonly t: Messages;
}): SessionBanner {
  const { session, cachedModels, version, remote, t } = input;
  const locale = t.language === "zh" ? "zh" : "en";
  const notices: Array<{ readonly text: string; readonly tone?: NoticeTone }> = [];
  const readiness = resolveSessionModelReadiness(session, cachedModels);
  const setup = bannerSetupState(readiness);
  const hasReadyModels =
    cachedModels !== undefined
      ? hasReadyChatModel(cachedModels, activeModelTarget(session, cachedModels))
      : undefined;
  const model = bannerModelLabel(session, cachedModels, t);
  const remoteUrl = session.client.conn.loopback ? undefined : session.client.conn.baseUrl;
  const readinessNotice = buildBannerReadinessNotice(readiness, remoteUrl, locale);
  if (readinessNotice !== null) {
    notices.push({ text: readinessNotice, tone: "warning" });
  }
  return {
    version,
    agent: session.session?.agentId ?? session.agentId,
    ...(model !== undefined ? { model } : {}),
    workspace: activeWorkspace(session),
    remote,
    connection: session.banner.connectionLabel,
    ...(session.session ? { sessionId: session.session.sessionId } : {}),
    ...(setup !== undefined ? { setup } : {}),
    ...(hasReadyModels !== undefined ? { hasReadyModels } : {}),
    ...(notices.length > 0 ? { notices } : {}),
  };
}

/** Builds the footer metadata bar state from session and transcript state. */
export function buildFooterState(input: {
  readonly session: InteractiveSession;
  readonly transcript: Transcript;
  readonly state: TranscriptState;
  readonly cachedModels?: ModelsResponse;
  readonly t: Messages;
  readonly pluginModes: readonly PluginModeDescriptor[];
  readonly remote: boolean;
  readonly copy: TuiCopy;
  readonly footerData?: FooterDataSnapshot;
}): FooterState {
  const { session, transcript, state, cachedModels, t, pluginModes, remote, copy, footerData } =
    input;
  const usage = mergeFooterUsageCost(projectUsage(state.usage), {
    ...(footerData?.costUsd !== undefined ? { costUsd: footerData.costUsd } : {}),
    ...(footerData?.costLabel !== undefined ? { costLabel: footerData.costLabel } : {}),
  });
  const activeModes = [...session.composerModes].map(
    (name) => pluginModes.find((m) => m.name === name)?.command ?? name,
  );
  const statusText =
    activeModes.length > 0 ? copy.notices.composerModesActive(activeModes) : undefined;
  const hasActiveModel =
    activeModelTarget(session, cachedModels) !== undefined ||
    (cachedModels === undefined && session.projectDefault !== null);
  const model = footerModelLabel(session, cachedModels, t, copy.locale);
  const thinkingLevel = hasActiveModel ? activeThinkingDisplay(session, transcript) : undefined;
  const approvalMode =
    activeApprovalMode(session) ??
    (session.session === null ? copy.pickers.settingsPermissionsDefault : undefined);
  const title =
    normalizeFooterText(session.session?.title) ?? normalizeFooterText(footerData?.title);
  const branch = normalizeFooterText(footerData?.branch);
  const agents = projectFooterAgents(transcript, copy.locale);
  return {
    agent: session.session?.agentId ?? session.agentId,
    ...(model !== undefined ? { model } : {}),
    ...(thinkingLevel ? { thinkingLevel } : {}),
    workspace: activeWorkspace(session),
    ...(title !== undefined ? { title } : {}),
    ...(branch !== undefined ? { branch } : {}),
    remote,
    connection: session.banner.connectionLabel,
    ...(approvalMode ? { approvalMode } : {}),
    ...(usage !== undefined ? { usage } : {}),
    ...(statusText !== undefined ? { statusText } : {}),
    agents,
  };
}

function sameBanner(a: SessionBanner | null, b: SessionBanner): boolean {
  if (a === null) return false;
  if (
    a.version !== b.version ||
    a.agent !== b.agent ||
    a.model !== b.model ||
    a.workspace !== b.workspace ||
    a.remote !== b.remote ||
    a.connection !== b.connection ||
    a.sessionId !== b.sessionId ||
    a.setup !== b.setup ||
    a.hasReadyModels !== b.hasReadyModels
  ) {
    return false;
  }
  const na = a.notices;
  const nb = b.notices;
  if (na === nb) return true;
  if (!na || !nb || na.length !== nb.length) return false;
  for (let i = 0; i < na.length; i += 1) {
    if (na[i]!.text !== nb[i]!.text || na[i]!.tone !== nb[i]!.tone) return false;
  }
  return true;
}

function sameNumberArray(
  a: readonly number[] | undefined,
  b: readonly number[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameFooterAgents(
  a: readonly FooterAgent[] | undefined,
  b: readonly FooterAgent[] | undefined,
): boolean {
  if (a === b) return true;
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    const la = left[i]!;
    const rb = right[i]!;
    if (
      la.id !== rb.id ||
      la.label !== rb.label ||
      la.task !== rb.task ||
      la.detail !== rb.detail ||
      la.toolCount !== rb.toolCount ||
      la.tokens !== rb.tokens ||
      la.startedAtMs !== rb.startedAtMs ||
      la.waiting !== rb.waiting
    ) {
      return false;
    }
  }
  return true;
}

function sameUsage(a: UsageSummary | undefined, b: UsageSummary | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.contextTokens === b.contextTokens &&
    a.contextWindow === b.contextWindow &&
    a.contextPercent === b.contextPercent &&
    a.contextStale === b.contextStale &&
    a.totalTokens === b.totalTokens &&
    a.inputTokens === b.inputTokens &&
    a.outputTokens === b.outputTokens &&
    a.cacheRead === b.cacheRead &&
    a.cacheWrite === b.cacheWrite &&
    a.cacheHitPercent === b.cacheHitPercent &&
    a.costUsd === b.costUsd &&
    a.elapsed === b.elapsed &&
    a.tps === b.tps &&
    a.tpsEstimated === b.tpsEstimated &&
    a.tpsLast === b.tpsLast &&
    a.ttftMs === b.ttftMs &&
    a.tpsMean === b.tpsMean &&
    a.tpsP10 === b.tpsP10 &&
    a.tpsP95 === b.tpsP95 &&
    a.contextLabel === b.contextLabel &&
    a.tokensLabel === b.tokensLabel &&
    a.costLabel === b.costLabel &&
    sameNumberArray(a.speedTrend, b.speedTrend)
  );
}

function sameFooter(a: FooterState | null, b: FooterState): boolean {
  if (a === null) return false;
  return (
    a.agent === b.agent &&
    a.model === b.model &&
    a.thinkingLevel === b.thinkingLevel &&
    a.workspace === b.workspace &&
    a.title === b.title &&
    a.branch === b.branch &&
    a.remote === b.remote &&
    a.connection === b.connection &&
    a.approvalMode === b.approvalMode &&
    a.statusText === b.statusText &&
    sameUsage(a.usage, b.usage) &&
    sameFooterAgents(a.agents, b.agents)
  );
}

function sameQueued(a: readonly QueuedMessage[] | null, b: readonly QueuedMessage[]): boolean {
  if (a === null || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]!.id !== b[i]!.id || a[i]!.text !== b[i]!.text || a[i]!.mode !== b[i]!.mode) {
      return false;
    }
  }
  return true;
}

function sameActivity(a: ScreenActivity | null, b: ScreenActivity): boolean {
  if (a === null) return false;
  return (
    a.status === b.status &&
    a.label === b.label &&
    a.detail === b.detail &&
    a.interruptible === b.interruptible &&
    a.startedAtMs === b.startedAtMs
  );
}

export interface ScreenSyncDeps {
  readonly version: string;
  readonly t: Messages;
  readonly copy: TuiCopy;
  readonly getScreen: () => PenguinTuiScreen | undefined;
  readonly getSession: () => InteractiveSession;
  readonly getTranscript: () => Transcript;
  readonly getLocalNotices: () => readonly LocalNotice[];
  readonly getCachedModels: () => ModelsResponse | undefined;
  readonly getPluginModes: () => readonly PluginModeDescriptor[];
  readonly getActivityOverride: () => ScreenActivity | null;
  readonly isRemote: () => boolean;
  readonly isLeaving: () => boolean;
}

export interface ScreenSyncController {
  getModelChoices(): ModelChoice[];
  buildInitialState(opts: {
    readonly toolsExpanded: boolean;
    readonly thinkingVisible?: boolean;
  }): ScreenState;
  sync(): void;
  scheduleSync(): void;
  refreshCommands(): void;
  cancelPending(): void;
}

const STREAM_SYNC_INTERVAL_MS = 16;

/**
 * Tracks last-sent `ScreenState` slices so streaming updates only patch what actually changed,
 * and coalesces scheduled sync bursts into a leading microtask and bounded 16ms frame updates
 * while the transcript is active.
 */
export function createScreenSync(deps: ScreenSyncDeps): ScreenSyncController {
  let lastModelsSource: ModelsResponse | undefined;
  let lastModelTargetKey: string | null = null;
  let cachedModelChoices: ModelChoice[] = [];

  let lastBanner: SessionBanner | null = null;
  let lastFooter: FooterState | null = null;
  let lastQueued: readonly QueuedMessage[] | null = null;
  let lastPendingSteering: TranscriptState["pendingSteering"] | null = null;
  let lastPendingFollowUps: TranscriptState["pendingFollowUps"] | null = null;
  let lastActivity: ScreenActivity | null = null;
  let lastModels: readonly ModelChoice[] | null = null;
  let lastPlaceholder: string | null = null;
  let lastTranscript: Transcript | null = null;
  let lastTranscriptVersion = -1;
  let lastTranscriptStatus: TranscriptState["status"] | null = null;
  let lastPendingApprovalCount = 0;
  let lastActivityOverride: ScreenActivity | null = null;
  let lastLocalNotices: readonly LocalNotice[] | null = null;
  let microtaskScheduled = false;
  let trailingTimer: ReturnType<typeof setTimeout> | null = null;
  let lastScheduledSyncAt: number | null = null;

  const clearScheduledSync = (): void => {
    microtaskScheduled = false;
    if (trailingTimer !== null) {
      clearTimeout(trailingTimer);
      trailingTimer = null;
    }
  };

  const footerData = createFooterDataController({
    onChange: () => {
      scheduleSync();
    },
    isDisposed: () => deps.isLeaving(),
  });

  const getModelChoices = (): ModelChoice[] => {
    const source = deps.getCachedModels();
    const target = activeModelTarget(deps.getSession(), source);
    const targetKey = target ? `${target.provider}\0${target.modelId}` : "";
    if (source !== lastModelsSource || targetKey !== lastModelTargetKey) {
      lastModelsSource = source;
      lastModelTargetKey = targetKey;
      cachedModelChoices = buildModelChoices(source, target, deps.copy);
    }
    return cachedModelChoices;
  };

  const getThinkingLevels = (): readonly DefaultChatThinkingLevel[] =>
    resolveThinkingLevels(activeModelThinking(deps.getSession(), deps.getCachedModels()));

  const buildCommands = () =>
    buildTuiSlashCommands({
      copy: deps.copy,
      getModels: getModelChoices,
      getThinkingLevels,
      pluginModes: deps.getPluginModes(),
    });

  const buildInitialState = (opts: {
    readonly toolsExpanded: boolean;
    readonly thinkingVisible?: boolean;
  }): ScreenState => {
    const session = deps.getSession();
    const transcript = deps.getTranscript();
    const state = transcript.snapshot();
    const remote = deps.isRemote();
    const cachedModels = deps.getCachedModels();
    const banner = buildSessionBanner({
      session,
      cachedModels,
      version: deps.version,
      remote,
      t: deps.t,
    });
    const footerDataSnapshot = footerData.observe({
      session,
      state,
      workspace: activeWorkspace(session),
      remote,
      locale: deps.copy.locale,
    });
    const footer = buildFooterState({
      session,
      transcript,
      state,
      cachedModels,
      t: deps.t,
      pluginModes: deps.getPluginModes(),
      remote,
      copy: deps.copy,
      footerData: footerDataSnapshot,
    });
    const models = getModelChoices();
    const activity: ScreenActivity = { status: "idle" };
    const queued: QueuedMessage[] = [];
    const editorPlaceholder = deps.copy.placeholders.idle;

    lastBanner = banner;
    lastFooter = footer;
    lastQueued = queued;
    lastPendingSteering = state.pendingSteering;
    lastPendingFollowUps = state.pendingFollowUps;
    lastActivity = activity;
    lastModels = models;
    lastPlaceholder = editorPlaceholder;
    lastTranscript = transcript;
    lastTranscriptVersion = state.version;
    lastTranscriptStatus = state.status;
    lastPendingApprovalCount = state.pendingApprovals?.size ?? 0;
    lastActivityOverride = deps.getActivityOverride();
    lastLocalNotices = deps.getLocalNotices();

    return {
      banner,
      items: [],
      queued,
      activity,
      footer,
      commands: buildCommands(),
      models,
      toolsExpanded: opts.toolsExpanded,
      thinkingVisible: opts.thinkingVisible ?? true,
      editorPlaceholder,
    };
  };

  const sync = (): void => {
    clearScheduledSync();
    const screen = deps.getScreen();
    if (!screen || deps.isLeaving()) return;

    const session = deps.getSession();
    const transcript = deps.getTranscript();
    const state = transcript.snapshot();
    const localNotices = deps.getLocalNotices();
    const remote = deps.isRemote();

    let changed = false;
    let banner: SessionBanner | undefined;
    let items: ReturnType<typeof projectTranscriptItems> | undefined;
    let queued: QueuedMessage[] | undefined;
    let activity: ScreenActivity | undefined;
    let footer: FooterState | undefined;
    let commands: ReturnType<typeof buildTuiSlashCommands> | undefined;
    let models: ModelChoice[] | undefined;
    let editorPlaceholder: string | undefined;

    const cachedModels = deps.getCachedModels();
    const nextBanner = buildSessionBanner({
      session,
      cachedModels,
      version: deps.version,
      remote,
      t: deps.t,
    });
    if (!sameBanner(lastBanner, nextBanner)) {
      lastBanner = nextBanner;
      banner = nextBanner;
      changed = true;
    }

    if (
      transcript !== lastTranscript ||
      state.version !== lastTranscriptVersion ||
      localNotices !== lastLocalNotices
    ) {
      lastTranscript = transcript;
      lastTranscriptVersion = state.version;
      lastLocalNotices = localNotices;
      items = projectTranscriptItems(
        state.entries,
        localNotices,
        deps.t,
        deps.copy,
        transcript.subagents,
        transcript,
      );
      changed = true;
    }

    if (
      state.pendingSteering !== lastPendingSteering ||
      state.pendingFollowUps !== lastPendingFollowUps
    ) {
      lastPendingSteering = state.pendingSteering;
      lastPendingFollowUps = state.pendingFollowUps;
      const nextQueued = projectQueuedMessages(state);
      if (!sameQueued(lastQueued, nextQueued)) {
        lastQueued = nextQueued;
        queued = nextQueued;
        changed = true;
      }
    }

    const activityOverride = deps.getActivityOverride();
    lastTranscriptStatus = state.status;
    lastPendingApprovalCount = state.pendingApprovals?.size ?? 0;
    lastActivityOverride = activityOverride;
    if (state.status === "idle") {
      lastScheduledSyncAt = null;
    }

    const nextActivity = projectActivity(state, deps.copy, activityOverride);
    if (!sameActivity(lastActivity, nextActivity)) {
      lastActivity = nextActivity;
      activity = nextActivity;
      changed = true;
    }

    const footerDataSnapshot = footerData.observe({
      session,
      state,
      workspace: activeWorkspace(session),
      remote,
      locale: deps.copy.locale,
    });
    const nextFooter = buildFooterState({
      session,
      transcript,
      state,
      cachedModels,
      t: deps.t,
      pluginModes: deps.getPluginModes(),
      remote,
      copy: deps.copy,
      footerData: footerDataSnapshot,
    });
    if (!sameFooter(lastFooter, nextFooter)) {
      lastFooter = nextFooter;
      footer = nextFooter;
      changed = true;
    }

    const nextModels = getModelChoices();
    if (nextModels !== lastModels) {
      lastModels = nextModels;
      models = nextModels;
      commands = buildCommands();
      changed = true;
    }

    const nextPlaceholder =
      nextActivity.status !== "idle" ? deps.copy.placeholders.busy : deps.copy.placeholders.idle;
    if (nextPlaceholder !== lastPlaceholder) {
      lastPlaceholder = nextPlaceholder;
      editorPlaceholder = nextPlaceholder;
      changed = true;
    }

    if (!changed) return;

    screen.update({
      ...(banner !== undefined ? { banner } : {}),
      ...(items !== undefined ? { items } : {}),
      ...(queued !== undefined ? { queued } : {}),
      ...(activity !== undefined ? { activity } : {}),
      ...(footer !== undefined ? { footer } : {}),
      ...(commands !== undefined ? { commands } : {}),
      ...(models !== undefined ? { models } : {}),
      ...(editorPlaceholder !== undefined ? { editorPlaceholder } : {}),
    });
  };

  const shouldThrottleScheduledSync = (): boolean => {
    if (lastScheduledSyncAt === null) return false;
    const transcript = deps.getTranscript();
    const status = transcript.status;
    if (status !== "running" && status !== "compacting") return false;
    if (transcript !== lastTranscript || status !== lastTranscriptStatus) return false;
    if ((transcript.pendingApprovals?.size ?? 0) > 0 || lastPendingApprovalCount > 0) return false;
    if (
      (transcript.pendingSteering !== undefined &&
        transcript.pendingSteering !== lastPendingSteering) ||
      (transcript.pendingFollowUps !== undefined &&
        transcript.pendingFollowUps !== lastPendingFollowUps)
    ) {
      return false;
    }
    if (deps.getLocalNotices() !== lastLocalNotices) return false;
    if (deps.getActivityOverride() !== lastActivityOverride) return false;
    return true;
  };

  const runScheduledSync = (): void => {
    lastScheduledSyncAt = performance.now();
    sync();
  };

  const scheduleSync = (): void => {
    if (microtaskScheduled || deps.isLeaving() || !deps.getScreen()) return;
    if (shouldThrottleScheduledSync()) {
      const elapsed = performance.now() - lastScheduledSyncAt!;
      if (elapsed >= 0 && elapsed < STREAM_SYNC_INTERVAL_MS) {
        if (trailingTimer !== null) return;
        const remaining = Math.max(1, Math.ceil(STREAM_SYNC_INTERVAL_MS - elapsed));
        const timer = setTimeout(() => {
          trailingTimer = null;
          if (deps.isLeaving() || !deps.getScreen()) return;
          runScheduledSync();
        }, remaining);
        if (typeof timer === "object" && timer !== null && "unref" in timer) {
          (timer as { unref?: () => void }).unref?.();
        }
        trailingTimer = timer;
        return;
      }
    }
    if (trailingTimer !== null) {
      clearTimeout(trailingTimer);
      trailingTimer = null;
    }
    microtaskScheduled = true;
    queueMicrotask(() => {
      if (!microtaskScheduled) return;
      microtaskScheduled = false;
      if (deps.isLeaving() || !deps.getScreen()) return;
      runScheduledSync();
    });
  };

  const refreshCommands = (): void => {
    const screen = deps.getScreen();
    if (!screen || deps.isLeaving()) return;
    screen.setCommands(buildCommands());
  };

  const cancelPending = (): void => {
    clearScheduledSync();
    lastScheduledSyncAt = null;
    footerData.dispose();
  };

  return {
    getModelChoices,
    buildInitialState,
    sync,
    scheduleSync,
    refreshCommands,
    cancelPending,
  };
}
