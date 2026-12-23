/**
 * CLI tool-call approval.
 *
 * The CLI consumes the output stream of `session.run()`; within a turn, the engine invokes the
 * injected `approve` callback for each tool_call.
 * Docs: /docs/cli § "Approval modes (--approve)"; /docs/tools § "Approval".
 */
import { createInterface, type Interface } from "node:readline";
import type { ReadStream } from "node:tty";
import { setTimeout as delay } from "node:timers/promises";
import type { ApprovalDecision, ApproveFn } from "@prismshadow/penguin-core";
import type { CliCommandMessages } from "@prismshadow/penguin-core/cli";
import { type BareEnter, answerFrom, bareEnterOn, isTerminal } from "./approval-answer.js";
import {
  type SessionRuntimeText,
  sessionruntimeEn,
  sessionruntimeZh,
} from "./session-runtime.messages.js";
import { terminalInput } from "@prismshadow/penguin-library-cli/console-input";
import { resolveLanguage } from "@prismshadow/penguin-library-cli/i18n";

/**
 * The bundle the approval helpers read: the locale the host resolved plus the session-runtime
 * group, whose `approvePrompt` / `approveUnclear` / `approveModeInvalid` are the only members they
 * mention. A host whose table carries these satisfies it.
 */
export type ApprovalMessages = CliCommandMessages & SessionRuntimeText;

/** Valid string values for the `--approve` option (includes the default allow-all, so scripts can specify it explicitly and get the default behavior). */
const APPROVE_MODES = ["allow-all", "deny-all", "read-only", "always-ask"] as const;

/**
 * Approval mode (derived from APPROVE_MODES, the single source of truth):
 *   - `allow-all`: auto-approve every tool (default mode);
 *   - `deny-all`: auto-reject every tool;
 *   - `read-only`: auto-approve read-only tools (permission === "r"), defer the rest to a human;
 *   - `always-ask`: interactive approval for each call.
 */
export type ApprovalMode = (typeof APPROVE_MODES)[number];

/**
 * Resolve the approval mode from the CLI: read `--approve`, default `allow-all`; print a
 * message and exit if the value is invalid.
 */
export function resolveApprovalMode(
  approve: string | undefined,
  t: ApprovalMessages,
): ApprovalMode {
  if (approve === undefined) return "allow-all";
  const v = approve.trim().toLowerCase();
  if ((APPROVE_MODES as readonly string[]).includes(v)) {
    return v as ApprovalMode;
  }
  process.stderr.write(`${t.approveModeInvalid(approve)}\n`);
  process.exit(1);
}

/**
 * Build the `approve` callback for a given permission mode. `toolPermission` looks up a tool's
 * permission level; `interactivePrompt` is the actual Q&A used when deferring to a human (run
 * uses a one-off prompt, chat uses a persistent readline). Rendering the approval result is not
 * done here — `context_engine` emits the decision as an `approval_decision` event, rendered by
 * the frontend (see render.ts).
 */
export function makeApprove(args: {
  mode: ApprovalMode;
  toolPermission: (name: string) => "r" | "rw" | undefined;
  interactivePrompt: ApproveFn;
}): ApproveFn {
  const { mode, toolPermission, interactivePrompt } = args;
  return async (toolCall) => {
    const name = toolCall.payload.name;
    switch (mode) {
      case "allow-all":
        return "allow";
      case "deny-all":
        return "deny";
      case "read-only":
        // Auto-approve read-only tools; defer read-write/unknown tools to a human.
        if (toolPermission(name) === "r") return "allow";
        return interactivePrompt(toolCall);
      case "always-ask":
      default:
        return interactivePrompt(toolCall);
    }
  };
}

export interface PromptApprovalOptions {
  /** Message set; resolved from the env var by default. */
  t?: ApprovalMessages;
  /**
   * Stream to read the approval answer from; defaults to the terminal (`process.stdin`, or the
   * console where the runtime was given no stdin, console-input.ts).
   */
  input?: NodeJS.ReadableStream;
  /** Stream to print the approval prompt to; defaults to `process.stdout`. */
  output?: NodeJS.WritableStream;
  /** Aborted when the question is no longer open: the prompt goes and answers null. */
  signal?: AbortSignal;
  /**
   * The question follows one that was taken back while it stood on the terminal. Keys meant for
   * that one are dropped, and only a typed yes allows: Enter alone asks again.
   */
  swapped?: boolean;
  /** Called once, as the question goes on the screen: the caller draws what it is about above it. */
  show?: () => void;
}

/**
 * Callback that rejects the pending approval while `promptApproval` is waiting; `null`
 * otherwise. `penguin run` calls `denyActivePrompt()` from a single global SIGINT handler:
 * Ctrl-C during approval collapses to "deny" (consistent with chat), and only interrupts the
 * whole turn at other times. SIGINT is registered in exactly one place (run); promptApproval no
 * longer attaches its own listener.
 */
