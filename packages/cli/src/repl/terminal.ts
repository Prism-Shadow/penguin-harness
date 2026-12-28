/**
 * Readline terminal driver for the `penguin chat` REPL: owns raw mode, bracketed paste
 * (`PasteFilter`), multi-line composition (`LineComposer`), OSC 133 semantic prompt marks,
 * mid-run steering prompt editing with screen-hold coordination, Ctrl-C dispatch, and inline
 * approval prompts.
 */
import { clearLine, createInterface, cursorTo, type Interface, type Key } from "node:readline";
import type { ApprovalDecision, AmspRecord, ToolCallPayload } from "@prismshadow/penguin-core";
import { parseApprovalAnswer, terminalInput, type Messages } from "@prismshadow/penguin-server/cli";
import { endsWithContinuation, LineComposer, PasteFilter } from "../input.js";
import {
  ENTER_AFTER_APPROVAL_MS,
  type ApprovalGate,
} from "@prismshadow/penguin-cli-runtime/interactive/approval";
import { dim } from "@prismshadow/penguin-cli-runtime/render";
import { isExitCommand } from "@prismshadow/penguin-cli-runtime/interactive/slash-commands";
import { decideSigint, type ChatState } from "./sigint.js";

/**
 * What the prompt answers when a run starts while it waits: the main loop follows it.
 *
 * A registry key: the CLI process can load this command module's package twice (a direct link
 * and a pnpm virtual-store copy), and the sentinel must stay identical across every copy.
 */
export const BUSY = Symbol.for("penguin-harness.cli.chat.busy");

export const MAIN_PROMPT = "> ";
export const CONT_PROMPT = "… ";

/** Covers a key pressed just before a question opens, and the first repeat of a held one. */
const EARLY_KEY_MS = 500;

interface RlInternals {
  line: string;
  cursor: number;
  _refreshLine?: () => void;
  _ttyWrite: (text: string | undefined, key?: Key) => void;
}

/** The open approval question, and the message being written that it interrupted. */
interface OpenQuestion {
  /** The message text so far; comes back into the input line once the question is answered. */
  draft: string;
  cursor: number;
  /** Whether the next line may still be the end of that message, so that a bare Enter is no answer. */
  unfinished: boolean;
  /** Whether a line meant for the message has ended during the question. */
  lineEnded: boolean;
  shownAt: number;
  /** Whether the current line was begun within `EARLY_KEY_MS`. */
  early: boolean;
  /** Whether the notice was shown; further early Enters are dropped without another. */
  noticed: boolean;
  /** Decided elsewhere, or its run is over: the next line still belongs to it, without effect. */
  over: boolean;
}

/** Narrow renderer surface needed by the readline terminal layer. */
export interface ReplRendererSink {
  setInputHold(hold: boolean): void;
  printLine(line: string): void;
}

export interface ReplTerminalOptions {
  out: NodeJS.WritableStream;
  t: Messages;
  approvalGate: ApprovalGate;
  getRenderer: () => ReplRendererSink;
  isSessionBusy: () => boolean;
  acceptsSteering: () => boolean;
  getKeptMessage: () => string | null;
  consumeKeptMessage: () => string | null;
  onRunningSubmit: (text: string) => void;
  /** Dispatches abort for the active run; returns true if an active run was aborted. */
  onAbort: () => boolean;
}

/**
 * Semantic prompt marks (OSC 133, the FinalTerm sequences shells emit for shell integration):
 * `A` where the main prompt starts, `B` where input starts after it, `C` when a submitted
 * prompt's turn starts, `D;<0|1>` when it ends (1 = it ended in an error). Terminals that know
 * them can jump between prompts and select a turn's output; a host embedding the chat can tell
 * that it is back at its prompt and takes input. Zero-width and ignored by terminals that do
 * not know them; written only when stdin and stdout are both a terminal and `TERM` is not
 * `dumb`. Advisory: model output reaches the terminal unfiltered and can carry them too.
 */
export function promptMark(kind: "A" | "B" | "C" | "D", exitCode?: number): string {
  return `\x1b]133;${kind}${exitCode === undefined ? "" : `;${exitCode}`}\x07`;
}

/** Clear the current input line and redraw the prompt (Ctrl-C clears the buffer when it has content). */
function clearCurrentLine(rl: Interface, rli: RlInternals, out: NodeJS.WritableStream): void {
  rli.line = "";
  rli.cursor = 0;
  if (typeof rli._refreshLine === "function") {
    rli._refreshLine();
  } else {
    out.write("\r\x1b[K");
    rl.prompt(true);
  }
}

