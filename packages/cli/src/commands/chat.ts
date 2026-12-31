/**
 * `penguin chat` — interactive REPL over the server.
 *
 *   penguin chat [--project-id <id>] [--agent-id <id>] [--workspace <path>]
 *                [--model-id <id> --provider <group>] [--approve <mode>]
 *                [--thinking <level>] [--resume [sessionId]] [--verbose] [--tui] [--server <url>]
 *
 * The REPL machinery (persistent readline, bracketed paste, the Ctrl-C state machine)
 * is unchanged; the conversation itself, its Session and its requests are chat-session.ts. Every
 * run of the Session is shown, whoever started it: the prompt makes way while one runs and comes
 * back when it ends.
 * `/goal[:<budget>] <objective>` runs goal mode; `/compact` POSTs a compaction and
 * renders its progress; `/clear` starts over, the next message creating a fresh Session;
 * `/thinking` shows or re-pins the Session's thinking level; `/switch-model <provider>
 * <model_id>` switches the Session's model in place (compacting on the current model
 * first) and bare `/switch-model` shows the current one; `/verbose` toggles tool-output
 * collapsing (display only); `/exit` or `/quit` exits, during a run too, which then goes on
 * on the server. Typing while a run is followed steers it (delivered between turns); Ctrl-C
 * during a run POSTs /abort.
 *
 * The banner shows the agent, Workspace and model a new chat's Session will have, and — read from
 * the Project's models (model-readiness.ts) — a line under it when that model cannot run (no
 * default model, a model the Project does not configure, no API key), naming the `penguin config`
 * command that fixes it.
 *
 * `--resume` reuses an existing Session (full id or unique fragment; omitted = the
 * agent's most recent Session) and first renders its history from GET /messages; it
 * takes no model flags — `/switch-model` changes the model inside the chat. A Session still
 * running then (the terminal that started its Task closed, or another surface started one)
 * needs nothing of its own: the view joins the run under way and the chat follows it before
 * its first prompt, as it follows any run.
 * Ctrl-C behavior (state-dependent): buffer has content -> clear it; awaiting approval
 * -> deny; running -> abort the current turn, or leave the chat while the server is away; empty
 * buffer -> y/N exit confirmation.
 * Docs: /docs/cli § "penguin chat".
 */
import { clearLine, createInterface, cursorTo, type Interface, type Key } from "node:readline";
import type { Command } from "commander";
import type { ApprovalDecision } from "@prismshadow/penguin-core";
import { buildInfo } from "@prismshadow/penguin-core";

import type { Messages } from "@prismshadow/penguin-server/cli";
import {
  APPROVAL_READING_MS,
  parseApprovalAnswer,
  resolveApprovalMode,
  connectionLabel,
  resolveConnection,
  ServerClient,
  terminalInput,
} from "@prismshadow/penguin-server/cli";
import { ChatSession } from "../chat-session.js";
import { StreamRenderer, dim, renderHistory } from "../render.js";
import { resolveThinkingLevel } from "../thinking-command.js";
import { LineComposer, PasteFilter } from "../input.js";
import type { ApprovalPrompt } from "../server-task.js";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { CliCommandCode, CliCommandProgram } from "@prismshadow/penguin-core/cli";

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;
export type ChatState = "idle" | "running" | "approving" | "confirming-exit";

/** What the prompt answers when a run starts while it waits: the main loop follows it.
 *
 * A registry key: the CLI process can load this command module's package twice (a direct link
 * and a pnpm virtual-store copy), and the sentinel must stay identical across every copy. */
const BUSY = Symbol.for("penguin-harness.cli.chat.busy");

export type SigintAction = "deny" | "abort" | "clear" | "confirm-exit" | "exit";

/** Pure decision: current state + whether the input buffer is non-empty -> the action Ctrl-C should perform. */
export function decideSigint(state: ChatState, hasBufferedInput: boolean): SigintAction {
  if (state === "approving") return "deny";
  if (state === "running") return "abort";
  if (state === "confirming-exit") return "exit";
  return hasBufferedInput ? "clear" : "confirm-exit";
}

interface RlInternals {
  line: string;
  cursor: number;
  _refreshLine?: () => void;
}

const MAIN_PROMPT = "> ";
const CONT_PROMPT = "… ";

/**
 * Semantic prompt marks (OSC 133, the FinalTerm sequences shells emit for shell integration):
 * `A` where the main prompt starts, `B` where input starts after it, `C` when a submitted
 * prompt's turn starts, `D;<0|1>` when it ends (1 = it ended in an error). Terminals that know
 * them can jump between prompts and select a turn's output; a host embedding the chat can tell
 * that it is back at its prompt and takes input. Zero-width and ignored by terminals that do
 * not know them; written only when stdin and stdout are both a terminal and `TERM` is not
 * `dumb`. Advisory: model output reaches the terminal unfiltered and can carry them too.
 */
