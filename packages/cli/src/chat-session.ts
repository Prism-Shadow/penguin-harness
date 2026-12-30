/**
 * The conversation behind `penguin chat`, apart from the screen it is shown on: the Session it
 * is on, what a line sent does (a command, a message, a goal), and the runs followed for it. The
 * keys, the drafts and the drawing are the screen's (commands/chat.ts).
 *
 * Once the chat has a Session it holds one subscription to it (session-view.ts), and every run
 * is shown through it, whoever started it. A message is one POST /tasks with `steerIfBusy` — a
 * new Task when idle, steering when a run is under way, the server deciding.
 *
 * A new chat creates its Session at the first message, never before: opening the chat and
 * leaving it writes nothing on the server (no Session row, no Trace, no sidebar entry).
 * `/thinking` and `/switch-model` typed before then change what it is created with (a model held
 * that cannot run gets the same line as the opening one), `/compact` and `/clear` say there is no
 * conversation yet. When creating it fails, the message is kept: the next Enter sends it again.
 * So it is when the server refuses that first message (a 4xx: no goal plugin, no model
 * credential), and the Session just created for it is deleted — it never ran, and left behind it
 * would be an empty conversation in every Web sidebar.
 */
import type { ThinkingLevelName } from "@prismshadow/penguin-core";
import type { ModelsResponse, TaskCreateResponse } from "@prismshadow/penguin-server/api";
import type { Messages, ServerClient, SessionInfo } from "@prismshadow/penguin-server/cli";
import {
  ApiError,
  listAgentSessions,
  resolveAgentId,
  resolveProjectId,
  resolveSessionRef,
} from "@prismshadow/penguin-server/cli";
import { composerModeCommand } from "./composer-mode-command.js";
import { parseGoalCommand } from "./goal-command.js";
import { modelReadiness, modelReadinessNotice } from "./model-readiness.js";
import { dim, type StreamRenderer } from "./render.js";
import {
  callerSessionContext,
  createServerSession,
  getSessionInfo,
  pinThinkingLevel,
  projectModels,
  resolveWorkspace,
} from "./server-session.js";
import type { ApprovalPrompt, RunOutput } from "./server-task.js";
import { SessionView, type SessionJoin, type SessionViewOptions } from "./session-view.js";
import {
  formatModelLabel,
  parseSwitchModelCommand,
  switchModelRefusal,
  type ModelTarget,
} from "./switch-model-command.js";
import {
  appliedOnModel,
  parseThinkingCommand,
  thinkingChoices,
  type ModelThinkingFacts,
} from "./thinking-command.js";

/** The screen a conversation is shown on. */
export interface ChatScreen {
  /** Where the lines of the chat itself go: answers to commands, errors. */
  out: { write(text: string): unknown };
  /** What runs are drawn with. */
  renderer: () => RunOutput &
    Pick<StreamRenderer, "expectInput" | "printSubmissionResult" | "endCompact">;
  /** Asks an approval a followed run waits on. */
  approvalPrompt: ApprovalPrompt;
  /** The Session left idle, whoever started the run, before anything of it is drawn. */
  onBusy: () => void;
  /** A line sent, or a run started elsewhere, has the chat until `turnEnded`. */
  turnBegan: () => void;
  turnEnded: (failed: boolean) => void;
  /** `/clear`: the next run belongs to another Session. */
  cleared: () => void;
  /**
   * A message or command whose request failed. A screen without it gets `kept`, and that only
   * where the first message found no Session.
   */
  unsent?: (text: string) => void;
  /** See SessionViewOptions. */
  whileIdle?: boolean;
}

/** The chat's flags, as far as they say which Session it is on or what a new one is created with. */
export interface ChatSessionOptions {
  client: ServerClient;
  t: Messages;
  screen: ChatScreen;
  projectId?: string;
  agentId?: string;
  /** A Session's id or a fragment of it; `true` is the agent's most recent. */
  resume?: string | true;
  /** The terminal UI is the screen: the command that comes back to the Session says so. */
  tui?: boolean;
  workspace?: string;
  modelId?: string;
  provider?: string;
  approvalMode?: string;
  thinkingLevel?: ThinkingLevelName;
}