export class ReplTerminal {
  readonly closing: Promise<void>;

  private readonly out: NodeJS.WritableStream & { isTTY?: boolean };
  private readonly t: Messages;
  private readonly input: ReturnType<typeof terminalInput>;
  private readonly stdin: ReturnType<typeof terminalInput>["stream"];
  private readonly isTTY: boolean;
  private readonly marksOn: boolean;
  private readonly pasteFilter: PasteFilter | null;
  private readonly rl: Interface;
  private readonly rli: RlInternals;
  private readonly composer = new LineComposer();
  private readonly cleanupFn: () => void;

  private state: ChatState = "idle";
  private steeringVisible = false;
  private closed = false;
  private question: OpenQuestion | null = null;
  /** Until then an Enter doesn't count: a question has just opened or closed. */
  private enterFrom = 0;
  private pendingLine: ((line: string | null | typeof BUSY) => void) | null = null;
  private markClosed: () => void = () => {};

  constructor(private readonly opts: ReplTerminalOptions) {
    this.out = opts.out as NodeJS.WritableStream & { isTTY?: boolean };
    this.t = opts.t;

    // TTY: raw mode + bracketed paste + PasteFilter; non-TTY (pipe/test): read stdin directly.
    // The keys come from stdin, or from the console itself where the runtime was given no
    // stdin (the desktop app's launchers on Windows, the server CLI's console-input.ts).
    this.input = terminalInput();
    this.stdin = this.input.stream;
    this.isTTY = Boolean(this.stdin.isTTY);
    this.marksOn = this.isTTY && this.out.isTTY === true && process.env.TERM !== "dumb";

    let inputStream: NodeJS.ReadableStream = this.stdin;
    if (this.isTTY) {
      this.stdin.setRawMode(true);
      this.out.write("\x1b[?2004h");
      this.pasteFilter = new PasteFilter();
      this.stdin.pipe(this.pasteFilter);
      inputStream = this.pasteFilter;
    } else {
      this.pasteFilter = null;
    }

    this.rl = createInterface({
      input: inputStream,
      output: this.out,
      terminal: this.isTTY,
    });
    this.rli = this.rl as unknown as RlInternals;

    this.closing = new Promise<void>((resolve) => {
      this.markClosed = resolve;
    });

    this.cleanupFn = () => this.cleanup();
    process.once("exit", this.cleanupFn);

    this.wireKeypresses(inputStream);
    this.wirePaste();
    this.wireReadlineEvents();
  }

  /** Updates the REPL input state (`idle` / `running` / `approving` / `confirming-exit`). */
  setState(next: ChatState): void {
    this.state = next;
  }

  /** Emits an OSC 133 semantic prompt mark when running on a capable terminal. */
  mark(kind: "A" | "B" | "C" | "D", exitCode?: number): void {
    if (this.marksOn) this.out.write(promptMark(kind, exitCode));
  }

  /**
   * Lets readline erase its own wrapped rows so streamed output or an approval prompt can take
   * the screen cleanly. Returns a restore callback that re-displays the steering prompt.
   */
  hideSteeringPrompt = (): (() => void) | undefined => {
    if (!this.steeringVisible) return;
    this.steeringVisible = false;
    const { line, cursor } = this.rli;
    this.rli.line = "";
    this.rli.cursor = 0;
    this.rl.setPrompt("");
    this.rl.prompt(true);
    this.rli.line = line;
    this.rli.cursor = cursor;
    return this.showSteeringPrompt;
  };

  /**
   * Called synchronously when a run starts while the chat waits at its prompt (another surface's
   * run, or a queued message starting behind compaction): clears an empty prompt or transitions
   * a half-typed draft to the steering prompt, then hands the run to the main loop.
   */
  onBusy = (): void => {
    if (this.state !== "idle" || this.pendingLine === null) return;
    this.state = "running";
    if (this.rli.line.length === 0 && !this.composer.hasPending()) {
      if (this.isTTY) {
        cursorTo(this.out, 0);
        clearLine(this.out, 0);
      } else {
        this.out.write("\n");
      }
    }
    if (this.rli.line.length > 0 || this.composer.hasPending()) this.showSteeringPrompt();
    this.syncInputHold();
    const resolve = this.pendingLine;
    this.pendingLine = null;
    resolve(BUSY);
  };