function promptMark(kind: "A" | "B" | "C" | "D", exitCode?: number): string {
  return `\x1b]133;${kind}${exitCode === undefined ? "" : `;${exitCode}`}\x07`;
}

export function registerChatCommand(command: Command, t: Messages): void {
  command
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.common.agentId)
    .option("--workspace <path>", t.common.workspace)
    .option("--model-id <id>", t.common.modelId)
    .option("--provider <group>", t.common.provider)
    .option("--approve <mode>", t.common.approve)
    .option("--thinking <level>", t.common.thinking)
    .option("--resume [sessionId]", t.chat.resume)
    .option("--verbose", t.chat.verbose)
    .option("--tui", t.tui.option)
    .option("--server <url>", t.common.server)
    .action(async (opts) => {
      // The model reference is a pair; both-or-neither (skipped under --resume, which
      // rejects both outright below). Usage errors go to stderr, REPL info to stdout.
      if (opts.resume === undefined && Boolean(opts.modelId) !== Boolean(opts.provider)) {
        process.stderr.write(`${t.error(t.modelRefIncomplete())}\n`);
        process.exitCode = 1;
        return;
      }
      // --resume excludes --workspace and the model pair (the resumed Session keeps its
      // own; /switch-model changes the model inside the chat); checked before any
      // connection is made.
      if (opts.resume !== undefined && (opts.workspace || opts.modelId || opts.provider)) {
        process.stdout.write(`${t.error(t.resumeNoOverride())}\n`);
        process.exitCode = 1;
        return;
      }
      const terminal = process.stdin.isTTY && process.stdout.isTTY && process.env.TERM !== "dumb";
      if (opts.tui && !terminal) {
        process.stderr.write(`${t.error(t.tui.needsTerminal)}\n`);
        process.exitCode = 1;
        return;
      }
      const mode = resolveApprovalMode(opts.approve, t);
      const flagThinking = resolveThinkingLevel(opts.thinking, t);
      // Tool-output collapsing (display only; the Trace keeps everything): on by default,
      // `--verbose` starts with full output, `/verbose` toggles it mid-chat.
      let verbose = opts.verbose === true;
      const out = process.stdout;

      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);

      const about = {
        client,
        t,
        projectId: opts.projectId,
        agentId: opts.agentId,
        resume: opts.resume,
        workspace: opts.workspace,
        modelId: opts.modelId,
        provider: opts.provider,
        ...(opts.approve !== undefined ? { approvalMode: mode } : {}),
        ...(flagThinking ? { thinkingLevel: flagThinking } : {}),
      };
      const nothingToResume = (): void => {
        out.write(`${t.error(t.resumeNoSession())}\n`);
        process.exitCode = 1;
      };
      if (opts.tui) {
        // Loaded here alone: plain chat and every other command start without the library.
        const { runTui } = await import("../tui/index.js");
        if (!(await runTui(about, verbose))) nothingToResume();
        return;
      }

      // The chat follows runs it did not start, whose input nobody typed here: echo it.
      const newRenderer = (): StreamRenderer =>
        new StreamRenderer(out, t, {
          collapseToolOutput: !verbose,
          echoInput: true,
          hideInput: () => hideSteeringPrompt(),
        });
      let renderer = newRenderer();

      const chat = await ChatSession.open({
        ...about,
        screen: {
          out,
          renderer: () => renderer,
          approvalPrompt: (tc, closed) => interactivePrompt(tc, closed),
          onBusy: () => onBusy(),
          turnBegan: () => {
            state = "running";
            mark("C");
          },
          turnEnded: (failed) => {
            state = "idle";
            mark("D", failed ? 1 : 0);
          },
          cleared: () => {
            renderer = newRenderer();
          },
          unsent: (text, first) => {
            if (!first) return;
            kept = text;
            out.write(`${dim(t.chatMessageKept())}\n`);
          },
        },
      });
      if (chat === null) {
        nothingToResume();
        return;
      }

      const notice = chat.readinessNotice;
      out.write(
        `${t.header(
          "chat",
          buildInfo().describe,
          chat.agentId,
          chat.workspace,
          chat.modelId,
          connectionLabel(client.conn),
        )}\n` +
          (notice !== null ? `${notice}\n` : "") +
          (chat.session === null ? `${dim(t.chatNewConversation())}\n` : "") +
          `${t.chatHints()}\n`,
      );
      // On resume, first render the history messages of the current context (full
      // messages, same endpoint the Web history uses), then proceed to regular input. A run
      // still under way comes after them (the view draws it once started, below) and is
      // followed before the first prompt.
      if (chat.session !== null) {
        const { sessionId } = chat.session;
        const joined = await chat.join();
        out.write(`${t.resumedBanner(sessionId, joined.count)}\n`);
        renderHistory(joined.messages, out, t, {
          collapseToolOutput: !verbose,
          sessionId,
        });
        if (joined.running) {
          if (joined.legacy) out.write(`${dim(t.chatServerTooOld())}\n`);
          out.write(`${dim(t.chatFollowingResumed())}\n`);
          if (joined.omitted > 0) out.write(`${dim(t.chatRunOmitted(joined.omitted))}\n`);
        }
      }

      // TTY: raw mode + bracketed paste + PasteFilter; non-TTY (pipe/test): read stdin directly.
      // The keys come from stdin, or from the console itself where the runtime was given no
      // stdin (the desktop app's launchers on Windows, the server CLI's console-input.ts).
      const input = terminalInput();
      const stdin = input.stream;
      const isTTY = Boolean(stdin.isTTY);
      let pasteFilter: PasteFilter | null = null;
      let inputStream: NodeJS.ReadableStream = stdin;
      if (isTTY) {
        stdin.setRawMode(true);
        out.write("\x1b[?2004h");
        pasteFilter = new PasteFilter();
        stdin.pipe(pasteFilter);
        inputStream = pasteFilter;
      }

      const rl = createInterface({
        input: inputStream,
        output: out,
        terminal: isTTY,
      });
      const rli = rl as unknown as RlInternals;
      const composer = new LineComposer();

      // Typing lock: while the user is composing a line mid-run, streamed output must not
      // scribble over it — the renderer holds output while the input buffer is non-empty
      // and flushes once the line is submitted or cleared. TTY only.
      const syncInputHold = (): void => {
        renderer.setInputHold(
          state === "running" && (rli.line.length > 0 || composer.hasPending()),
        );
      };
      let state: ChatState = "idle";
      let steeringVisible = false;
      const showSteeringPrompt = (): void => {
        if (steeringVisible || state !== "running" || !chat.acceptsSteering || !isTTY || !out.isTTY)
          return;
        renderer.setInputHold(true);
        steeringVisible = true;
        rl.setPrompt(t.steerPrompt());
        rl.prompt(true);
      };
      // Let readline erase its own wrapped rows. The draft and its cursor survive a
      // run ending or an approval temporarily taking the terminal.
      const hideSteeringPrompt = (): (() => void) | undefined => {
        if (!steeringVisible) return;
        steeringVisible = false;
        const { line, cursor } = rli;
        rli.line = "";
        rli.cursor = 0;
        rl.setPrompt("");
        rl.prompt(true);
        rli.line = line;
        rli.cursor = cursor;
        return showSteeringPrompt;
      };
      if (isTTY) {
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
            showSteeringPrompt();
          }
        });
        inputStream.on("keypress", () => {
          if (rli.line.length === 0 && !composer.hasPending()) hideSteeringPrompt();
          syncInputHold();
        });
      }

      let closed = false;
      // The marks are output: a TTY stdin is not enough when stdout is redirected to a file or
      // a pipe, or the terminal is a dumb one.
      const marksOn = isTTY && out.isTTY === true && process.env.TERM !== "dumb";
      const mark = (kind: "A" | "B" | "C" | "D", exitCode?: number): void => {
        if (marksOn) out.write(promptMark(kind, exitCode));
      };
      let pendingLine: ((line: string | null | typeof BUSY) => void) | null = null;
      let pendingApproval: ((decision: ApprovalDecision | undefined) => void) | null = null;
      /** The call that waits has been on the screen long enough to be read. */
      let approvalReadable = false;
      /**
       * A message that was not sent because its Session could not be created: offered again at
       * the next prompt — back in the input line on a terminal (a multi-line one waiting in the
       * composer, like a paste), else sent by the next empty line.
       */
      let kept: string | null = null;

      const cleanup = () => {
        if (!isTTY) return;
        try {
          out.write("\x1b[?2004l");
        } catch {
          /* ignore */
        }
        try {
          stdin.setRawMode(false);
        } catch {
          /* ignore */
        }
        try {
          if (pasteFilter) stdin.unpipe(pasteFilter);
        } catch {
          /* ignore */
        }
        try {
          stdin.pause();
        } catch {
          /* ignore */
        }
        // A console input opened for the chat would keep the process alive: closed here.
        try {
          input.release();
        } catch {
          /* ignore */
        }
      };
      process.once("exit", cleanup);

      if (pasteFilter) {
        // A paste is message text whether or not a Task runs: it waits in the composer for
        // Enter, which sends it as the next prompt or, mid-run, as steering, the same as a
        // typed line. It is never an answer: the exit confirmation takes none, an approval
        // waits for the message.
        pasteFilter.on("paste", (text: string) => {
          if (state === "confirming-exit") return;
          const { lineCount, normalized } = composer.pushPaste(text);
          if (lineCount === 0) return;
          if (state === "approving") state = "running";
          if (state === "running") {
            // Through the renderer, which finishes an open streamed line first; the hold then
            // keeps further output off the pasted text until it is sent.
            showSteeringPrompt();
            if (steeringVisible) out.write(`${normalized}\n`);
            else renderer.printLine(normalized);
            syncInputHold();
          } else {
            out.write(`${normalized}\n`);
          }
          rl.setPrompt(CONT_PROMPT);
          rl.prompt();
        });
      }

      /**
       * A run started while the chat waits at its prompt — another surface's, or a message that
       * waited behind a compaction: the prompt makes way (a half-typed line stays, holding the
       * output until it is sent) and the waiting askLine hands the run to the main loop.
       */
      const onBusy = (): void => {
        if (state !== "idle" || pendingLine === null) return;
        state = "running";
        if (rli.line.length === 0 && !composer.hasPending()) {
          if (isTTY) {
            cursorTo(out, 0);
            clearLine(out, 0);
          } else {
            out.write("\n");
          }
        }
        if (rli.line.length > 0 || composer.hasPending()) showSteeringPrompt();
        syncInputHold();
        const resolve = pendingLine;
        pendingLine = null;
        resolve(BUSY);
      };

      rl.on("line", (line) => {
        if (state === "confirming-exit") {
          if (parseApprovalAnswer(line) === "allow") {
            rl.close();
          } else {
            state = "idle";
            composer.reset();
            out.write("\n");
            rl.setPrompt(MAIN_PROMPT);
            rl.prompt();
          }
          return;
        }
        if (state === "idle" && pendingLine) {
          const { message } = composer.pushTypedLine(line);
          if (message === undefined) {
            // Continuation: show the continuation prompt and keep waiting.
            rl.setPrompt(CONT_PROMPT);
            rl.prompt();
          } else {
            const resolve = pendingLine;
            pendingLine = null;
            resolve(message);
          }
          return;
        }
        if (state === "approving" && pendingApproval) {
          state = "running";
          const decision = parseApprovalAnswer(line);
          if (decision !== undefined) {
            const resolve = pendingApproval;
            pendingApproval = null;
            resolve(decision);
            return;
          }
          // No answer: a message to the run, below, which asks again.
        }
        // running: a non-empty message becomes a steering message for the running Task, a
        // paste waiting in the composer included (this Enter sends it whole).
        if (state === "running") {
          // Readline has committed this line and moved the cursor to the next row.
          steeringVisible = false;
          const { message } = composer.pushTypedLine(line);
          if (message === undefined) {
            if (isTTY && out.isTTY && chat.acceptsSteering) showSteeringPrompt();
            else {
              rl.setPrompt(CONT_PROMPT);
              rl.prompt();
            }
            return;
          }
          const text = message.trim();
          // Leaving: the subscription ends, the run goes on on the server.
          if (text === "/exit" || text === "/quit") {
            rl.close();
            return;
          }
          if (text.length > 0) chat.steer(text);
          if (pendingApproval && approvalReadable) askApproval();
        }
      });

      rl.on("SIGINT", () => {
        const hasBuffer = rli.line.length > 0 || composer.hasPending();
        const action = decideSigint(pendingApproval ? "approving" : state, hasBuffer);
        if (action === "deny") {
          closeApproval("deny");
        } else if (action === "abort") {
          if (chat.away) {
            out.write("\n");
            rl.close();
          } else if (chat.abort()) {
            out.write(`\n${t.taskInterrupted()}\n`);
          }
        } else if (action === "clear") {
          composer.reset();
          rl.setPrompt(MAIN_PROMPT);
          clearCurrentLine(rl, rli, out);
        } else if (action === "confirm-exit") {
          state = "confirming-exit";
          rli.line = "";
          rli.cursor = 0;
          out.write("\n");
          rl.setPrompt(t.confirmExit());
          rl.prompt();
        } else {
          out.write("\n");
          rl.close();
        }
      });

      rl.on("close", () => {
        closed = true;
        chat.leave();
        if (pendingLine) {
          const resolve = pendingLine;
          pendingLine = null;
          resolve(null);
        }
      });

      /** The next line typed at the prompt; null once closed; BUSY when a run starts meanwhile. */
      const askLine = (): Promise<string | null | typeof BUSY> =>
        new Promise((resolve) => {
          if (closed) {
            resolve(null);
            return;
          }
          if (chat.busy) {
            resolve(BUSY);
            return;
          }
          state = "idle";
          pendingLine = resolve;
          // A message whose Session could not be created comes back on a terminal: a multi-line
          // one waits in the composer like a paste (shown again, under the continuation prompt),
          // a one-line one goes back into the input line below.
          if (kept !== null && isTTY && kept.includes("\n")) {
            composer.pushPaste(kept);
            out.write(`\n${kept}`);
            kept = null;
          }
          // A paste made while the Task ran and not sent yet stays, under the continuation
          // prompt: the next Enter sends it as this prompt.
          if (composer.hasPending()) {
            out.write("\n");
            rl.setPrompt(CONT_PROMPT);
            rl.prompt();
            return;
          }
          composer.reset();
          out.write("\n");
          mark("A");
          rl.setPrompt(MAIN_PROMPT);
          rl.prompt(true);
          mark("B");
          if (kept !== null && isTTY) {
            const message = kept;
            kept = null;
            rl.write(message);
          }
        });

      const askApproval = (): void => {
        if (closed) return;
        state = "approving";
        rl.setPrompt(t.approvePrompt());
        rl.prompt();
      };

      /** Ends the open question without a line: Ctrl-C denies, a call that needs no answer has none. */
      const closeApproval = (decision?: ApprovalDecision): void => {
        const resolve = pendingApproval;
        if (resolve === null) return;
        pendingApproval = null;
        state = "running";
        // Text under way stays, under the steering prompt the renderer draws around.
        if (rli.line.length > 0 || composer.hasPending()) showSteeringPrompt();
        else out.write("\n");
        resolve(decision);
      };

      // Interactive approval prompt: reuses the persistent readline; the tool call is
      // already rendered above via streaming, so it is not re-rendered here. A line begun before the
      // call could be read is a message, whatever it reads once entered: it stays in place and the
      // question waits for its Enter (the line handler asks then).
      const interactivePrompt: ApprovalPrompt = (_tc, closed) =>
        new Promise((resolve) => {
          pendingApproval = resolve;
          approvalReadable = false;
          state = "running";
          closed.addEventListener("abort", () => closeApproval());
          const draft = (): boolean => rli.line.length > 0 || composer.hasPending();
          if (draft()) {
            out.write(`${dim(t.approvalAfterLine())}\n`);
            showSteeringPrompt();
          }
          const open = (): void => {
            if (pendingApproval !== resolve) return;
            approvalReadable = true;
            if (!draft()) askApproval();
          };
          // The lines of a pipe are its answers, however early they came.
          if (isTTY) setTimeout(open, APPROVAL_READING_MS);
          else open();
        });

      try {
        // The resumed Session's view draws the run under way, if any, and follows from here.
        chat.start();
        for (;;) {
          const line = await askLine();
          if (line === null) break;
          if (line === BUSY) {
            await chat.follow();
            continue;
          }
          let text = line.trim();
          // A message that was not sent goes again on an empty line where it could not be put
          // back into the input line (a pipe); a non-empty line replaces it.
          if (text.length === 0 && kept !== null) text = kept;
          kept = null;
          if (text === "/exit" || text === "/quit") break;
          if (text.length === 0) continue;

          if (text === "/verbose") {
            verbose = !verbose;
            renderer.setCollapseToolOutput(!verbose);
            out.write(`${verbose ? t.verboseOn() : t.verboseOff()}\n`);
            continue;
          }
          await chat.submit(text);
        }
      } finally {
        chat.close();
        rl.close();
        cleanup();
        process.removeListener("exit", cleanup);
        // On exit, print a dimmed resume command example; skipped when the Session has
        // no history yet (nothing to resume), and when there is no Session at all. The
        // Session itself lives on the server. Through the renderer, which ends a line a run
        // left open (`/exit` mid-reply).
        const hint = chat.resumeHint;
        if (hint !== null) renderer.printLine(hint);
      }
    });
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

/** `penguin chat`. */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.chat",
        key: "chat",
        summary: {
          en: "Open the interactive REPL",
          zh: "打开交互式 REPL",
        },
      },
    ],
  },
})
export class ChatCommand {
  @Bind("cli.chat") command!: CliCommandCode<Messages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerChatCommand(node(command), ctx.messages);
      },
    };
  }
}
