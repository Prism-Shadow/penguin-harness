/**
 * Waiting for the server this shell started to announce its port (PENGUIN_PORT_FILE), for as long
 * as it is alive and making progress — pure, no Electron (unit-tested).
 *
 * There is no fixed deadline. A first start can take minutes on a slow or busy machine — new
 * files scanned by an antivirus, a big data root's migration, a fresh root's provisioning — and a
 * server that is getting there must not be given up on (#2194). What ends the wait is the process
 * exiting, or a stall: nothing on its stdout or stderr for START_STALL_MS. While it starts, the
 * server prints a progress line per step and repeats it every few seconds while the step lasts
 * (the server's start-progress.ts), so silence means it is not turning its event loop at all.
 *
 * START_STALL_MS is two minutes, 24 missed heartbeats. Before the first line arrives the process
 * is still loading its bundle, which is where an antivirus scanning freshly installed files costs
 * the most, and a step that blocks the event loop (a synchronous database migration) is silent
 * too; the old limit gave the WHOLE start 30 s, so a single two-minute silence is far outside
 * anything a working start does. The cost of the margin is only paid by a start that is truly
 * stuck, and that one is on screen all along: the start window shows the step and the time.
 */
import { parseStartProgressLine } from "@prismshadow/penguin-server/start-progress";
import type { StartStep } from "@prismshadow/penguin-server/start-progress";
import { ServerStartFailure, startFailureReason } from "./start-failure.js";
import { parsePortFile } from "./util.js";

/** Silence that counts as a stall: see the header. */
export const START_STALL_MS = 120_000;
const POLL_MS = 100;
/** Lines of output the failure keeps to show. */
const TAIL_LINES = 12;
/** A longer line is cut in the tail (the log keeps it whole). */
const TAIL_LINE_CHARS = 400;

type Stream = "stdout" | "stderr";

/**
 * What the shell has heard from a starting server: when it last said anything, the step it last
 * reported, and the tail of what it said — progress lines aside, which the step already shows.
 */
export class StartOutput {
  /** The start step last reported; null until the first. */
  step: StartStep | null = null;
  /** When the server last wrote anything, by `now`. */
  lastHeardAt: number;
  private readonly held: Record<Stream, string> = { stdout: "", stderr: "" };
  private lines: string[] = [];
  private stderrText = "";

  constructor(
    private readonly now: () => number,
    private readonly onStep: (step: StartStep) => void = () => {},
  ) {
    this.lastHeardAt = now();
  }

  /** One chunk of the server's output, as it arrived on `stream`. */
  add(stream: Stream, chunk: string): void {
    this.lastHeardAt = this.now();
    if (stream === "stderr") this.stderrText = (this.stderrText + chunk).slice(-8192);
    const parts = `${this.held[stream]}${chunk}`.split(/\r?\n/);
    // A child can write arbitrarily many chunks without a newline. Keep only
    // the displayable prefix; stderr's separate suffix still carries the reason.
    const rest = parts.pop() ?? "";
    this.held[stream] = rest.length > TAIL_LINE_CHARS ? `${rest.slice(0, TAIL_LINE_CHARS)}…` : rest;
    for (const line of parts) this.line(line);
  }

  private line(line: string): void {
    const step = parseStartProgressLine(line);
    if (step !== null) {
      if (step !== this.step) {
        this.step = step;
        this.onStep(step);
      }
      return;
    }
    if (line.trim() === "") return;
    const clipped = line.length > TAIL_LINE_CHARS ? `${line.slice(0, TAIL_LINE_CHARS)}…` : line;
    this.lines = [...this.lines, clipped].slice(-TAIL_LINES);
  }

  /** The last lines, a line still waiting for its end included. */
  tail(): string[] {
    const open = [this.held.stdout, this.held.stderr].filter((text) => text.trim() !== "");
    return [...this.lines, ...open].slice(-TAIL_LINES);
  }

  /** The server's own reason for stopping, from its stderr (start-failure.ts). */
  reason(): string | null {
    return startFailureReason(this.stderrText);
  }

