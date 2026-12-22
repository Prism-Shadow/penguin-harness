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
import { approvalAnswer, BARE_ENTER, isTerminal, type BareEnter } from "./approval-answer.js";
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
 * Reads away what was typed before the question: nothing reads the terminal while the run goes on,
 * so it keeps those keys, and a `y` meant for the shell would answer a question nobody had seen.
 * True when Ctrl-C was among them (raw mode delivers it as a key), which denies.
 */
async function dropTypeAhead(terminal: ReadStream): Promise<boolean> {
  let interrupted = false;
  const drop = (chunk: Buffer | string): void => {
    if (chunk.toString().includes("\x03")) interrupted = true;
  };
  const wasRaw = terminal.isRaw;
  terminal.setRawMode(true);
  terminal.on("data", drop);
  // An earlier question's readline paused the stream, and a listener alone does not start it again.
  terminal.resume();
  await delay(TYPE_AHEAD_MS);
  terminal.off("data", drop);
  terminal.pause();
  terminal.setRawMode(wasRaw);
  return interrupted;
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

/** What was typed at a question: a line, the first line of a paste, or neither because the input ended or Ctrl-C closed it. */
type Typed = { line: string; pasted: boolean } | null;

/**
 * Asks and reads what is typed. The readline instance is closed after reading; on a pipe, where
 * the next lines may be here already, it reads on until one of them answers.
 */
function readTyped(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
  t: ApprovalMessages,
  bareEnter: BareEnter,
): Promise<Typed> {
  const rl = createInterface({ input, output });
  return new Promise<Typed>((resolve) => {
    // Only the first of these counts; closing the readline after a line comes back here.
    const finish = (typed: Typed): void => {
      resolve(typed);
      rl.close();
    };
    // Ctrl-C at the question is turned into a "deny" via run's global SIGINT calling
    // denyActivePrompt (no duplicate SIGINT listener registered here); input-stream EOF/close is
    // likewise treated as a deny, to avoid hanging.
    const deny = (): void => finish(null);
    activePromptDeny = deny;
    rl.on("close", () => {
      // Only clear our own slot: even under concurrent prompts (upstream already serializes
      // this; this is a defensive check), don't clobber someone else's deny hook.
      if (activePromptDeny === deny) activePromptDeny = null;
      resolve(null);
    });
    const ask = (): void =>
      rl.question(t.approvePrompt(bareEnter), (line) => {
        if (isTerminal(input)) {
          void moreBehind(rl).then((pasted) => {
            // What follows is written on a row of its own, not behind the end of the paste.
            if (pasted && rl.line !== "") output.write("\n");
            finish({ line, pasted });
          });
        } else if (approvalAnswer(line, bareEnter) !== null) {
          finish({ line, pasted: false });
        } else {
          output.write(`${t.approveUnclear()}\n`);
          ask();
        }
      });
    ask();
  });
}

/**
 * One-off interactive approval Q&A (for non-persistent REPL scenarios like `run`). The pending
 * tool call has already been streamed above.
 *
 * On a terminal, what was typed before the question is no answer to it, at the first question of a
 * run and at every later one. A line that is neither yes nor no is said to be so and the question
 * comes again (approval-answer.ts), and so is a paste, whatever its lines say: they were written
 * for something else. Asked again, Enter alone answers nothing.
 *
 * On a pipe, each line is an answer in turn.
 *
 * Input-stream EOF/close is treated as a deny, for this call and for every later one: an input
 * that has ended can answer nothing more. Ctrl-C while waiting is collapsed to a deny by the caller
 * (run) via `denyActivePrompt`.
 */
export async function promptApproval(opts: PromptApprovalOptions = {}): Promise<ApprovalDecision> {
  // The caller's stream, or the terminal's, which this prompt releases once it is answered.
  const terminal = opts.input === undefined ? terminalInput() : null;
  const input: NodeJS.ReadableStream = terminal?.stream ?? opts.input ?? process.stdin;
  const output = opts.output ?? process.stdout;
  const t = opts.t ?? defaultApprovalMessages();
  try {
    for (let bareEnter = BARE_ENTER; ; bareEnter = "ask") {
      if (!hasEnded(input) && isTerminal(input) && (await dropTypeAhead(input as ReadStream))) {
        return "deny";
      }
      // A stream that ended under an earlier question says so only once: a new readline on it
      // would wait for an end that has already been.
      if (hasEnded(input)) return "deny";
      const typed = await readTyped(input, output, t, bareEnter);
      if (typed === null) return "deny";
      const decision = typed.pasted ? null : approvalAnswer(typed.line, bareEnter);
      if (decision !== null) return decision;
      output.write(`${t.approveUnclear()}\n`);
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
