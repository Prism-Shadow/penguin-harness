/**
 * The Environments a Session ran on before its settings were saved, each for as long as background
 * work is left there: the commands it lists and the subagent rounds that still run stay where they
 * are, while the Session's current Environment is where they are listed, read, stopped and ended,
 * and where they report.
 *
 * An older build may have made them (a hot update keeps loaded Sessions), so nothing outside
 * EnvironmentInterface is used on them.
 */
import type { AmspRecord, ToolCallPayload } from "@prismshadow/amsp/records";
import type {
  BackgroundSubagentInfo,
  BackgroundTaskDoneEvent,
  EnvironmentInterface,
  ToolDetachResult,
  ToolExecutionRequest,
} from "../interfaces/index.js";
import { WakeSignal } from "./tools/background/index.js";
import { INPUT_COMMAND_NAME } from "./tools/input-command.js";
import { INPUT_SUBAGENT_NAME } from "./tools/input-subagent.js";

/** Where the work of a replaced Environment reports: the current one's own sinks. */
export interface BackgroundSinks {
  done: (event: BackgroundTaskDoneEvent) => void;
  message: (msg: AmspRecord) => void;
  subagentState: () => void;
  backgroundState: () => void;
}

/**
 * Whether background work is left in an Environment: a subagent's round, a command that is listed
 * (one that ended is, until its output was read or its row removed) or has yet to report its end.
 */
export function hasBackgroundWork(environment: EnvironmentInterface): boolean {
  return (
    (environment.hasRunningBackgroundSubagents?.() ?? false) ||
    (environment.hasReportingBackgroundWork?.() ?? false) ||
    (environment.listBackgroundCommands?.() ?? []).length > 0
  );
}

export class ReplacedEnvironments {
  private held: EnvironmentInterface[] = [];
  /** Where a call works now, once per call. */
  private readonly calls: EnvironmentInterface[] = [];
  /** A round there began or ended. */
  private readonly rounds = new WakeSignal();
  /** The releases still going on, for whoever ends the Session to wait for. */
  private readonly releasing = new Set<Promise<void>>();

  take(environments: readonly EnvironmentInterface[], sinks: BackgroundSinks): void {
    for (const environment of environments) {
      environment.setBackgroundTaskListener?.(sinks.done);
      environment.setBackgroundMessageListener?.(sinks.message);
      environment.setSubagentStateListener?.(() => {
        this.rounds.notify();
        sinks.subagentState();
      });
      environment.setBackgroundStateListener?.(() => {
        sinks.backgroundState();
        // A round signals its end just before it reports it.
        queueMicrotask(() => this.releaseEnded());
      });
      this.held.push(environment);
    }
    this.releaseEnded();
  }

  /** Lets go of them, for the next Environment of the Session. */
  give(): EnvironmentInterface[] {
    return this.held.splice(0);
  }

  /**
   * Releases what is over: an Environment without work, and the subagents of one whose last round
   * has ended, since their next one runs on the current settings. Not while a call works there.
   */
  releaseEnded(): void {
    this.held = this.held.filter((environment) => {
      if (this.calls.includes(environment)) return true;
      const needed = hasBackgroundWork(environment);
      if (!needed) this.release(environment.dispose?.());
      else if (!environment.hasRunningBackgroundSubagents?.())
        this.release(environment.disposeSubagents?.());
      return needed;
    });
  }

  private release(work: void | Promise<void>): void {
    const done = Promise.resolve(work)
      .catch(() => {})
      .finally(() => this.releasing.delete(done));
    this.releasing.add(done);
  }

  /** Ends all of them; resolves once that is done, releases begun earlier included. */
  async disposeAll(): Promise<void> {
    for (const environment of this.held.splice(0)) this.release(environment.dispose?.());
    await Promise.all(this.releasing);
  }

  /** What every one of them answers, in one list. */
  all<T>(read: (environment: EnvironmentInterface) => readonly T[] | undefined): T[] {
    return this.held.flatMap((environment) => read(environment) ?? []);
  }