/**
 * What a new chat's Session is created with at the first message: the flags, the calling
 * Session's values inside an agent, and what `/thinking` and `/switch-model` changed since.
 * No model is the Project's default; no level, the agent's configured one.
 */
interface PendingSession {
  workspace: string;
  modelId?: string;
  provider?: string;
  approvalMode?: string;
  thinkingLevel?: ThinkingLevelName;
}

export class ChatSession {
  /** Null until the first message of a new chat. */
  session: SessionInfo | null = null;
  /**
   * A message that was not sent because its Session could not be created: the screen offers it
   * again.
   */
  kept: string | null = null;
  readonly projectId: string;
  /** What the Session is created with, while there is none. */
  private pending: PendingSession = { workspace: "" };
  /**
   * A level the Session created at the first message still has to be pinned to: kept when
   * that pin failed, for the next message to retry.
   */
  private pinAfterCreate: ThinkingLevelName | null = null;
  /** The Project's models as a new chat found them; undefined where they could not be read. */
  private models: ModelsResponse | undefined;
  private readonly composerModes = new Set<string>();
  /**
   * The view of the Session the chat is on: joined when there is a Session — at once on
   * --resume, at the first message otherwise — and replaced when the chat moves to another.
   */
  private view: SessionView | null = null;
  /** Set while a run is followed; posts /abort exactly once per run. */
  private abortTurn: (() => void) | null = null;
  /** Whether this Session already has (or gained) history worth a resume hint. */
  private resumable = false;
  /** Settles when the screen closes: `/exit` typed while a run is followed leaves it running. */
  private markLeft: () => void = () => {};
  private readonly left = new Promise<void>((resolve) => {
    this.markLeft = resolve;
  });
  private readonly client: ServerClient;
  private readonly t: Messages;
  private readonly screen: ChatScreen;
  private readonly newAgentId: string;

  private constructor(private readonly opts: ChatSessionOptions) {
    this.client = opts.client;
    this.t = opts.t;
    this.screen = opts.screen;
    this.projectId = resolveProjectId(opts.projectId);
    this.newAgentId = resolveAgentId(opts.agentId);
  }

  /** Finds the Session to resume, or what a new one will be; null when there is none to resume. */
  static async open(opts: ChatSessionOptions): Promise<ChatSession | null> {
    const chat = new ChatSession(opts);
    if (opts.resume === undefined) await chat.prepare();
    else if (!(await chat.find(opts.resume))) return null;
    return chat;
  }

  /** --resume reuses an existing Session (its own workspace and model). */
  private async find(ref: string | true): Promise<boolean> {
    const { client, projectId, opts } = this;
    const sessionId =
      typeof ref === "string"
        ? await resolveSessionRef(client, projectId, ref, this.t)
        : // The agent's most recently active Session (the list leads with it).
          (await listAgentSessions(client, projectId, this.newAgentId))[0]?.sessionId;
    if (!sessionId) return false;
    let resumed = await getSessionInfo(client, sessionId);
    if (opts.approvalMode !== undefined) {
      await client.request("PATCH", `/api/sessions/${resumed.sessionId}`, {
        approvalMode: opts.approvalMode,
      });
    }
    // The thinking level is pinned on the Session (PATCH) and core applies it from the
    // next LLM request — the soft-limited parameter: a mid-context change is allowed,
    // and the /thinking reply advises compacting first since it costs the provider's
    // cached context. `--thinking` under `--resume` pins the existing Session the same
    // way; `/thinking <level>` re-pins.
    if (opts.thinkingLevel) {
      await pinThinkingLevel(client, resumed.sessionId, opts.thinkingLevel);
      resumed = { ...resumed, thinkingLevel: opts.thinkingLevel };
    }
    this.session = resumed;
    this.resumable = true;
    return true;
  }

