/**
 * SubagentSessionManager —— registry and lifecycle management for background subagent sessions.
 *
 * Constructed by Environment (one per Session), injected via services to be shared by the
 * `run_subagent` and `input_subagent` tools. Registry duties are handled by the generic
 * `BackgroundRegistry` (shared with command sessions, see `../background/registry.ts`).
 * Difference from command sessions: when at capacity, **running sessions are never evicted**
 * (discarding in-progress subagent work is unacceptable) — only completed, idle ones are
 * evicted; if there's still no room, the tool rejects spawning a new one.
 * Docs: /docs/tools § "Background session caps".
 */
import type {
  ApproveFn,
  BackgroundCommandInfo,
  BackgroundSubagentInfo,
  SubagentResolver,
  SubagentRunner,
  ThinkingLevelName,
  ToolCallListing,
  ToolDetachResult,
} from "../../../interfaces/index.js";
import { BackgroundRegistry } from "../background/index.js";
import { ManagedSubagentSession } from "./session.js";

/**
 * Cap on concurrently managed background subagent sessions. This is a **spawn admission cap**,
 * not a hard limit: there's an await between the `makeRoom` check (before spawn) and `register`
 * (after the yield window ends), so parallel run_subagent calls can briefly push the registered
 * count over the cap — an already-running child session is never discarded just to hold the line.
 */
const MAX_SESSIONS = 8;

export class SubagentSessionManager {
  private readonly registry = new BackgroundRegistry<ManagedSubagentSession>({
    idPrefix: "subagent",
    maxTasks: MAX_SESSIONS,
  });
  /**
   * Live index by child Session id: EVERY spawned session, tracked from spawn — children
   * still inside a foreground collect window included, so host paths (the subagents panel)
   * can steer or abort them before any `subagent_id` exists. Dead entries drop lazily on
   * access; `subagent_id` is still allocated only at background registration.
   */
  private readonly live = new Set<ManagedSubagentSession>();
  /** Single aggregate run-state listener (the Environment's notifier); pinged on any child's run start/settle. */
  private stateListener: (() => void) | null = null;
  /** Host fallback approval sink, applied to every tracked session (see EnvironmentInterface.setSubagentApprovalFallback). */
  private approvalFallback: ApproveFn | null = null;
  /** Single registry-membership listener (see onChange); null until the Environment subscribes. */
  private changeListener: (() => void) | null = null;

  constructor() {
    this.registry.onChange(() => this.changeListener?.());
  }

  /**
   * Attaches the single listener for registry membership changes — a session promoted to
   * the background (register) or released from it (eviction, idle reap, dispose). Round
   * start/settle rides the separate run-state listener (setStateListener). Payload-free;
   * subscribers re-read `listLive()`. A later call replaces the earlier one.
   */
  onChange(listener: () => void): void {
    this.changeListener = listener;
  }

  /** Whether the manager has been disposed (the host Session has ended). */
  get isDisposed(): boolean {
    return this.registry.isDisposed;
  }

  /** Enters a freshly spawned session into the live index and wires its run-state pings into the aggregate listener. */
  track(session: ManagedSubagentSession): void {
    this.live.add(session);
    session.onStateChange(() => this.stateListener?.());
    if (this.approvalFallback) session.setFallbackApprovalSink(this.approvalFallback);
  }

  /** Attaches the host fallback approval sink, applying it to already-tracked live sessions too. */
  setApprovalFallback(approve: ApproveFn): void {
    this.approvalFallback = approve;
    for (const session of [...this.live]) {
      if (session.disposed) {
        this.dropDisposed(session);
        continue;
      }
      session.setFallbackApprovalSink(approve);
    }
  }

  /** Attaches the single aggregate run-state listener (see track). */
  setStateListener(listener: () => void): void {
    this.stateListener = listener;
  }

  /** Looks up a live session by its child Session id (foreground-window ones included); undefined when none. */
  bySessionId(sessionId: string): ManagedSubagentSession | undefined {
    let found: ManagedSubagentSession | undefined;
    for (const session of [...this.live]) {
      if (session.disposed) {
        this.dropDisposed(session);
        continue;
      }
      if (session.sessionId === sessionId) found = session;
    }
    return found;
  }

  /** All live child sessions for a host UI (see BackgroundSubagentInfo); registry handles resolve where the session was promoted. */
  listLive(): BackgroundSubagentInfo[] {
    const handles = new Map<ManagedSubagentSession, string>();
    for (const { id, task } of this.registry.list()) handles.set(task, id);
    const out: BackgroundSubagentInfo[] = [];
    const seen = new Set<string>();
    for (const session of [...this.live]) {
      if (session.disposed) {
        this.dropDisposed(session);
        continue;
      }
      if (!seen.has(session.sessionId)) {
        seen.add(session.sessionId);
        out.push({
          sessionId: session.sessionId,
          subagentId: handles.get(session) ?? null,
          running: session.running,
        });
      }
      for (const nested of session.listNestedSubagents()) {
        if (!seen.has(nested.sessionId)) {
          seen.add(nested.sessionId);
          out.push(nested);
        }
      }
    }
    return out;
  }

