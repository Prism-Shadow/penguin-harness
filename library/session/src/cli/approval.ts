/**
 * CLI tool-call approval.
 *
 * The CLI consumes the output stream of `session.run()`; within a turn, the engine invokes the
 * injected `approve` callback for each tool_call.
 * Docs: /docs/cli § "Approval modes (--approve)"; /docs/tools § "Approval".
 */
import { createInterface } from "node:readline";
import type { ReadStream } from "node:tty";
import { setTimeout as delay } from "node:timers/promises";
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
  /** Aborts once nobody waits for the answer any more: the question closes without one. */
  closed?: AbortSignal;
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

/**
 * How long a call is on a terminal's screen before a key can begin its answer. Without it the
 * answer to one call, typed twice, also answers the next.
 */
export const APPROVAL_READING_MS = 500;

/**
 * Throws away what was typed at a terminal before the call could be read: it answers no question
 * asked later. Raw mode, or a line without its Enter would stay behind in the terminal. True for
 * a Ctrl-C, which raw mode hands over as a character: it denies.
 */
async function discardTypeAhead(input: ReadStream): Promise<boolean> {
  let interrupted = false;
  const discard = (chunk: Buffer | string): void => {
    interrupted ||= chunk.toString().includes("\x03");
  };
  input.setRawMode(true);
  input.on("data", discard);
  await delay(APPROVAL_READING_MS);
  input.off("data", discard);
  input.pause();
  input.setRawMode(false);
  return interrupted;
}

/**
 * One-off interactive approval Q&A (for non-persistent REPL scenarios like `run`). The pending
 * tool call has already been streamed above. Input-stream EOF/close is treated as a deny;
 * Ctrl-C while waiting is collapsed to a deny by the caller (run) via `denyActivePrompt`. The
 * readline instance is closed after reading. What was typed at a terminal by then is thrown
 * away first; a pipe keeps its lines, which are its answers.
 */
export async function promptApproval(
  opts: PromptApprovalOptions = {},
): Promise<ApprovalDecision | undefined> {
  // The caller's stream, or the terminal's, which this prompt releases once it is answered.
  const terminal = opts.input === undefined ? terminalInput() : null;
  const input: NodeJS.ReadableStream = terminal?.stream ?? opts.input ?? process.stdin;
  if (!input.readable) {
    // An already-ended or closed stream never emits `end`/`close` again; attaching readline
    // to it would hang instead of denying.
    terminal?.release();
    return "deny";
  }
  const output = opts.output ?? process.stdout;
  const t = opts.t ?? defaultApprovalMessages();
  if ((input as Partial<ReadStream>).isTTY) {
    const interrupted = await discardTypeAhead(input as ReadStream);
    if (interrupted || !input.readable) {
      terminal?.release();
      return "deny";
    }
  }
  const rl = createInterface({ input, output });
  return new Promise((resolve) => {
    let resolved = false;
    const finish = (decision: ApprovalDecision | undefined) => {
      if (resolved) return;
      resolved = true;
      // Only clear our own slot: even under concurrent prompts (upstream already serializes
      // this; this is a defensive check), don't clobber someone else's deny hook.
      if (activePromptDeny === deny) activePromptDeny = null;
      input.off("close", deny);
      rl.close();
      terminal?.release();
      resolve(decision);
    };
    const deny = () => finish("deny");
    // Ctrl-C during approval is turned into a "deny" via run's global SIGINT calling
    // denyActivePrompt (no duplicate SIGINT listener registered here); input-stream EOF/close
    // is likewise treated as a deny, to avoid hanging.
    activePromptDeny = deny;
    rl.on("close", deny);
    input.once("close", deny);
    const giveUp = (): void => {
      output.write("\n");
      finish(undefined);
    };
    if (opts.closed?.aborted) return giveUp();
    opts.closed?.addEventListener("abort", giveUp, { once: true });
    const ask = (): void =>
      rl.question(t.approvePrompt(), (answer) => {
        const decision = parseApprovalAnswer(answer);
        if (decision === undefined) ask();
        else finish(decision);
      });
    ask();
  });
}

/**
 * Parse an approval/confirmation answer (trimmed, case-insensitive): `y`/`yes` → allow,
 * `n`/`no` → deny. Anything else is no answer, a bare Enter included: it may have been typed
 * before the question was seen.
 */
export function parseApprovalAnswer(answer: string): ApprovalDecision | undefined {
  const normalized = answer.trim().toLowerCase();
  if (normalized === "y" || normalized === "yes") return "allow";
  if (normalized === "n" || normalized === "no") return "deny";
  return undefined;
}