  private async prepare(): Promise<void> {
    const { opts } = this;
    // Inside a harness agent, unspecified fields default to the CALLING session's
    // values — the run_subagent inheritance, applied to the CLI surface. Per field:
    // explicit flag > caller value > the plain fallback. `--thinking` (with no flag, the
    // caller's level) pins the Session once created (sticky server-side: it rides every
    // later request of this Session; a subagent it spawns inherits the level its
    // parent's context opened with, not the pin — run_subagent's own argument sets a
    // child's level).
    const caller = await callerSessionContext(this.client, this.t);
    const thinking = opts.thinkingLevel ?? caller?.thinkingLevel;
    this.pending = {
      workspace: resolveWorkspace(opts.workspace, caller?.workspace),
      ...(opts.modelId
        ? { modelId: opts.modelId, provider: opts.provider }
        : caller
          ? { modelId: caller.modelId, provider: caller.provider }
          : {}),
      ...(opts.approvalMode !== undefined
        ? { approvalMode: opts.approvalMode }
        : caller
          ? { approvalMode: caller.approvalMode }
          : {}),
      ...(thinking ? { thinkingLevel: thinking } : {}),
    };
    // A chat that names no model gets the Project's default — read, not created, for the banner
    // and a bare /switch-model.
    this.models = await projectModels(this.client, this.projectId);
  }

  get agentId(): string {
    return this.session?.agentId ?? this.newAgentId;
  }

  get workspace(): string {
    return this.session?.workspace ?? this.pending.workspace;
  }

  /** The model the conversation is on or will be created on, or what stands for the default. */
  get modelId(): string {
    return this.modelRef()?.modelId ?? this.noModelLabel();
  }

  /**
   * Why the model the Session will be created on cannot run (no default, not configured, no API
   * key), with the commands that fix it: said before a message is typed. The server refuses the
   * first message the same way either way.
   */
  get readinessNotice(): string | null {
    const { client, models, pending } = this;
    if (this.session !== null || models === undefined) return null;
    return modelReadinessNotice(
      modelReadiness(
        models,
        pending.modelId !== undefined
          ? { provider: pending.provider ?? "", modelId: pending.modelId }
          : undefined,
      ),
      this.projectId,
      this.t,
      client.conn.loopback ? undefined : client.conn.baseUrl,
    );
  }

  /** A run is under way, as far as the view has followed it. */
  get busy(): boolean {
    return this.view?.busy === true;
  }

  get acceptsSteering(): boolean {
    return this.view?.acceptsSteering === true;
  }

  /** The server stayed away longer than a moment. */
  get away(): boolean {
    return this.view?.away === true;
  }

  /**
   * The copy-pastable command that comes back to this Session, or null while it has no history.
   * It includes this run's Project / Agent options, so it works as-is.
   */
  get resumeHint(): string | null {
    if (!this.resumable || this.session === null) return null;
    const { projectId, agentId, tui } = this.opts;
    return dim(
      this.t.resumeHint(
        `penguin chat${tui ? " --tui" : ""} --resume ${this.session.sessionId}` +
          (projectId ? ` --project-id ${projectId}` : "") +
          (agentId ? ` --agent-id ${agentId}` : ""),
      ),
    );
  }

  /** Joins the resumed Session: the caller prints its history, then calls start(). */
  async join(): Promise<SessionJoin> {
    const { view, joined } = await SessionView.join(this.viewOptions(this.live().sessionId));
    this.view = view;
    return joined;
  }

  /** Draws the run under way at the join, if any, and follows the Session from there. */
  start(): void {
    this.view?.start();
  }

  /** What a line typed at the prompt does; settles once the run it started has ended. */
  async submit(text: string): Promise<void> {
    if (await this.command(text)) return;
    const first = this.session === null;
    let message = text;
    await this.turn(async () => {
      try {
        if (text === "/compact") {
          await this.compact();
          return true;
        }
        if (isCommand(text, "/switch-model")) {
          const parsed = parseSwitchModelCommand(text);
          if (parsed.ok && parsed.target !== null) await this.switchModel(parsed.target);
          return true;
        }
        if (isCommand(text, "/goal") || text.startsWith("/goal:")) return await this.goal(text);
        const mode = await composerModeCommand(
          this.client,
          this.session?.projectId ?? this.projectId,
          this.agentId,
          text,
        );
        if (mode) {
          const enabled = mode.body.length > 0 || !this.composerModes.has(mode.name);
          if (enabled) this.composerModes.add(mode.name);
          else this.composerModes.delete(mode.name);
          this.say(this.t.composerModeState(mode.command, enabled));
          if (!mode.body) return true;
          message = mode.body;
        }
        if ((await this.sessionFor(message)) === null) return false;
        this.resumable = true;
        await this.runTurn(() => this.postMessage(message, [...this.composerModes]));
        return true;
      } catch (err) {
        // The server refused the first message of the Session this message just created (no
        // goal plugin, no model credential): that Session never ran and never will, and left
        // on the server it is an empty conversation in every Web sidebar. It goes, and the
        // message is kept for the next one, the way a failed create keeps it. A network error
        // or a 5xx keeps the Session: the request may have reached it, and a resend goes there.
        const refused = err instanceof ApiError && err.status >= 400 && err.status < 500;
        if (!first || this.session === null || !refused) {
          this.screen.unsent?.(message);
          throw err;
        }
        this.writeError(err);
        await this.discard(this.session);
        this.keep(message);
        return false;
      }
    });
  }