  /** The next line typed at the prompt; null once closed; `BUSY` when a run starts meanwhile. */
  askLine(): Promise<string | null | typeof BUSY> {
    return new Promise((resolve) => {
      if (this.closed) {
        resolve(null);
        return;
      }
      if (this.opts.isSessionBusy()) {
        resolve(BUSY);
        return;
      }
      this.state = "idle";
      this.steeringVisible = false;
      this.pendingLine = resolve;

      // A message whose Session could not be created comes back on a terminal: a multi-line
      // one waits in the composer like a paste (shown again, under the continuation prompt),
      // a one-line one goes back into the input line below.
      const kept = this.opts.getKeptMessage();
      if (kept !== null && this.isTTY && kept.includes("\n")) {
        this.opts.consumeKeptMessage();
        this.composer.pushPaste(kept);
        this.out.write(`\n${kept}`);
      }
      // A paste made while the Task ran and not sent yet stays, under the continuation
      // prompt: the next Enter sends it as this prompt.
      if (this.composer.hasPending()) {
        this.out.write("\n");
        this.rl.setPrompt(CONT_PROMPT);
        this.rl.prompt();
        return;
      }
      this.composer.reset();
      this.out.write("\n");
      this.mark("A");
      this.rl.setPrompt(MAIN_PROMPT);
      this.rl.prompt(true);
      this.mark("B");
      if (this.isTTY) {
        const inlineKept = this.opts.consumeKeptMessage();
        if (inlineKept !== null) this.rl.write(inlineKept);
      }
    });
  }

  /**
   * Interactive approval prompt: reuses the persistent readline while preserving any mid-run
   * steering draft and cursor across the question.
   */
  promptApproval = (
    tc: AmspRecord<ToolCallPayload>,
    cancelled: AbortSignal,
  ): Promise<ApprovalDecision> => {
    const question: OpenQuestion = {
      draft: this.rli.line,
      cursor: this.rli.cursor,
      unfinished: this.rli.line.length > 0 || this.composer.hasPending(),
      lineEnded: false,
      shownAt: 0,
      early: false,
      noticed: false,
      over: false,
    };
    this.question = question;
    this.state = "approving";
    const decision = this.opts.approvalGate.request(tc, {
      onBeforeResolve: () => {
        this.question = null;
        this.enterFrom = performance.now() + ENTER_AFTER_APPROVAL_MS;
        this.state = "running";
        this.rli.line = question.draft;
        this.rli.cursor = question.cursor;
        // A paste still waiting for Enter holds output again before the screen unlocks
        // and drains what queued during the question.
        this.syncInputHold();
      },
      onAfterResolve: () => {
        if (question.draft.length > 0 || this.composer.hasPending()) {
          queueMicrotask(this.showSteeringPrompt);
        }
      },
    });
    this.ask(question);
    cancelled.addEventListener("abort", () => {
      if (this.isTTY && this.question === question && !this.closed) this.markOver(question);
    });
    return decision;
  };

  /**
   * Says that the open question needs no answer any more. It stays until a line comes: one that is
   * already on its way must not answer the next question, which nobody has read yet.
   */
  private markOver(question: OpenQuestion): void {
    question.over = true;
    const { line, cursor } = this.rli;
    this.rli.line = "";
    this.rli.cursor = 0;
    this.rl.prompt(true);
    this.out.write(`\n${dim(this.t.approvalOver())}\n`);
    this.rli.line = line;
    this.rli.cursor = cursor;
    this.rl.setPrompt("");
    this.rl.prompt(true);
  }

  private ask(question: OpenQuestion): void {
    question.shownAt = performance.now();
    question.early = false;
    this.enterFrom = question.shownAt + EARLY_KEY_MS;
    this.rli.line = "";
    this.rli.cursor = 0;
    this.rl.setPrompt(question.over ? "" : this.t.approvePrompt());
    this.rl.prompt();
  }

  /**
   * One line entered at the question. Over a pipe every line is the answer. On a terminal `n`
   * denies and `y` allows, unless `y` may belong to a message begun before; an empty line allows
   * when it is neither early nor the end of such a message. Any other line goes back to the
   * message and the question is asked again. A question that is over takes any line, and the
   * answer goes nowhere.
   */
  private answer(line: string): void {
    const question = this.question;
    const over = question?.over === true;
    const allows =
      line.trim().length === 0
        ? over || (!question?.unfinished && performance.now() >= this.enterFrom)
        : parseApprovalAnswer(line, "deny") === "allow" &&
          (over || !(question?.unfinished && question.early));
    const denies = parseApprovalAnswer(line, "allow") === "deny";
    if (!this.isTTY || question === null || allows || denies) {
      this.opts.approvalGate.resolveAnswer(line, "allow");
      return;
    }
    this.keepForMessage(question, line);
    const continues = endsWithContinuation(question.draft);
    if (continues) {
      this.composer.pushTypedLine(question.draft);
      question.draft = "";
      question.cursor = 0;
    }
    question.unfinished = continues;
    if (over) this.opts.approvalGate.deny();
    else this.askAgain(question);
  }

