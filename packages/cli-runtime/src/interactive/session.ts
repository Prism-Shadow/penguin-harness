/**
 * UI-neutral interactive session controller shared by the readline REPL and future pi-tui
 * frontend. Owns server session lifecycle (lazy creation, thinking-level pin retry, first-message
 * 4xx rollback + message retention, SessionView subscription & re-attachment, turn execution
 * with single-shot abort, sending via `steerIfBusy` or `queueIfBusy`, `/thinking`,
 * `/switch-model`, `/compact`, `/clear`, `/goal`, and plugin composer modes).
 *
 * Keeps no terminal, readline, ANSI or concrete renderer state.
 */
import type { ThinkingLevelName } from "@prismshadow/penguin-core";
import type { TaskCreateResponse } from "@prismshadow/penguin-server/api";
import {
  ApiError,
  type Messages,
  type ModelsResponse,
  type ServerClient,
  type SessionInfo,
} from "@prismshadow/penguin-server/cli";
import {
  createServerSession,
  getSessionInfo,
  pinThinkingLevel,
  projectModels,
} from "../server-session.js";
import { SessionView, type SessionJoin, type SessionViewOptions } from "../session-view.js";
import {
  formatModelLabel,
  switchModelRefusal,
  type ModelTarget,
  type SwitchModelCommandResult,
} from "../switch-model-command.js";
import type { ModelThinkingFacts, ThinkingCommandResult } from "../thinking-command.js";
import { abortSessionTurn } from "./approval.js";
import {
  checkModelReadinessNotice,
  formatNoModelLabel,
  formatResumeCommand,
  type InteractiveBootstrap,
} from "./bootstrap.js";
import {
  resolveComposerMode,
  resolveThinkingModelDetails,
  type ComposerModeResolution,
} from "./slash-commands.js";
import type {
  BusySendMode,
  ClearOutcome,
  CompactOutcome,
  InteractiveBannerInfo,
  InteractiveErrorInfo,
  PendingSession,
  SwitchModelCommandOutcome,
  SwitchModelOutcome,
  ThinkingOutcome,
  TurnOutcome,
} from "./types.js";

/**
 * Callbacks connecting `InteractiveSession` to a concrete UI frontend.
 * Picks the `SessionViewOptions` slots directly so compatible narrowing of `SessionViewOptions`
 * flows through without breaking any caller.
 */
export interface InteractiveSessionHooks extends Pick<
  SessionViewOptions,
  "renderer" | "approvalPrompt" | "out" | "onBusy"
> {
  /** Informs the UI of text it is about to send so echoed input can be deduplicated. */
  onExpectInput?: (text: string | null) => void;
  /** Runs when a compaction or `/switch-model` turn settles (in `finally`). */
  onCompactEnd?: (elapsedMs: number) => void;
  /** Runs when `/clear` resets the conversation so the UI can reset its renderer state. */
  onReset?: () => void;
}

interface UnstartedSnapshot {
  pending: PendingSession | null;
  pinAfterCreate: ThinkingLevelName | null;
}

/** Classifies a failed API call into UI-neutral error info. */
export function describeInteractiveError(err: unknown): InteractiveErrorInfo {
  return {
    message: err instanceof Error ? err.message : String(err),
    serverTooOld: err instanceof ApiError && err.code === "task_in_progress",
  };
}

export class InteractiveSession {
  readonly client: ServerClient;
  readonly projectId: string;
  readonly agentId: string;
  readonly rawProjectId: string | undefined;
  readonly rawAgentId: string | undefined;
  readonly models: ModelsResponse | undefined;
  readonly projectDefault: ModelTarget | null | undefined;
  readonly banner: InteractiveBannerInfo;

  private currentSession: SessionInfo | null;
  private currentPending: PendingSession | null;
  /**
   * Thinking level the Session created at the first message still has to be pinned to: kept
   * when that pin failed, for the next message to retry without creating a second Session.
   */
  private pinAfterCreate: ThinkingLevelName | null = null;
  private currentView: SessionView | null = null;
  private isResumable: boolean;
  private kept: string | null = null;
  private readonly activeComposerModes = new Set<string>();
  /** Set while a turn or external run is followed; triggers `/abort` at most once per run. */
  private activeAbort: (() => boolean) | null = null;

  constructor(
    bootstrap: InteractiveBootstrap,
    private readonly t: Messages,
    private readonly hooks: InteractiveSessionHooks,
  ) {
    this.client = bootstrap.client;
    this.projectId = bootstrap.projectId;
    this.agentId = bootstrap.agentId;
    this.rawProjectId = bootstrap.rawProjectId;
    this.rawAgentId = bootstrap.rawAgentId;
    this.models = bootstrap.models;
    this.projectDefault = bootstrap.projectDefault;
    this.banner = bootstrap.banner;
    this.currentSession = bootstrap.session;
    this.currentPending = bootstrap.pending;
    this.isResumable = bootstrap.resumed;
  }