  /** Follows a run this chat did not start: under way when it resumed, or another surface's. */
  async follow(): Promise<void> {
    const current = this.view;
    if (current === null) return;
    await this.turn(async () => {
      await this.asTurn(current, () => this.runEnds(current, current.runsEnded));
      return true;
    });
  }

  /** Typed while a run is followed: sent the same way as at the prompt, never awaited by it. */
  steer(text: string): void {
    this.postMessage(text).catch((err: unknown) => {
      for (const line of this.errorLines(err)) this.screen.renderer().printSubmissionResult(line);
      this.screen.unsent?.(text);
    });
  }

  /** Aborts the run that is followed; false when there is none or it was aborted already. */
  abort(): boolean {
    if (this.abortTurn === null) return false;
    this.abortTurn();
    this.abortTurn = null;
    return true;
  }

  /** Stops waiting for the run that is followed, which goes on on the server. */
  leave(): void {
    this.markLeft();
  }

  /** Only the subscription ends: a run under way goes on on the server. */
  close(): void {
    this.view?.close();
    this.view = null;
  }

  private say(line: string): void {
    this.screen.out.write(`${line}\n`);
  }

  /**
   * The lines for a request that failed. A message refused as `task_in_progress` met a
   * server that ignores `steerIfBusy`: an older one, which is worth upgrading.
   */
  private errorLines(err: unknown): string[] {
    return [
      this.t.error(errorText(err)),
      ...(err instanceof ApiError && err.code === "task_in_progress"
        ? [dim(this.t.chatServerTooOld())]
        : []),
    ];
  }

  private writeError(err: unknown): void {
    this.say(`\n${this.errorLines(err).join("\n")}`);
  }

  /** The conversation's Session, where one must exist: a turn, a steer, a switch. */
  private live(): SessionInfo {
    if (this.session === null) throw new Error("penguin chat: no Session yet");
    return this.session;
  }

  /** The model the conversation is on or will be created on; undefined where no one names it. */
  private modelRef(): ModelTarget | undefined {
    if (this.session !== null) return this.session;
    const { modelId, provider } = this.pending;
    return modelId !== undefined
      ? { provider: provider ?? "", modelId }
      : this.models?.defaultModel;
  }

  /** What stands for the Project's default when it is not a model: none, or unread. */
  private noModelLabel(): string {
    return this.models !== undefined
      ? this.t.chatNoDefaultModel()
      : this.t.chatProjectDefaultModel();
  }

  /**
   * The instant commands: no Task runs. Typed mid-run they are steering text. Before the first
   * message they change what the Session is created with. False for a line that takes a turn.
   */
  private async command(text: string): Promise<boolean> {
    const { t } = this;
    if (isCommand(text, "/thinking")) {
      await this.thinking(text);
      return true;
    }
    if (isCommand(text, "/switch-model")) {
      const parsed = parseSwitchModelCommand(text);
      if (!parsed.ok) {
        this.say(t.error(t.switchModelUsage()));
      } else if (parsed.target === null) {
        const ref = this.modelRef();
        this.say(
          t.switchModelCurrent(
            ref ? formatModelLabel(ref.provider, ref.modelId) : this.noModelLabel(),
          ),
        );
      } else if (this.session === null) {
        // Nothing to switch yet: the Session created at the first message runs on it, and
        // the server checks it then.
        const { provider, modelId } = parsed.target;
        Object.assign(this.pending, { provider, modelId });
        this.say(t.switchModelHeld(formatModelLabel(provider, modelId)));
        // The model held is checked as the opening one was.
        const notice = this.readinessNotice;
        if (notice !== null) this.say(notice);
      } else {
        return false;
      }
      return true;
    }
    if ((text === "/compact" || text === "/clear") && this.session === null) {
      this.say(t.chatNoConversation());
      return true;
    }
    if (text !== "/clear") return false;
    this.clear(this.live());
    return true;
  }