  /**
   * Whether an Enter that comes too early is dropped, before readline ends a line with it. At a
   * question the first empty one gets through, for the notice; a line with text is judged by
   * `answer`. Each dropped Enter starts the wait again, so a held one stays without effect.
   */
  private dropsEnter(): boolean {
    const now = performance.now();
    if (now >= this.enterFrom || this.question?.over) return false;
    if (this.question !== null && (this.rli.line.length > 0 || !this.question.noticed))
      return false;
    this.enterFrom = now + (this.question === null ? ENTER_AFTER_APPROVAL_MS : EARLY_KEY_MS);
    return true;
  }

  /** Puts text typed at the question where the cursor stood in the interrupted message. */
  private keepForMessage(question: OpenQuestion, text: string): void {
    if (text.trim().length === 0) return;
    const before = question.draft.slice(0, question.cursor);
    const joined = `${before}${question.lineEnded && before.length > 0 ? " " : ""}${text}`;
    question.draft = joined + question.draft.slice(question.cursor);
    question.cursor = joined.length;
    question.lineEnded = true;
  }

  private askAgain(question: OpenQuestion): void {
    question.noticed = true;
    if (!question.over) this.out.write(`${dim(this.t.approvalNotAnswered())}\n`);
    this.ask(question);
  }

  /** Closes readline, restores terminal raw mode / bracketed paste, and detaches exit hook. */
  dispose(): void {
    this.rl.close();
    this.cleanup();
    process.removeListener("exit", this.cleanupFn);
  }

  private syncInputHold(): void {
    this.opts
      .getRenderer()
      .setInputHold(
        this.state === "running" && (this.rli.line.length > 0 || this.composer.hasPending()),
      );
  }

  private showSteeringPrompt = (): void => {
    if (
      this.steeringVisible ||
      this.state !== "running" ||
      !this.opts.acceptsSteering() ||
      !this.isTTY ||
      !this.out.isTTY
    ) {
      return;
    }
    this.opts.getRenderer().setInputHold(true);
    this.steeringVisible = true;
    this.rl.setPrompt(this.t.steerPrompt());
    this.rl.prompt(true);
  };

  private wireKeypresses(inputStream: NodeJS.ReadableStream): void {
    if (!this.isTTY) return;
    // In front of readline's own key handling, where the line so far is known.
    const handleKey = this.rli._ttyWrite.bind(this.rl);
    this.rli._ttyWrite = (text, key) => {
      const isEnter = key?.name === "return" || key?.name === "enter";
      if (isEnter && this.dropsEnter()) return;
      if (this.question === null) {
        // Somebody writes on: the next Enter is meant for the message again.
        if (!isEnter && text && /^\P{Cc}/u.test(text)) this.enterFrom = 0;
      } else if (!isEnter && this.rli.line.length === 0) {
        this.question.early = performance.now() - this.question.shownAt < EARLY_KEY_MS;
      }
      handleKey(text, key);
    };
    // Readline echoes a printable key immediately, including keys followed by Enter
    // in the same stdin chunk. Establish the prompt before its keypress listener.
    inputStream.prependListener("keypress", (text: string | undefined, key: Key) => {
      if (
        (text && !key.ctrl && !key.meta && text >= " ") ||
        key.name === "up" ||
        key.name === "down" ||
        key.name === "tab" ||
        (key.ctrl && (key.name === "p" || key.name === "n" || key.name === "y"))
      ) {
        this.showSteeringPrompt();
      }
    });
    inputStream.on("keypress", () => {
      if (this.rli.line.length === 0 && !this.composer.hasPending()) this.hideSteeringPrompt();
      this.syncInputHold();
    });
  }