  get session(): SessionInfo | null {
    return this.currentSession;
  }

  get pending(): PendingSession | null {
    return this.currentPending;
  }

  get view(): SessionView | null {
    return this.currentView;
  }

  get resumable(): boolean {
    return this.isResumable;
  }

  get busy(): boolean {
    return this.currentView?.busy === true;
  }

  get acceptsSteering(): boolean {
    return this.currentView?.acceptsSteering === true;
  }

  get keptMessage(): string | null {
    return this.kept;
  }

  get composerModes(): ReadonlySet<string> {
    return this.activeComposerModes;
  }

  /** Consumes and returns the retained failed/refused first message, if any. */
  consumeKeptMessage(): string | null {
    const message = this.kept;
    this.kept = null;
    return message;
  }

  /** Model the conversation is on, or will be created on, as `/switch-model` labels it. */
  modelLabel(): string {
    if (this.currentSession !== null) {
      return formatModelLabel(this.currentSession.provider, this.currentSession.modelId);
    }
    if (this.currentPending?.modelId !== undefined) {
      return formatModelLabel(this.currentPending.provider ?? "", this.currentPending.modelId);
    }
    return this.projectDefault
      ? formatModelLabel(this.projectDefault.provider, this.projectDefault.modelId)
      : formatNoModelLabel(this.projectDefault, this.t);
  }

  /** Thinking level the conversation is pinned to, or the localized configured-default label. */
  thinkingLevelLabel(): string {
    return (
      (this.currentSession !== null
        ? this.currentSession.thinkingLevel
        : this.currentPending?.thinkingLevel) ?? this.t.chatThinkingConfigured()
    );
  }

  /**
   * Thinking levels of the model the conversation is on (or will be created on), read from
   * `GET /models` now; undefined where the server reports none (an older server).
   */
  async modelThinking(): Promise<ModelThinkingFacts | undefined> {
    const listed = await projectModels(
      this.client,
      this.currentSession?.projectId ?? this.projectId,
    );
    const ref =
      this.currentSession !== null
        ? { provider: this.currentSession.provider, modelId: this.currentSession.modelId }
        : this.currentPending?.modelId !== undefined
          ? { provider: this.currentPending.provider ?? "", modelId: this.currentPending.modelId }
          : listed?.defaultModel;
    if (listed === undefined || ref === undefined) return undefined;
    return listed.models.find((m) => m.provider === ref.provider && m.modelId === ref.modelId)
      ?.thinking;
  }

  /** Copy-pastable resume command for `sessionId` (defaults to `penguin chat`). */
  resumeCommandFor(sessionId: string, command?: string): string {
    return formatResumeCommand(sessionId, {
      ...(this.rawProjectId ? { projectId: this.rawProjectId } : {}),
      ...(this.rawAgentId ? { agentId: this.rawAgentId } : {}),
      ...(command ? { command } : {}),
    });
  }

  /** Resume command for the active Session if it has resumable history, else null. */
  resumeHintCommand(command?: string): string | null {
    if (!this.isResumable || this.currentSession === null) return null;
    return this.resumeCommandFor(this.currentSession.sessionId, command);
  }

  /**
   * Subscribes to the resumed Session and returns its `SessionJoin` (history + running status)
   * without calling `start()` yet, so the caller can render history first and then call
   * `startView()`.
   */
  async attachResumed(): Promise<SessionJoin> {
    const current = this.live();
    const { view, joined } = await SessionView.join(this.viewOptions(current.sessionId));
    this.currentView = view;
    return joined;
  }

  /** Starts streaming any joined run and following subsequent runs on the attached view. */
  startView(): void {
    this.currentView?.start();
  }

  /** Ensures the view is attached to `current`, replacing any previous subscription. */
  async ensureView(current: SessionInfo): Promise<SessionView> {
    if (this.currentView !== null && this.currentView.sessionId === current.sessionId) {
      return this.currentView;
    }
    this.currentView?.close();
    this.currentView = null;
    const { view: joined } = await SessionView.join(this.viewOptions(current.sessionId));
    joined.start();
    this.currentView = joined;
    return joined;
  }

  /** Closes the SSE subscription; any run under way continues on the server. */
  detach(): void {
    this.currentView?.close();
    this.currentView = null;
  }