let activePromptDeny: (() => void) | null = null;
export function denyActivePrompt(): boolean {
  if (!activePromptDeny) return false;
  activePromptDeny();
  return true;
}

/**
 * The approval prompt in the invocation's language — the host table's own language resolve
 * (`PENGUIN_LANG`, `zh` matching exactly, everything else English), scoped to the group this
 * module reads, `approvePrompt` and `approveUnclear` among it.
 */
function defaultApprovalMessages(): ApprovalMessages {
  const language = resolveLanguage();
  return { language, ...(language === "zh" ? sessionruntimeZh : sessionruntimeEn) };
}

/**
 * How long the terminal gets to hand over what it holds: before a question for keys typed too
 * early, and behind an answer for the rest of a paste. Too short to notice.
 */
export const TYPE_AHEAD_MS = 30;

/**
 * How long nobody has read what has just come on the screen. A yes in that time, typed or by Enter
 * alone, allows nothing: it was meant for what stood there before. After a question that was taken
 * back, whose reader was about to answer, no key counts for as long.
 */
export const SETTLE_MS = 700;

/**
 * Reads away for `ms` what was typed before the question: nothing reads the terminal while the run
 * goes on, so it keeps those keys, and a `y` meant for the shell would answer a question nobody had
 * seen. True when Ctrl-C was among them (raw mode delivers it as a key), which denies.
 */
function dropTypeAhead(
  terminal: ReadStream,
  ms: number,
  signal: AbortSignal | undefined,
): Promise<boolean> {
  return new Promise((resolve) => {
    const wasRaw = terminal.isRaw;
    const finish = (interrupted: boolean): void => {
      if (activePromptDeny === deny) activePromptDeny = null;
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      terminal.off("data", drop).off("end", stop).pause();
      terminal.setRawMode(wasRaw);
      resolve(interrupted);
    };
    const stop = (): void => finish(false);
    const deny = (): void => finish(true);
    const drop = (chunk: Buffer | string): void => {
      if (chunk.toString().includes("\x03")) deny();
    };
    const timer = setTimeout(stop, ms);
    activePromptDeny = deny;
    signal?.addEventListener("abort", stop);
    terminal.setRawMode(true);
    // An earlier question's readline paused the stream, and a listener alone does not start it again.
    terminal.on("data", drop).on("end", stop).resume();
  });
}

/** Waits until nothing more comes behind the line just read; true when something did. */
async function moreBehind(rl: Interface): Promise<boolean> {
  let lines = 0;
  const count = (): void => {
    lines += 1;
  };
  rl.on("line", count);
  const seen = (): string => `${lines}:${rl.line}`;
  let last: string;
  do {
    last = seen();
    await delay(TYPE_AHEAD_MS);
  } while (last !== seen());
  rl.off("line", count);
  return last !== "0:";
}

/** What came at a question: a line, or, without one, that it is denied (Ctrl-C, the input ended) or was taken back (null). */
type Typed<Line> = Line | { decision: "deny" | null };

/** What a pipe has sent past the answers read so far: its next line answers the next question. */
const unread = new WeakMap<NodeJS.ReadableStream, string>();

/** Shows `prompt` and reads the next line of a pipe or a file; a deny when there is none. */
function readPiped(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
  prompt: string,
  signal: AbortSignal | undefined,
): Promise<Typed<{ line: string }>> {
  output.write(prompt);
  let text = unread.get(input) ?? "";
  // Node reads a pipe on after `pause()`, and one that its writer keeps open would hold the process
  // past the end of the command: it counts only while a question is open.
  const hold = input as Partial<Pick<ReadStream, "ref" | "unref">>;
  return new Promise((resolve) => {
    const finish = (typed: Typed<{ line: string }>): void => {
      if (activePromptDeny === deny) activePromptDeny = null;
      signal?.removeEventListener("abort", gone);
      input.off("data", read).off("end", end).off("close", end).pause();
      hold.unref?.();
      unread.set(input, text);
      resolve(typed);
    };
    /** Takes the line that is there whole. */
    const next = (): boolean => {
      const at = text.indexOf("\n");
      if (at === -1) return false;
      const line = text.slice(0, at);
      text = text.slice(at + 1);
      finish({ line });
      return true;
    };
    const read = (chunk: Buffer | string): void => {
      text += chunk.toString();
      next();
    };
    // The last line may come without its line break.
    const end = (): void => {
      const line = text;
      text = "";
      finish(line === "" ? { decision: "deny" } : { line });
    };
    const deny = (): void => finish({ decision: "deny" });
    const gone = (): void => finish({ decision: null });
    if (next()) return;
    if (hasEnded(input)) return end();
    activePromptDeny = deny;
    signal?.addEventListener("abort", gone);
    hold.ref?.();
    input.setEncoding("utf8");
    input.on("data", read).on("end", end).on("close", end).resume();
  });
}

