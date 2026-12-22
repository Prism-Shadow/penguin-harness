/**
 * One tool call from its arrival to its end: what can end it early, and what a host sees of it
 * and may ask of it meanwhile.
 */

import type { BuiltinTool } from "../tools/types.js";

type ToolRun = ReturnType<BuiltinTool["execute"]>;
type ToolStep = Awaited<ReturnType<ToolRun["next"]>>;

/**
 * How long a tool may still take after its call was stopped or ran out of time. A tool that
 * heeds its signal needs milliseconds; one that cannot — a read from a mount that is gone —
 * would otherwise hold the turn, and the user's stop, for good.
 */
const CLOSE_OUT_MS = 5_000;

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
  private closeOut: ReturnType<typeof setTimeout> | null = null;
  /** The tool let its close-out time pass: the call no longer waits for it. */
  private gaveUp = false;
  /** Ends the wait for the tool's next step without one; set while there is such a wait. */
  private leaveStep: ((step: null) => void) | null = null;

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

  /** The tool's next step; null once the call goes on without the tool. */
  next(): Promise<ToolStep | null> {
    const { tool } = this;
    if (tool === null || this.gaveUp) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      // The bare resolver, let go with its step: a closure around it kept the text of finished
      // steps alive (370 MB instead of 220 MB at the peak of a 200 MB output).
      this.leaveStep = resolve;
      tool.next().then(
        (step) => {
          this.leaveStep = null;
          if (step.done) this.tool = null;
          resolve(step);
        },
        (err: unknown) => {
          this.tool = null;
          reject(err);
        },
      );
    });
  }

  /** The call is over. A tool that is not done with it is told to stop and left to itself. Idempotent. */
  end(): void {
    if (this.timeout) clearTimeout(this.timeout);
    this.userSignal?.removeEventListener("abort", this.stop);
    if (this.tool) {
      this.stopTool.abort();
      void this.tool.return(undefined).catch(() => undefined);
      this.tool = null;
    }
    if (this.closeOut) clearTimeout(this.closeOut);
  }

  private readonly stop = (): void => {
    if (this.stopTool.signal.aborted) return;
    this.closeOut = setTimeout(() => {
      this.gaveUp = true;
      this.leaveStep?.(null);
    }, CLOSE_OUT_MS);
    this.stopTool.abort();
  };
}