  each(tell: (environment: EnvironmentInterface) => void): void {
    this.held.forEach(tell);
  }

  some(test: (environment: EnvironmentInterface) => boolean | undefined): boolean {
    return this.held.some((environment) => test(environment) === true);
  }

  /** Their subagents in the middle of a round. An idle one is not listed: its next round starts on the current settings. */
  runningSubagents(): BackgroundSubagentInfo[] {
    return this.held.flatMap(runningSubagents);
  }

  /** The one a subagent's round runs in. */
  hostOf(childSessionId: string): EnvironmentInterface | undefined {
    return this.held.find((environment) =>
      runningSubagents(environment).some((child) => child.sessionId === childSessionId),
    );
  }

  detachToolCall(toolCallId: string): ToolDetachResult {
    for (const environment of this.held) {
      const result = environment.detachToolCall?.(toolCallId) ?? "not_running";
      if (result !== "not_running") return result;
    }
    return "not_running";
  }

  /** Runs a call in the Environment `hostOfCall` named, which stays until the call is over. */
  async *execute(
    host: EnvironmentInterface,
    request: ToolExecutionRequest,
  ): AsyncGenerator<AmspRecord> {
    this.calls.push(host);
    try {
      yield* host.executeTool(request);
    } finally {
      this.calls.splice(this.calls.indexOf(host), 1);
      this.releaseEnded();
    }
  }

  /**
   * Stops a subagent's round for the parent's model, so that its next one can start on the current
   * settings. Resolves once the round has ended or the caller stopped waiting; undefined when no
   * round of it runs here.
   */
  endRound(childSessionId: string, signal?: AbortSignal): Promise<void> | undefined {
    const host = this.hostOf(childSessionId);
    if (!host?.abortBackgroundSubagentRun?.(childSessionId)) return undefined;
    return (async () => {
      while (this.hostOf(childSessionId) && !signal?.aborted) await this.rounds.wait(200);
    })();
  }

  /**
   * The one a call has to run in: `input_command` where its process is, `input_subagent` where its
   * subagent's round is. A call that names neither, or cannot be read, belongs to the current one;
   * so does a redirect (`abort` with a prompt), whose new round runs on the current settings.
   */
  hostOfCall({ payload }: AmspRecord<ToolCallPayload>): EnvironmentInterface | undefined {
    if (this.held.length === 0) return undefined;
    if (payload.name !== INPUT_COMMAND_NAME && payload.name !== INPUT_SUBAGENT_NAME)
      return undefined;
    let args: Record<string, unknown> | null;
    try {
      args = JSON.parse(payload.arguments) as Record<string, unknown> | null;
    } catch {
      return undefined;
    }
    if (payload.name === INPUT_COMMAND_NAME) {
      return this.held.find((environment) =>
        environment
          .listBackgroundCommands?.()
          .some((command) => command.processId === args?.["process_id"]),
      );
    }
    const id = args?.["subagent_id"];
    if (typeof id !== "string" || isRedirect(args)) return undefined;
    return this.held.find((environment) =>
      runningSubagents(environment).some((child) => isAddressedBy(child, id)),
    );
  }
}

/** As `input_subagent` reads its arguments. */
const isRedirect = (args: Record<string, unknown> | null): boolean =>
  args?.["abort"] === true && typeof args["prompt"] === "string" && args["prompt"].trim() !== "";

const runningSubagents = (environment: EnvironmentInterface): BackgroundSubagentInfo[] =>
  (environment.listBackgroundSubagents?.() ?? []).filter((child) => child.running);

/** By its handle, its Session ID or a suffix of that, as `input_subagent` takes them (see SubagentSessionManager.localTarget). */
function isAddressedBy(child: BackgroundSubagentInfo, address: string): boolean {
  const suffix = address.replace(/^subagent-/, "");
  return (
    child.subagentId === address ||
    child.subagentId === suffix ||
    (suffix.length >= 8 && child.sessionId.endsWith(suffix))
  );
}