  /**
   * Triggers `POST /abort` for the active turn at most once. Returns `true` when an abort was
   * dispatched, `false` when no turn is active or abort was already requested for this turn.
   */
  abortActiveTurn(): boolean {
    if (this.activeAbort === null) return false;
    return this.activeAbort();
  }

  /**
   * Follows a run this surface did not start (still under way on `--resume`, or started by
   * another surface) until it ends or `closing` resolves.
   */
  async followCurrentRun(closing: Promise<void>): Promise<void> {
    const current = this.currentView;
    if (current === null) return;
    await this.asTurn(current, () => this.runEnds(current, current.runsEnded, closing));
  }

  /**
   * Sends a message to the live Session via `POST /tasks` using either `steerIfBusy` (default)
   * or `queueIfBusy`. Suitable both for idle turns (inside `runTurn`) and mid-run steering or
   * queueing (outside `runTurn`).
   */
  async postMessage(
    text: string,
    opts: { promptHooks?: string[]; busyMode?: BusySendMode } = {},
  ): Promise<TaskCreateResponse> {
    const busyField =
      opts.busyMode === "queue" ? { queueIfBusy: true as const } : { steerIfBusy: true as const };
    const promptHooks = opts.promptHooks ?? [];
    this.hooks.onExpectInput?.(text);
    try {
      const response = await this.client.request<TaskCreateResponse>(
        "POST",
        `/api/sessions/${this.live().sessionId}/tasks`,
        {
          input: [{ type: "text", text }],
          ...busyField,
          ...(promptHooks.length ? { promptHooks } : {}),
        },
      );
      if (response.steered === true) {
        this.hooks.onExpectInput?.(null);
      }
      return response;
    } catch (err) {
      this.hooks.onExpectInput?.(null);
      throw err;
    }
  }

  /** Evaluates `/thinking` or `/thinking <level>` against the pending or active Session. */
  async applyThinkingCommand(parsed: ThinkingCommandResult): Promise<ThinkingOutcome> {
    if (!parsed.ok) return { kind: "invalid", value: parsed.value };
    if (parsed.level === null) {
      const thinking = await this.modelThinking();
      const label = this.thinkingLevelLabel();
      return {
        kind: "current",
        label,
        ...resolveThinkingModelDetails(thinking, label, this.t),
      };
    }
    if (this.currentSession === null) {
      if (this.currentPending !== null) this.currentPending.thinkingLevel = parsed.level;
      const thinking = await this.modelThinking();
      return {
        kind: "held",
        level: parsed.level,
        ...resolveThinkingModelDetails(thinking, parsed.level, this.t),
      };
    }
    try {
      await pinThinkingLevel(this.client, this.currentSession.sessionId, parsed.level);
      this.currentSession = { ...this.currentSession, thinkingLevel: parsed.level };
      this.pinAfterCreate = null;
    } catch (err) {
      return { kind: "error", message: err instanceof Error ? err.message : String(err) };
    }
    const thinking = await this.modelThinking();
    return {
      kind: "pinned",
      level: parsed.level,
      ...resolveThinkingModelDetails(thinking, parsed.level, this.t),
    };
  }

  /**
   * Evaluates `/switch-model` locally when it needs no server turn (usage error, bare status,
   * or holding a model before the first message), or signals `needs_turn` for an active Session.
   */
  prepareSwitchModelCommand(parsed: SwitchModelCommandResult): SwitchModelCommandOutcome {
    if (!parsed.ok) return { kind: "usage_error" };
    if (parsed.target === null) return { kind: "current", label: this.modelLabel() };
    if (this.currentSession === null) {
      if (this.currentPending !== null) {
        this.currentPending.provider = parsed.target.provider;
        this.currentPending.modelId = parsed.target.modelId;
      }
      const readinessNotice = checkModelReadinessNotice(
        this.models,
        parsed.target,
        this.projectId,
        this.client,
        this.t,
      );
      return {
        kind: "held",
        label: formatModelLabel(parsed.target.provider, parsed.target.modelId),
        readinessNotice,
      };
    }
    return { kind: "needs_turn", target: parsed.target };
  }