/** A line, or the first one of a paste; `early`: it came before anybody had read the question. */
type TypedLine = { line: string; pasted: boolean; early: boolean };

/** Shows `prompt` and reads what is typed at it. The readline instance is closed after reading. */
function readTyped(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
  prompt: string,
  signal: AbortSignal | undefined,
): Promise<Typed<TypedLine>> {
  const rl = createInterface({ input, output });
  return new Promise((resolve) => {
    let finished = false;
    // Only the first of these counts; closing the readline after a line comes back here.
    const finish = (typed: Typed<TypedLine>): void => {
      if (finished) return;
      finished = true;
      // Only clear our own slot: even under concurrent prompts (upstream already serializes
      // this; this is a defensive check), don't clobber someone else's deny hook.
      if (activePromptDeny === deny) activePromptDeny = null;
      signal?.removeEventListener("abort", gone);
      resolve(typed);
      rl.close();
    };
    // Ctrl-C at the question is turned into a "deny" via run's global SIGINT calling
    // denyActivePrompt (no duplicate SIGINT listener registered here); input-stream EOF/close is
    // likewise treated as a deny, to avoid hanging.
    const deny = (): void => finish({ decision: "deny" });
    const gone = (): void => finish({ decision: null });
    activePromptDeny = deny;
    signal?.addEventListener("abort", gone);
    rl.on("close", deny);
    const shownAt = Date.now();
    rl.question(prompt, (line) => {
      const early = Date.now() - shownAt < SETTLE_MS;
      void moreBehind(rl).then((pasted) => {
        if (finished) return;
        // What follows is written on a row of its own, not behind the end of the paste.
        if (pasted && rl.line !== "") output.write("\n");
        finish({ line, pasted, early });
      });
    });
  });
}

/**
 * One-off interactive approval Q&A (for non-persistent REPL scenarios like `run`). The pending
 * tool call has already been streamed above.
 *
 * On a terminal, what was typed before the question is no answer to it, at the first question of a
 * run and at every later one, and neither is a yes that comes before anybody can have read it; a no
 * counts at once. A line that is neither yes nor no is said to be so and the question comes again
 * (approval-answer.ts), and so is a paste, whatever its lines say: they were written for something
 * else. Asked again, Enter alone answers nothing.
 *
 * Behind a pipe each line answers one call, and any but a yes is a no.
 *
 * Input-stream EOF/close is treated as a deny, for this call and for every later one: an input
 * that has ended can answer nothing more. Ctrl-C while waiting is collapsed to a deny by the caller
 * (run) via `denyActivePrompt`. Null when `signal` took the question back.
 */
export async function promptApproval(
  opts: PromptApprovalOptions = {},
): Promise<ApprovalDecision | null> {
  // The caller's stream, or the terminal's, which this prompt releases once it is answered.
  const terminal = opts.input === undefined ? terminalInput() : null;
  const input: NodeJS.ReadableStream = terminal?.stream ?? opts.input ?? process.stdin;
  const output = opts.output ?? process.stdout;
  const t = opts.t ?? defaultApprovalMessages();
  const { signal } = opts;
  try {
    if (!isTerminal(input)) {
      if (signal?.aborted) return null;
      opts.show?.();
      const bareEnter = bareEnterOn(input);
      const typed = await readPiped(input, output, t.approvePrompt(bareEnter), signal);
      if ("decision" in typed) return typed.decision;
      return answerFrom(input, typed.line, bareEnter) ?? "deny";
    }
    let settle = opts.swapped === true ? SETTLE_MS : TYPE_AHEAD_MS;
    let bareEnter: BareEnter = opts.swapped === true ? "ask" : bareEnterOn(input);
    for (let first = true; ; first = false) {
      if (!hasEnded(input) && (await dropTypeAhead(input as ReadStream, settle, signal))) {
        return "deny";
      }
      if (signal?.aborted) return null;
      if (first) opts.show?.();
      // A stream that ended under an earlier question says so only once: a new readline on it
      // would wait for an end that has already been.
      if (hasEnded(input)) return "deny";
      const typed = await readTyped(input, output, t.approvePrompt(bareEnter), signal);
      if ("decision" in typed) return typed.decision;
      const decision = typed.pasted ? null : answerFrom(input, typed.line, bareEnter);
      const unread = typed.early && decision === "allow";
      if (decision !== null && !unread) return decision;
      output.write(`${unread ? t.approveTooSoon() : t.approveUnclear()}\n`);
      settle = TYPE_AHEAD_MS;
      bareEnter = "ask";
    }
  } finally {
    terminal?.release();
  }
}

/** Whether nothing more can come from `input`. */
function hasEnded(input: NodeJS.ReadableStream): boolean {
  const { readableEnded, destroyed } = input as { readableEnded?: boolean; destroyed?: boolean };
  return readableEnded === true || destroyed === true;
}