  private async thinking(text: string): Promise<void> {
    const { t } = this;
    const parsed = parseThinkingCommand(text);
    if (!parsed.ok) {
      this.say(t.error(t.thinkingInvalid(parsed.value)));
      return;
    }
    const { level } = parsed;
    if (level === null) {
      const facts = await this.modelThinking();
      const current = (this.session ?? this.pending).thinkingLevel ?? t.chatThinkingConfigured();
      const choices = thinkingChoices(facts);
      this.sayLevel(
        choices !== undefined ? t.thinkingCurrent(current, choices) : t.thinkingCurrent(current),
        facts,
        current,
      );
      return;
    }
    if (this.session === null) {
      this.pending.thinkingLevel = level;
      this.sayLevel(t.thinkingHeld(level), await this.modelThinking(), level);
      return;
    }
    try {
      await pinThinkingLevel(this.client, this.session.sessionId, level);
      this.session = { ...this.session, thinkingLevel: level };
      this.pinAfterCreate = null;
      this.sayLevel(t.thinkingSet(level), await this.modelThinking(), level);
    } catch (err) {
      this.say(t.error(errorText(err)));
    }
  }

  /** `line`, and what the level applies as on the conversation's model, where it does not list it. */
  private sayLevel(line: string, facts: ModelThinkingFacts | undefined, level: string): void {
    const applied = appliedOnModel(facts, level);
    this.say(applied !== undefined ? `${line}\n${this.t.thinkingApplied(level, applied)}` : line);
  }

  /**
   * The thinking levels of the model the conversation is on (or will be created on), read
   * from GET models now; undefined where the server reports none (an older server).
   */
  private async modelThinking(): Promise<ModelThinkingFacts | undefined> {
    const listed = await projectModels(this.client, this.projectId);
    const ref =
      this.session !== null || this.pending.modelId !== undefined
        ? this.modelRef()
        : listed?.defaultModel;
    if (listed === undefined || ref === undefined) return undefined;
    return listed.models.find((m) => m.provider === ref.provider && m.modelId === ref.modelId)
      ?.thinking;
  }

  /**
   * Start over: the next message creates a brand-new blank Session on the same
   * Workspace and model, pinned to the same level (whether it came from --thinking,
   * /thinking or the calling session's context). Nothing is created now. The old
   * Session stays on the server (resumable), so its resume command is printed first.
   */
  private clear(previous: SessionInfo): void {
    this.composerModes.clear();
    const level = previous.thinkingLevel ?? this.pinAfterCreate ?? undefined;
    const hint = this.resumeHint;
    if (hint !== null) this.say(hint);
    this.pending = {
      workspace: previous.workspace,
      modelId: previous.modelId,
      provider: previous.provider,
      approvalMode: previous.approvalMode,
      ...(level !== undefined ? { thinkingLevel: level } : {}),
    };
    this.forget();
    this.screen.cleared();
    this.say(this.t.clearDone());
  }

  /** The chat has no Session again; the next message creates one from `pending`. */
  private forget(): void {
    this.close();
    this.session = null;
    this.pinAfterCreate = null;
    this.resumable = false;
  }

  private async discard(refused: SessionInfo): Promise<void> {
    this.close();
    await this.client
      .request("DELETE", `/api/sessions/${refused.sessionId}`)
      .catch(() => undefined);
    this.forget();
  }

  private keep(message: string): void {
    if (this.screen.unsent) return this.screen.unsent(message);
    this.kept = message;
    this.say(dim(this.t.chatMessageKept()));
  }