  /** Executing tool calls of one live child session (nested children included). */
  listToolCalls(childSessionId: string): ToolCallListing[] {
    const direct = this.bySessionId(childSessionId);
    if (direct) return direct.listToolCalls();
    for (const session of [...this.live]) {
      if (session.disposed) continue;
      if (session.listNestedSubagents().some((n) => n.sessionId === childSessionId)) {
        return session.listToolCalls(childSessionId);
      }
    }
    return [];
  }

  /** Background command processes owned by one live child session (nested children included). */
  listBackgroundCommands(childSessionId: string): BackgroundCommandInfo[] {
    const direct = this.bySessionId(childSessionId);
    if (direct) return direct.listBackgroundCommands();
    for (const session of [...this.live]) {
      if (session.disposed) continue;
      if (session.listNestedSubagents().some((n) => n.sessionId === childSessionId)) {
        return session.listBackgroundCommands(childSessionId);
      }
    }
    return [];
  }

  /** Kills one background command process of one live child session (nested children included). */
  killBackgroundCommand(childSessionId: string, processId: string): boolean {
    const direct = this.bySessionId(childSessionId);
    if (direct) return direct.killBackgroundCommand(processId);
    for (const session of [...this.live]) {
      if (session.disposed) continue;
      if (session.listNestedSubagents().some((n) => n.sessionId === childSessionId)) {
        return session.killBackgroundCommand(processId, childSessionId);
      }
    }
    return false;
  }

  /** Detaches one executing tool call of one live child session (nested children included). */
  detachToolCall(childSessionId: string, toolCallId: string): ToolDetachResult {
    const direct = this.bySessionId(childSessionId);
    if (direct) return direct.detachToolCall(toolCallId);
    for (const session of [...this.live]) {
      if (session.disposed) continue;
      if (session.listNestedSubagents().some((n) => n.sessionId === childSessionId)) {
        return session.detachToolCall(toolCallId, childSessionId);
      }
    }
    return "not_running";
  }

  /** Aborts a nested child session's current run when it is not a direct child of this manager. */
  abortNestedRun(childSessionId: string): boolean {
    for (const session of [...this.live]) {
      if (session.disposed) continue;
      if (session.abortNestedSubagentRun(childSessionId)) return true;
    }
    return false;
  }

  /** Whether there's still room for a new background session (evicting a completed, idle one if needed; never evicts a running one). */
  makeRoom(): boolean {
    return this.registry.makeRoom(false);
  }

  /**
   * Whether any managed subagent session is mid-round. Hosts use it the same way they use a
   * running background command: a child that outlives the call which launched it must keep
   * its Session's runtime entry alive, or its completion report and live messages land on an
   * object nobody holds any more.
   */
  hasRunning(): boolean {
    return this.resuming.size > 0 || this.registry.list().some(({ task }) => task.running);
  }

  /**
   * Registers a still-running session as a background session, allocating and returning a
   * real Session address: the last eight characters of its child Session id (full Session id on
   * collision), whose suffix aligns with the message origin/frontend nesting label
   * (`agent-<last 3 chars>`) for correlation.
   */
  register(session: ManagedSubagentSession, alias?: string): string {
    // A full yield window has elapsed since the pre-spawn makeRoom check, so the registry may
    // have been filled by parallel calls in the meantime: free up room once more (only evicting
    // completed, idle ones); if still no room, register anyway, tolerating a brief overshoot
    // (see MAX_SESSIONS).
    this.registry.makeRoom(false);
    return this.registry.registerAs(session, this.remember(session, alias));
  }

  /** Keep just the original identity after a foreground window has already finished. */
  remember(session: ManagedSubagentSession, alias?: string): string {
    const previous = this.registered.get(session.sessionId);
    if (previous) {
      if (session.thinkingLevel !== undefined) previous.thinkingLevel = session.thinkingLevel;
      return session.sessionId;
    }
    const short = session.sessionId.slice(-8);
    const prior = this.registered.get(short);
    const id =
      alias ?? (prior && prior.sessionId !== session.sessionId ? session.sessionId : short);
    const thinkingLevel = session.thinkingLevel;
    this.registered.set(id, {
      sessionId: session.sessionId,
      ...(session.resumeAgentId !== undefined ? { agentId: session.resumeAgentId } : {}),
      ...(thinkingLevel !== undefined ? { thinkingLevel } : {}),
    });
    return id;
  }

  /** Updates the stored thinking-level clue for any remembered child matching `sessionId`. */
  updateThinkingLevel(sessionId: string, level: ThinkingLevelName | undefined): boolean {
    const live = this.bySessionId(sessionId);
    const updated = live ? live.setThinkingLevel(level) : false;
    const inFlight = this.resuming.has(sessionId);
    if (inFlight) this.pendingPinOverrides.set(sessionId, level);
    for (const entry of this.registered.values()) {
      if (entry.sessionId === sessionId) {
        entry.thinkingLevel = level ?? "inherit";
      }
    }
    return updated || inFlight;
  }