  private wirePaste(): void {
    if (!this.pasteFilter) return;
    // A paste is message text whether or not a Task runs: it waits in the composer for
    // Enter, which sends it as the next prompt or, mid-run, as steering, the same as a
    // typed line. The exit confirmation takes no paste; one made at an approval question waits
    // for the message, and the question is asked again.
    this.pasteFilter.on("paste", (text: string) => {
      if (this.question !== null) {
        const { lineCount, normalized } = this.composer.pushPaste(text);
        if (lineCount === 0) return;
        this.keepForMessage(this.question, this.rli.line);
        this.question.unfinished = true;
        this.out.write(`\n${normalized}\n`);
        this.askAgain(this.question);
        return;
      }
      if (this.state !== "idle" && this.state !== "running") return;
      this.enterFrom = 0;
      const { lineCount, normalized } = this.composer.pushPaste(text);
      if (lineCount === 0) return;
      if (this.state === "running") {
        // Through the renderer, which finishes an open streamed line first; the hold then
        // keeps further output off the pasted text until it is sent.
        this.showSteeringPrompt();
        if (this.steeringVisible) this.out.write(`${normalized}\n`);
        else this.opts.getRenderer().printLine(normalized);
        this.syncInputHold();
      } else {
        this.out.write(`${normalized}\n`);
      }
      this.rl.setPrompt(CONT_PROMPT);
      this.rl.prompt();
    });
  }

  private wireReadlineEvents(): void {
    this.rl.on("line", (line) => {
      if (this.state === "confirming-exit") {
        if (parseApprovalAnswer(line) === "allow") {
          this.rl.close();
        } else {
          this.state = "idle";
          this.composer.reset();
          this.out.write("\n");
          this.rl.setPrompt(MAIN_PROMPT);
          this.rl.prompt();
        }
        return;
      }
      if (this.state === "idle" && this.pendingLine) {
        const { message } = this.composer.pushTypedLine(line);
        if (message === undefined) {
          // Continuation: show the continuation prompt and keep waiting.
          this.rl.setPrompt(CONT_PROMPT);
          this.rl.prompt();
        } else {
          const resolve = this.pendingLine;
          this.pendingLine = null;
          resolve(message);
        }
        return;
      }
      if (this.state === "approving" && this.opts.approvalGate.isPending) {
        this.answer(line);
        return;
      }
      // running: a non-empty message becomes a steering message for the running Task, a
      // paste waiting in the composer included (this Enter sends it whole).
      if (this.state === "running") {
        // Readline has committed this line and moved the cursor to the next row.
        this.steeringVisible = false;
        const { message } = this.composer.pushTypedLine(line);
        if (message === undefined) {
          if (this.isTTY && this.out.isTTY && this.opts.acceptsSteering()) {
            this.showSteeringPrompt();
          } else {
            this.rl.setPrompt(CONT_PROMPT);
            this.rl.prompt();
          }
          return;
        }
        const text = message.trim();
        if (text.length === 0) return;
        // Leaving: the subscription ends, the run goes on on the server.
        if (isExitCommand(text)) {
          this.rl.close();
          return;
        }
        this.opts.onRunningSubmit(text);
      }
    });

    this.rl.on("SIGINT", () => {
      const hasBuffer = this.rli.line.length > 0 || this.composer.hasPending();
      const action = decideSigint(this.state, hasBuffer);
      if (action === "deny") {
        if (this.opts.approvalGate.isPending) {
          this.out.write("\n");
          this.opts.approvalGate.deny();
        }
      } else if (action === "abort") {
        if (this.opts.onAbort()) {
          this.out.write(`\n${this.t.taskInterrupted()}\n`);
        }
      } else if (action === "clear") {
        this.composer.reset();
        this.rl.setPrompt(MAIN_PROMPT);
        clearCurrentLine(this.rl, this.rli, this.out);
      } else if (action === "confirm-exit") {
        this.state = "confirming-exit";
        this.rli.line = "";
        this.rli.cursor = 0;
        this.out.write("\n");
        this.rl.setPrompt(this.t.confirmExit());
        this.rl.prompt();
      } else {
        this.out.write("\n");
        this.rl.close();
      }
    });

    this.rl.on("close", () => {
      this.closed = true;
      this.markClosed();
      if (this.pendingLine) {
        const resolve = this.pendingLine;
        this.pendingLine = null;
        resolve(null);
      }
    });
  }

  private cleanup(): void {
    if (!this.isTTY) return;
    try {
      this.out.write("\x1b[?2004l");
    } catch {
      /* ignore */
    }
    try {
      this.stdin.setRawMode(false);
    } catch {
      /* ignore */
    }
    try {
      if (this.pasteFilter) this.stdin.unpipe(this.pasteFilter);
    } catch {
      /* ignore */
    }
    try {
      this.stdin.pause();
    } catch {
      /* ignore */
    }
    // A console input opened for the chat would keep the process alive: closed here.
    try {
      this.input.release();
    } catch {
      /* ignore */
    }
  }
}