  /**
   * A message, sent as one request whatever the Session is doing (`steerIfBusy`): idle, it
   * starts a Task; running, the server hands it to the run as steering; compacting, it waits
   * in the queue for the compaction to end. The run it starts or waits behind is followed by
   * the view, so nothing here waits for it.
   */
  private async postMessage(text: string, promptHooks: string[] = []): Promise<TaskCreateResponse> {
    const { renderer } = this.screen;
    // Its echo, should it start a run, is on the screen already: the typed line.
    renderer().expectInput(text);
    try {
      const response = await this.client.request<TaskCreateResponse>(
        "POST",
        `/api/sessions/${this.live().sessionId}/tasks`,
        {
          input: [{ type: "text", text }],
          steerIfBusy: true,
          ...(promptHooks.length ? { promptHooks } : {}),
        },
      );
      if (response.steered === true) {
        renderer().expectInput(null);
        renderer().printSubmissionResult(dim(this.t.steerQueued(text)));
      } else if (response.queued === true) {
        renderer().printSubmissionResult(dim(this.t.messageQueued(text)));
      }
      return response;
    } catch (err) {
      renderer().expectInput(null);
      throw err;
    }
  }

  private viewOptions(sessionId: string): SessionViewOptions {
    const { client, t, screen } = this;
    const { renderer, approvalPrompt, out, onBusy, whileIdle } = screen;
    return { client, sessionId, t, renderer, approvalPrompt, out, onBusy, whileIdle };
  }

  /**
   * The view of `current`, joined now when the chat has none on it (a Session just created or
   * switched to) or its server was away: the run that follows is then seen from its start.
   */
  private async viewOn(current: SessionInfo): Promise<SessionView> {
    if (this.view?.sessionId === current.sessionId) {
      if (this.view.connected) return this.view;
      // A server still away says so at once; a new stream would first try for seconds.
      await getSessionInfo(this.client, current.sessionId);
    }
    this.close();
    const { view } = await SessionView.join(this.viewOptions(current.sessionId));
    view.start();
    this.view = view;
    return view;
  }

  /** Runs `body` with the screen told; false is a turn that failed and said why itself. */
  private async turn(body: () => Promise<boolean>): Promise<void> {
    this.screen.turnBegan();
    let failed = true;
    try {
      failed = !(await body());
    } catch (err) {
      this.writeError(err);
    } finally {
      this.screen.turnEnded(failed);
    }
  }

  /** Runs `body` as this chat's turn on `current`: abort() POSTs /abort, exactly once. */
  private async asTurn<T>(current: SessionView, body: () => Promise<T>): Promise<T> {
    this.abortTurn = () => {
      void this.client
        .request("POST", `/api/sessions/${current.sessionId}/abort`)
        .catch(() => undefined);
    };
    try {
      return await body();
    } finally {
      this.abortTurn = null;
    }
  }

  /**
   * Until a run ends after `after` runs had (SessionView.untilIdle) — or the screen closes:
   * `/exit` stops following and leaves the run going.
   */
  private runEnds(current: SessionView, after: number): Promise<void> {
    return Promise.race([current.untilIdle(after), this.left]);
  }

