/**
 * CLI tool-call approval.
 *
 * The CLI consumes the output stream of `session.run()`; within a turn, the engine invokes the
 * injected `approve` callback for each tool_call.
 * Docs: /docs/cli § "Approval modes (--approve)"; /docs/tools § "Approval".
 */
import { createInterface } from "node:readline";
import type { ReadStream } from "node:tty";
import type { ApprovalDecision, ApproveFn } from "@prismshadow/penguin-core";
import type { CliCommandMessages } from "@prismshadow/penguin-core/cli";
import {
  type SessionRuntimeText,
  sessionruntimeEn,
  sessionruntimeZh,
} from "./session-runtime.messages.js";
import { terminalInput } from "@prismshadow/penguin-library-cli/console-input";
import { resolveLanguage } from "@prismshadow/penguin-library-cli/i18n";

/**
 * The bundle the approval helpers read: the locale the host resolved plus the session-runtime
 * group, whose `approvePrompt` / `approveModeInvalid` are the only members they mention. A
 * host whose table carries these satisfies it.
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
 * module reads: the only member `promptApproval` mentions is `approvePrompt`.
 */
function defaultApprovalMessages(): ApprovalMessages {
  const language = resolveLanguage();
  return { language, ...(language === "zh" ? sessionruntimeZh : sessionruntimeEn) };
}

/** What was typed at a question; without a line it is decided: denied, or null where it was taken back. */
type Typed = { line: string } | { decision: "deny" | null };

/** Shows `prompt` and reads one line. The readline instance is closed after reading. */
function readLine(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
  prompt: string,
  signal: AbortSignal | undefined,
): Promise<Typed> {
  const rl = createInterface({ input, output });
  return new Promise<Typed>((resolve) => {
    // Only the first of these counts; closing the readline comes back here.
    const finish = (typed: Typed): void => {
      // Only clear our own slot: even under concurrent prompts (upstream already serializes
      // this; this is a defensive check), don't clobber someone else's deny hook.
      if (activePromptDeny === deny) activePromptDeny = null;
      signal?.removeEventListener("abort", gone);
      resolve(typed);
      rl.close();
    };
    const gone = (): void => finish({ decision: null });
    const deny = (): void => finish({ decision: "deny" });
    // Ctrl-C during approval is turned into a "deny" via run's global SIGINT calling
    // denyActivePrompt (no duplicate SIGINT listener registered here); input-stream EOF/close
    // is likewise treated as a deny, to avoid hanging.
    activePromptDeny = deny;
    signal?.addEventListener("abort", gone);
    rl.on("close", deny);
    rl.question(prompt, (line) => finish({ line }));
  });
}

/**
 * How long keys count for nothing once a question was taken back. Its reader was about to answer:
 * the rest of that answer must not reach what stands there next.
 */
export const SETTLE_MS = 700;

/** Drops what is typed for `SETTLE_MS`. True when Ctrl-C was among it, which denies. */
function dropKeys(terminal: ReadStream, signal: AbortSignal | undefined): Promise<boolean> {
  return new Promise((resolve) => {
    const wasRaw = terminal.isRaw;
    const finish = (denied: boolean): void => {
      if (activePromptDeny === deny) activePromptDeny = null;
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      terminal.off("data", drop).off("end", stop).pause();
      terminal.setRawMode(wasRaw);
      resolve(denied);
    };
    const stop = (): void => finish(false);
    const deny = (): void => finish(true);
    const timer = setTimeout(stop, SETTLE_MS);
    // In raw mode Ctrl-C is a key like the others.
    const drop = (chunk: Buffer | string): void => {
      if (chunk.toString().includes("\x03")) deny();
    };
    activePromptDeny = deny;
    signal?.addEventListener("abort", stop);
    terminal.setRawMode(true);
    terminal.on("data", drop).on("end", stop).resume();
  });
}

/**
 * One-off interactive approval Q&A (for non-persistent REPL scenarios like `run`). The pending
 * tool call has already been streamed above. Input-stream EOF/close is treated as a deny, for
 * this call and for every later one: an input that has ended can answer nothing more. Ctrl-C while
 * waiting is collapsed to a deny by the caller (run) via `denyActivePrompt`. Null when `signal`
 * took the question back.
 */
export async function promptApproval(
  opts: PromptApprovalOptions = {},
): Promise<ApprovalDecision | null> {
  // The caller's stream, or the terminal's, which this prompt releases once it is answered.
  const terminal = opts.input === undefined ? terminalInput() : null;
  const input: NodeJS.ReadableStream = terminal?.stream ?? opts.input ?? process.stdin;
  const output = opts.output ?? process.stdout;
  const t = opts.t ?? defaultApprovalMessages();
  const swapped = opts.swapped === true && isTerminal(input);
  const bareEnter: BareEnter = swapped ? "ask" : otherAnswer(input);
  try {
    if (swapped && !hasEnded(input) && (await dropKeys(input as ReadStream, opts.signal))) {
      return "deny";
    }
    if (opts.signal?.aborted) return null;
    opts.show?.();
    for (;;) {
      // A stream that ended under an earlier question says so only once: a new readline on it
      // would wait for an end that has already been.
      if (hasEnded(input)) return "deny";
      const typed = await readLine(input, output, t.approvePrompt(bareEnter), opts.signal);
      if ("decision" in typed) return typed.decision;
      const answer = parseApprovalAnswer(typed.line, bareEnter);
      if (answer !== "ask") return answer;
      output.write(`${t.approveUnclear()}\n`);
    }
  } finally {
    terminal?.release();
  }
}

/**
 * What a line that is neither yes nor no, a bare Enter among them, does at a tool approval: it
 * allows, denies, or is no answer and the question comes again.
 */
export type BareEnter = "allow" | "deny" | "ask";

/**
 * What an answer to a tool approval means when it is neither yes nor no. In a terminal a person
 * looks at the question, so a bare Enter approves. A line from a pipe or a file may have been
 * written for something else: there only a yes does.
 */
export function otherAnswer(input: NodeJS.ReadableStream): "allow" | "deny" {
  return isTerminal(input) ? "allow" : "deny";
}

/** Whether `input` is a terminal, where a person reads the question and can be asked again. */
function isTerminal(input: NodeJS.ReadableStream): boolean {
  return (input as { isTTY?: boolean }).isTTY === true;
}

/** Whether nothing more can come from `input`. */
function hasEnded(input: NodeJS.ReadableStream): boolean {
  const { readableEnded, destroyed } = input as { readableEnded?: boolean; destroyed?: boolean };
  return readableEnded === true || destroyed === true;
}

/**
 * Parse an approval/confirmation answer (trimmed, case-insensitive): `y`/`yes` → allow,
 * `n`/`no` → deny, everything else (including empty input/bare Enter) → `fallback`. A tool
 * approval passes `otherAnswer`; exit/restart-style confirmations default to no (the default
 * `"deny"`).
 */
export function parseApprovalAnswer<T extends BareEnter = "deny">(
  answer: string,
  fallback: T | "deny" = "deny",
): T | "allow" | "deny" {
  const normalized = answer.trim().toLowerCase();
  if (normalized === "y" || normalized === "yes") return "allow";
  if (normalized === "n" || normalized === "no") return "deny";
  return fallback;
}