  private readonly pendingPinOverrides = new Map<string, ThinkingLevelName | undefined>();

  /** Ever-registered index by subagent_id (see register): the resume clue for ids whose session left the registry. */
  private readonly registered = new Map<
    string,
    { sessionId: string; agentId?: string; thinkingLevel?: ThinkingLevelName | "inherit" | null }
  >();

  /** The resume clue for a subagent_id no longer in the registry; undefined for ids this parent session never allocated. */
  releasedInfo(
    subagentId: string,
  ):
    | { sessionId: string; agentId?: string; thinkingLevel?: ThinkingLevelName | "inherit" | null }
    | undefined {
    return this.registered.get(subagentId);
  }

  /** Resolve a real id/suffix against this environment when there is no wider host index. */
  localTarget(
    address: string,
  ):
    | { sessionId: string; agentId?: string; thinkingLevel?: ThinkingLevelName | "inherit" | null }
    | undefined {
    if (address.startsWith("subagent-")) return this.releasedInfo(address);
    const suffix = address;
    const ids = new Map<
      string,
      { sessionId: string; agentId?: string; thinkingLevel?: ThinkingLevelName | "inherit" | null }
    >();
    for (const child of this.live) {
      if (!child.disposed) {
        const thinkingLevel = child.thinkingLevel;
        ids.set(child.sessionId, {
          sessionId: child.sessionId,
          ...(child.resumeAgentId !== undefined ? { agentId: child.resumeAgentId } : {}),
          ...(thinkingLevel !== undefined ? { thinkingLevel } : {}),
        });
      }
    }
    for (const child of this.registered.values()) ids.set(child.sessionId, child);
    if (ids.has(suffix)) return ids.get(suffix);
    if (suffix.length >= 8) {
      const matches = [...ids.values()].filter((child) => child.sessionId.endsWith(suffix));
      if (matches.length > 1)
        throw new Error("Ambiguous Session suffix. Supply more characters or the full Session ID.");
      if (matches.length) return matches[0];
    }
    return this.releasedInfo(address);
  }

  resolveHistorical?: SubagentResolver;
  private readonly resuming = new Map<
    string,
    { job: Promise<ManagedSubagentSession | null>; callers: Set<AbortSignal | undefined> }
  >();

  /** One runtime per child, even when the panel and two tool calls reach a released Session together. */
  async restore(
    clue: {
      sessionId: string;
      agentId?: string;
      thinkingLevel?: ThinkingLevelName | "inherit" | null;
    },
    runner: SubagentRunner,
    alias?: string,
    signal?: AbortSignal,
  ): Promise<ManagedSubagentSession | null> {
    if (signal?.aborted) return null;
    const existing = this.bySessionId(clue.sessionId);
    if (existing) return existing;
    const pending = this.resuming.get(clue.sessionId);
    if (pending) {
      pending.callers.add(signal);
      return pending.job;
    }
    if (this.isDisposed || !runner.resume || !this.makeRoom()) return null;
    const callers = new Set([signal]);
    const job = runner.resume(clue).then(async (handle) => {
      if (
        this.isDisposed ||
        handle.sessionId !== clue.sessionId ||
        [...callers].every((caller) => caller?.aborted)
      ) {
        this.pendingPinOverrides.delete(clue.sessionId);
        await handle.dispose();
        return null;
      }
      if (this.pendingPinOverrides.has(clue.sessionId)) {
        const override = this.pendingPinOverrides.get(clue.sessionId);
        this.pendingPinOverrides.delete(clue.sessionId);
        handle.setThinkingLevel?.(override);
      }
      const child = new ManagedSubagentSession(
        handle,
        clue.agentId !== undefined ? { resumeAgentId: clue.agentId } : {},
      );
      this.track(child);
      this.register(child, alias);
      return child;
    });
    this.resuming.set(clue.sessionId, { job, callers });
    try {
      return await job;
    } finally {
      this.resuming.delete(clue.sessionId);
    }
  }

  /** Looks up a session by subagent_id and refreshes its access time; returns undefined if not found. */
  get(subagentId: string): ManagedSubagentSession | undefined {
    return this.registry.get(subagentId);
  }

  /** A killed session leaves the index once its round has wound down: until then dispose still waits for it. */
  private dropDisposed(session: ManagedSubagentSession): void {
    if (!session.running) this.live.delete(session);
  }

  /**
   * Disposes: removes the fallback registration and kills every session — registered, still in
   * a foreground window, or killed and still winding down — and resolves once each has finished
   * writing (the process 'exit' fallback is hooked by the registry itself). Idempotent.
   */
  dispose(): Promise<void> {
    const children = new Set([...this.live, ...this.registry.list().map(({ task }) => task)]);
    this.registry.dispose();
    for (const child of children) child.kill();
    return Promise.allSettled([
      ...[...children].map((child) => child.whenSettled()),
      ...[...this.resuming.values()].map(({ job }) => job),
    ]).then(() => {});
  }
}