  /**
   * Switches the active Session's model in place (`POST /switch-model`). Handles both 200 inline
   * responses (including rebuilt session ids) and 202 streamed compactions, plus localized 409
   * refusals.
   */
  async switchModel(target: ModelTarget, closing: Promise<void>): Promise<SwitchModelOutcome> {
    const previous = this.live();
    const startedAt = Date.now();
    let streamed: boolean;
    let switched: SessionInfo | undefined;
    try {
      streamed = await this.runTurn(
        () =>
          this.client.request("POST", `/api/sessions/${previous.sessionId}/switch-model`, target),
        closing,
        {
          // 200 SessionResponse vs 202 TaskCreateResponse: only the former carries `session`.
          inline: (response) => {
            switched = (response as { session?: SessionInfo } | null)?.session;
            return switched !== undefined;
          },
        },
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const line = switchModelRefusal(err, target, previous.projectId, this.t);
        if (line !== null) return { kind: "refused", message: line };
      }
      throw err;
    } finally {
      this.hooks.onCompactEnd?.(Date.now() - startedAt);
    }
    if (streamed) this.isResumable = true;
    const now = switched ?? (await getSessionInfo(this.client, previous.sessionId));
    this.currentSession = now;
    // Rebuilt under a new id: follow that Session from here.
    if (now.sessionId !== previous.sessionId) await this.ensureView(now);
    const changed = now.provider !== previous.provider || now.modelId !== previous.modelId;
    return {
      kind: "switched",
      previousLabel: formatModelLabel(previous.provider, previous.modelId),
      currentLabel: formatModelLabel(now.provider, now.modelId),
      changed,
      streamed,
    };
  }