  /** A failure of `kind`, with everything heard so far. */
  failure(kind: ServerStartFailure["kind"], silentMs?: number): ServerStartFailure {
    return new ServerStartFailure(kind, {
      step: this.step,
      reason: this.reason(),
      tail: this.tail(),
      ...(silentMs !== undefined ? { silentMs } : {}),
    });
  }
}

/** The process being started, as much of it as the wait uses (an Electron UtilityProcess). */
export interface StartingChild {
  readonly stdout: { on(event: "data", listener: (chunk: Buffer) => void): unknown } | null;
  readonly stderr: { on(event: "data", listener: (chunk: Buffer) => void): unknown } | null;
  once(event: "exit", listener: (code: number) => void): unknown;
  kill(): boolean;
}

export interface SuperviseStart {
  /** The port file's text, or null while there is none. */
  readPortFile: () => Promise<string | null> | string | null;
  /** True once HTTP answers on `port`; false when `exited` turns true or the probe runs out. */
  probeHttp: (port: number, exited: () => boolean) => Promise<boolean>;
  /** One chunk of the server's output, as it arrived on `stream`. */
  log: (chunk: string, stream: Stream) => void;
  onStep?: (step: StartStep) => void;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  stallMs?: number;
  /** How long a failed start waits for the killed process to go. */
  orphanExitMs?: number;
}

/**
 * Watches `child` start: resolves with its port once it has announced it and answers HTTP there.
 * On a failure — it exits, stalls (waitForAnnouncement), or does not answer where it announced —
 * the process is stopped before the ServerStartFailure is thrown: one that is still starting
 * holds the data root's `server.lock`, and a retry would find the root taken by a server that
 * never answers.
 */
export async function superviseStart(child: StartingChild, opts: SuperviseStart): Promise<number> {
  const output = new StartOutput(opts.now, opts.onStep);
  let watching: StartOutput | undefined = output;
  for (const stream of ["stdout", "stderr"] as const) {
    child[stream]?.on("data", (chunk) => {
      const text = String(chunk);
      opts.log(text, stream);
      watching?.add(stream, text);
    });
  }
  let exited = false;
  const exit = new Promise<void>((resolve) =>
    child.once("exit", () => {
      exited = true;
      resolve();
    }),
  );
  let failure: unknown;
  try {
    const port = await waitForAnnouncement({
      output,
      readPortFile: opts.readPortFile,
      exited: () => exited,
      now: opts.now,
      sleep: opts.sleep,
      ...(opts.stallMs !== undefined ? { stallMs: opts.stallMs } : {}),
    });
    if ((await opts.probeHttp(port, () => exited)) && !exited) return port;
    failure = output.failure(exited ? "exited" : "unanswered");
  } catch (err) {
    failure = err;
  } finally {
    // Keep forwarding output to the log, but release the startup parser and its tail.
    watching = undefined;
  }
  if (!exited) {
    child.kill();
    await Promise.race([exit, opts.sleep(opts.orphanExitMs ?? 5_000)]);
  }
  throw failure;
}

export interface AnnouncementWait {
  output: StartOutput;
  /** The port file's text, or null while there is none. */
  readPortFile: SuperviseStart["readPortFile"];
  exited: () => boolean;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  stallMs?: number;
}

/**
 * Resolves with the announced port. Rejects with a ServerStartFailure when the process exits
 * first (`exited`) or falls silent for the stall limit (`stalled`); it never times out otherwise.
 */
export async function waitForAnnouncement(wait: AnnouncementWait): Promise<number> {
  const stallMs = wait.stallMs ?? START_STALL_MS;
  for (;;) {
    if (wait.exited()) {
      // The last of its output may still be on the way when the exit lands.
      await wait.sleep(200);
      throw wait.output.failure("exited");
    }
    const text = await wait.readPortFile();
    if (wait.exited()) continue;
    const port = text === null ? null : parsePortFile(text);
    if (port !== null) return port;
    const silent = wait.now() - wait.output.lastHeardAt;
    if (silent >= stallMs) throw wait.output.failure("stalled", silent);
    await wait.sleep(POLL_MS);
  }
}