  /**
   * One request that may start a run — a message, /goal, /compact, /switch-model — then the
   * run it started, steered or queued behind, followed to its end. `inline` recognizes a
   * response that settled the request inside the POST (nothing runs for it); the result
   * says whether a run was followed.
   */
  private async runTurn(
    post: () => Promise<unknown>,
    watch: { goal?: boolean; inline?: (response: unknown) => boolean } = {},
  ): Promise<boolean> {
    const current = await this.viewOn(this.live());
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
      await this.runEnds(current, after);
      return true;
    });
  }

  /**
   * Proactive context compaction: POST /compact and render its paired events
   * from the stream; a 409 (nothing to compact / just compacted) prints one
   * line of feedback. endCompact settles the renderer's counters afterwards.
   */
  private async compact(): Promise<void> {
    const startedAt = Date.now();
    const { sessionId } = this.live();
    try {
      await this.runTurn(() => this.client.request("POST", `/api/sessions/${sessionId}/compact`));
      this.resumable = true;
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 409)) throw err;
      this.say(this.t.compactNothing());
    } finally {
      this.screen.renderer().endCompact(Date.now() - startedAt);
    }
  }

  /**
   * `/switch-model <provider> <model_id>`: POST /switch-model through runTurn. A 202
   * streams like /compact — an ordinary compaction, rendered as any compaction is (none
   * for a context just compacted) — and the Session is re-read once it ends. A 200 carries
   * the Session back: it never ran, so it switched inside the request (under a new id when
   * the server had to rebuild one that left no Trace, which the chat follows). The model
   * line prints only when the model actually changed, since a failed compaction already
   * said why it did not. A 409 prints one localized line per refusal code.
   */
  private async switchModel(target: ModelTarget): Promise<void> {
    const { client, t } = this;
    const previous = this.live();
    const startedAt = Date.now();
    let streamed: boolean;
    let switched: SessionInfo | undefined;
    try {
      streamed = await this.runTurn(
        () => client.request("POST", `/api/sessions/${previous.sessionId}/switch-model`, target),
        // 200 SessionResponse vs 202 TaskCreateResponse: only the former has `session`.
        {
          inline: (response) => {
            switched = (response as { session?: SessionInfo } | null)?.session;
            return switched !== undefined;
          },
        },
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const line = switchModelRefusal(err, target, previous.projectId, t);
        if (line !== null) {
          this.say(line);
          return;
        }
      }
      throw err;
    } finally {
      this.screen.renderer().endCompact(Date.now() - startedAt);
    }
    if (streamed) this.resumable = true;
    const now = switched ?? (await getSessionInfo(client, previous.sessionId));
    this.session = now;
    // Rebuilt under a new id: the chat follows that Session from here.
    if (now.sessionId !== previous.sessionId) await this.viewOn(now);
    if (now.provider !== previous.provider || now.modelId !== previous.modelId) {
      this.say(
        t.switchModelDone(
          formatModelLabel(previous.provider, previous.modelId),
          formatModelLabel(now.provider, now.modelId),
        ),
      );
    }
  }

  /**
   * Goal mode: one POST drives the whole loop server-side; an abort ends the
   * entire goal. A malformed one creates no Session.
   */
  private async goal(text: string): Promise<boolean> {
    const { t } = this;
    const parsed = parseGoalCommand(text);
    if (!parsed.ok) {
      this.say(
        t.error(parsed.reason === "budget" ? t.goalBudgetInvalid(parsed.value) : t.goalUsage()),
      );
      return true;
    }
    const current = await this.sessionFor(text);
    if (current === null) return false;
    this.resumable = true;
    // The goal's echo is its objective, which the typed /goal line holds.
    this.screen.renderer().expectInput(parsed.objective);
    await this.runTurn(
      () =>
        this.client.request("POST", `/api/sessions/${current.sessionId}/tasks`, {
          input: [{ type: "text", text: parsed.objective }],
          goal: { budget: parsed.budget },
        }),
      { goal: true },
    );
    return true;
  }

  /**
   * Creates the Session at the first message, with what `pending` holds — the first write
   * this chat makes — and pins the held level. Retried by the next message when either
   * step failed: a Session created whose pin failed stays this chat's, and only the pin is
   * tried again.
   */
  private async ensureSession(): Promise<SessionInfo> {
    let current = this.session;
    if (current === null) {
      const held = this.pending;
      current = await createServerSession(this.client, {
        projectId: this.projectId,
        agentId: this.newAgentId,
        workspace: held.workspace,
        ...(held.modelId !== undefined ? { modelId: held.modelId, provider: held.provider } : {}),
        ...(held.approvalMode !== undefined ? { approvalMode: held.approvalMode } : {}),
      });
      this.session = current;
      this.pinAfterCreate = held.thinkingLevel ?? null;
    }
    if (this.pinAfterCreate !== null) {
      const level = this.pinAfterCreate;
      await pinThinkingLevel(this.client, current.sessionId, level);
      current = { ...current, thinkingLevel: level };
      this.session = current;
      this.pinAfterCreate = null;
    }
    return current;
  }

  /**
   * The Session a message goes to, created now when it is the first (ensureSession), or
   * null when that failed: the error is shown and the message kept, offered again at the
   * next prompt, so a server that was down or a sign-in that lapsed costs no typed text.
   */
  private async sessionFor(message: string): Promise<SessionInfo | null> {
    try {
      return await this.ensureSession();
    } catch (err) {
      this.say(`\n${this.t.error(errorText(err))}`);
      this.keep(message);
      return null;
    }
  }
}

const isCommand = (text: string, name: string): boolean =>
  text === name || text.startsWith(`${name} `);

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