  /** Runs proactive context compaction (`POST /compact`) on the active Session. */
  async compact(closing: Promise<void>): Promise<CompactOutcome> {
    const startedAt = Date.now();
    const sessionId = this.live().sessionId;
    try {
      await this.runTurn(
        () => this.client.request("POST", `/api/sessions/${sessionId}/compact`),
        closing,
      );
      this.isResumable = true;
      return { kind: "compacted" };
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        return { kind: "nothing" };
      }
      throw err;
    } finally {
      this.hooks.onCompactEnd?.(Date.now() - startedAt);
    }
  }

  /**
   * Starts a fresh lazy conversation carrying the current Session's Workspace, model, approval
   * mode and latest thinking pin. Leaves the old Session intact on the server.
   */
  clearConversation(command?: string): ClearOutcome {
    const previous = this.live();
    this.activeComposerModes.clear();
    const level = previous.thinkingLevel ?? this.pinAfterCreate ?? undefined;
    const resumeCommand = this.isResumable
      ? this.resumeCommandFor(previous.sessionId, command)
      : null;
    this.currentPending = {
      workspace: previous.workspace,
      modelId: previous.modelId,
      provider: previous.provider,
      approvalMode: previous.approvalMode,
      ...(level !== undefined ? { thinkingLevel: level } : {}),
    };
    this.currentSession = null;
    this.pinAfterCreate = null;
    this.currentView?.close();
    this.currentView = null;
    this.isResumable = false;
    this.hooks.onReset?.();
    return { kind: "cleared", previousSessionId: previous.sessionId, resumeCommand };
  }

  /** Resolves an installed plugin composer-mode slash command against the active project/agent. */
  async resolveComposerModeInput(text: string): Promise<ComposerModeResolution> {
    return resolveComposerMode(
      this.client,
      this.currentSession?.projectId ?? this.projectId,
      this.currentSession?.agentId ?? this.agentId,
      text,
      this.activeComposerModes,
    );
  }

  /**
   * Executes one ordinary message turn with lazy Session creation, retry retention on creation
   * failure, and 4xx first-message rollback.
   */
  async executeMessageTurn(
    text: string,
    closing: Promise<void>,
    opts: { busyMode?: BusySendMode; onPostResult?: (res: TaskCreateResponse) => void } = {},
  ): Promise<TurnOutcome> {
    return this.executeFirstMessageLifecycle(text, async () => {
      await this.runTurn(async () => {
        const response = await this.postMessage(text, {
          promptHooks: [...this.activeComposerModes],
          ...(opts.busyMode ? { busyMode: opts.busyMode } : {}),
        });
        opts.onPostResult?.(response);
        return response;
      }, closing);
    });
  }

  /**
   * Executes one `/goal` turn with lazy Session creation, retry retention on creation failure,
   * and 4xx first-message rollback (retaining `rawCommandText` so retry re-runs `/goal …`).
   */
  async executeGoalTurn(
    objective: string,
    budget: number,
    rawCommandText: string,
    closing: Promise<void>,
  ): Promise<TurnOutcome> {
    return this.executeFirstMessageLifecycle(rawCommandText, async () => {
      const current = this.live();
      this.hooks.onExpectInput?.(objective);
      try {
        await this.runTurn(
          () =>
            this.client.request("POST", `/api/sessions/${current.sessionId}/tasks`, {
              input: [{ type: "text", text: objective }],
              goal: { budget },
            }),
          closing,
          { goal: true },
        );
      } catch (err) {
        this.hooks.onExpectInput?.(null);
        throw err;
      }
    });
  }

  /**
   * Creates the Session at the first message using `pending` and pins any held thinking level.
   * If creating succeeds and pinning fails, the Session is kept and a retry only re-attempts the
   * pin.
   */
  async ensureSession(): Promise<SessionInfo> {
    let current = this.currentSession;
    if (current === null) {
      const held: PendingSession = this.currentPending ?? { workspace: process.cwd() };
      current = await createServerSession(this.client, {
        projectId: this.projectId,
        agentId: this.agentId,
        workspace: held.workspace,
        ...(held.modelId !== undefined ? { modelId: held.modelId, provider: held.provider } : {}),
        ...(held.approvalMode !== undefined ? { approvalMode: held.approvalMode } : {}),
      });
      this.currentSession = current;
      this.currentPending = null;
      this.pinAfterCreate = held.thinkingLevel ?? null;
    }
    if (this.pinAfterCreate !== null) {
      const level = this.pinAfterCreate;
      await pinThinkingLevel(this.client, current.sessionId, level);
      current = { ...current, thinkingLevel: level };
      this.currentSession = current;
      this.pinAfterCreate = null;
    }
    return current;
  }

  /**
   * Shared lifecycle for turns that may lazily create the Session: captures unstarted settings,
   * creates/pins the Session (retaining `keptText` on failure), executes the turn, and rolls
   * back an unstarted Session on a 4xx server refusal so no empty conversation is left behind.
   */
  private async executeFirstMessageLifecycle(
    keptText: string,
    run: () => Promise<void>,
  ): Promise<TurnOutcome> {
    const unstarted: UnstartedSnapshot | null =
      this.currentSession === null
        ? { pending: this.currentPending, pinAfterCreate: this.pinAfterCreate }
        : null;

    if (this.currentSession === null || this.pinAfterCreate !== null) {
      try {
        await this.ensureSession();
      } catch (err) {
        this.kept = keptText;
        return { status: "session_create_failed", error: err, messageKept: true };
      }
    }

    this.isResumable = true;
    try {
      await run();
      return { status: "completed" };
    } catch (err) {
      // The server refused the first message of the Session this message just created (no goal
      // plugin, no model credential): delete it so no empty conversation remains in any sidebar,
      // and retain the message for retry. A network error or 5xx keeps the Session.
      if (
        unstarted !== null &&
        this.currentSession !== null &&
        err instanceof ApiError &&
        err.status >= 400 &&
        err.status < 500
      ) {
        const refused = this.currentSession.sessionId;
        this.currentView?.close();
        this.currentView = null;
        await this.client.request("DELETE", `/api/sessions/${refused}`).catch(() => undefined);
        this.currentSession = null;
        this.currentPending = unstarted.pending;
        this.pinAfterCreate = unstarted.pinAfterCreate;
        this.isResumable = false;
        this.kept = keptText;
        return { status: "failed", error: err, messageKept: true };
      }
      return { status: "failed", error: err, messageKept: false };
    }
  }

  private live(): SessionInfo {
    if (this.currentSession === null) throw new Error("penguin chat: no Session yet");
    return this.currentSession;
  }

  private viewOptions(sessionId: string): SessionViewOptions {
    return {
      client: this.client,
      sessionId,
      t: this.t,
      renderer: this.hooks.renderer,
      approvalPrompt: this.hooks.approvalPrompt,
      out: this.hooks.out,
      onBusy: this.hooks.onBusy,
    };
  }

  private async asTurn<T>(current: SessionView, body: () => Promise<T>): Promise<T> {
    let aborted = false;
    this.activeAbort = () => {
      if (aborted) return false;
      aborted = true;
      this.activeAbort = null;
      void abortSessionTurn(this.client, current.sessionId);
      return true;
    };
    try {
      return await body();
    } finally {
      this.activeAbort = null;
    }
  }

  private runEnds(current: SessionView, after: number, closing: Promise<void>): Promise<void> {
    return Promise.race([current.untilIdle(after), closing]);
  }

  private async runTurn(
    post: () => Promise<unknown>,
    closing: Promise<void>,
    watch: { goal?: boolean; inline?: (response: unknown) => boolean } = {},
  ): Promise<boolean> {
    const current = await this.ensureView(this.live());
    return this.asTurn(current, async () => {
      const after = current.runsEnded;
      current.expectGoal(watch.goal === true);
      let response: unknown;
      try {
        response = await post();
      } catch (err) {
        current.expectGoal(false);
        throw err;
      }
      if (watch.inline?.(response)) {
        current.expectGoal(false);
        return false;
      }
      await this.runEnds(current, after, closing);
      return true;
    });
  }
}
