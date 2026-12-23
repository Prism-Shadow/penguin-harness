/**
 * One tool call from its arrival to its end: what can end it early, and what a host sees of it
 * and may ask of it meanwhile.
 */
import type { BuiltinTool } from "../tools/types.js";

type ToolRun = ReturnType<BuiltinTool["execute"]>;
type ToolStep = Awaited<ReturnType<ToolRun["next"]>>;

export class RunningCall {
  readonly startedAtMs = Date.now();
  /** Whether the tool can hand its work to the background; false until the tool is known. */
  detachable = false;
  /** The process a command call started, once it did. */
  pid?: number | null;
  /** The child Session a subagent call works with, once there is one. */
  subagentSessionId?: string;

  /** The tool at work on the call; null before it begins and once it is done. */
  private tool: ToolRun | null = null;
  private readonly stopTool = new AbortController();
  private readonly detachRequest = new AbortController();
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private expiredMs: number | null = null;

  constructor(
    readonly name: string,
    readonly args: Record<string, unknown>,
    private readonly userSignal: AbortSignal | undefined,
  ) {
    if (userSignal?.aborted) this.stop();
    else userSignal?.addEventListener("abort", this.stop, { once: true });
  }

  /** Fires on the user's stop and on the timeout alike: the tool should close out. */
  get signal(): AbortSignal {
    return this.stopTool.signal;
  }

  /** Fires when the host asks the call to go on as a background task. Never means "stop". */
  get detachSignal(): AbortSignal {
    return this.detachRequest.signal;
  }

  /** The user stopped the call. */
  get stopped(): boolean {
    return this.userSignal?.aborted === true;
  }

  /** The timeout that ended the call, in ms; null while none did. */
  get timedOutAfterMs(): number | null {
    return this.expiredMs;
  }

  detach(): void {
    this.detachRequest.abort();
  }

  /** Waits for `turn`, or until the call is stopped. */
  async wait(turn: Promise<unknown>): Promise<void> {
    const { signal } = this;
    if (signal.aborted) return;
    let onAbort: () => void = () => undefined;
    const aborted = new Promise<void>((resolve) => (onAbort = resolve));
    signal.addEventListener("abort", onAbort, { once: true });
    await Promise.race([turn, aborted]);
    signal.removeEventListener("abort", onAbort);
  }

  /** The tool begins, and with it the call's time limit (ms; 0 or less = none). */
  begin(tool: ToolRun, timeoutMs: number): void {
    this.tool = tool;
    if (timeoutMs <= 0) return;
    this.timeout = setTimeout(() => {
      this.expiredMs = timeoutMs;
      this.stop();
    }, timeoutMs);
    this.timeout.unref?.();
  }

  /** The tool's next step. A tool that returned or threw is done with the call. */
  async next(tool: ToolRun): Promise<ToolStep> {
    try {
      const step = await tool.next();
      if (step.done) this.tool = null;
      return step;
    } catch (err) {
      this.tool = null;
      throw err;
    }
  }

  /** The call is over. A tool that is not done with it, because the caller stopped listening, is told to stop. Idempotent. */
  end(): void {
    if (this.timeout) clearTimeout(this.timeout);
    this.userSignal?.removeEventListener("abort", this.stop);
    if (this.tool) {
      this.stopTool.abort();
      void this.tool.return(undefined).catch(() => undefined);
      this.tool = null;
    }
  }

  private readonly stop = (): void => this.stopTool.abort();
}
