/**
 * Readline REPL frontend for `penguin chat`: wires `InteractiveSession` (UI-neutral session
 * lifecycle and commands), `StreamRenderer`, `ApprovalGate`, and `ReplTerminal` together.
 */
import { buildInfo } from "@prismshadow/penguin-core";
import type { TaskCreateResponse } from "@prismshadow/penguin-server/api";
import type { Messages } from "@prismshadow/penguin-server/cli";
import { StreamRenderer, dim, renderHistory } from "@prismshadow/penguin-cli-runtime/render";
import { ApprovalGate } from "@prismshadow/penguin-cli-runtime/interactive/approval";
import { bootstrapInteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/bootstrap";
import {
  describeInteractiveError,
  InteractiveSession,
} from "@prismshadow/penguin-cli-runtime/interactive/session";
import {
  controlName,
  formatThinkingOutcome,
  parseSlashCommand,
} from "@prismshadow/penguin-cli-runtime/interactive/slash-commands";
import type {
  InteractiveLaunchOptions,
  TurnOutcome,
} from "@prismshadow/penguin-cli-runtime/interactive/types";
import type { ModelTarget } from "@prismshadow/penguin-cli-runtime/switch-model-command";
import { BUSY, ReplTerminal } from "./terminal.js";

/** Formats one failed interactive API call into localized terminal lines. */
function formatErrorLines(err: unknown, t: Messages): string[] {
  const info = describeInteractiveError(err);
  return [t.error(info.message), ...(info.serverTooOld ? [dim(t.chatServerTooOld())] : [])];
}

/** Runs the interactive readline chat REPL over the server. */
export async function runChatRepl(opts: InteractiveLaunchOptions, t: Messages): Promise<void> {
  // Tool-output collapsing (display only; the Trace keeps everything): on by default,
  // `--verbose` starts with full output, `/verbose` toggles it mid-chat.
  let verbose = opts.verbose;
  const out = process.stdout;

  const boot = await bootstrapInteractiveSession(opts, t);
  if (!boot.ok) {
    out.write(`${t.error(t.resumeNoSession())}\n`);
    process.exitCode = 1;
    return;
  }

  let terminal: ReplTerminal | null = null;
  const approvalGate = new ApprovalGate();

  // The chat follows runs it did not start, whose input nobody typed here: echo it.
  const newRenderer = (): StreamRenderer =>
    new StreamRenderer(out, t, {
      collapseToolOutput: !verbose,
      echoInput: true,
      hideInput: () => terminal?.hideSteeringPrompt(),
    });
  let renderer = newRenderer();

  const session = new InteractiveSession(boot.bootstrap, t, {
    renderer: () => renderer,
    approvalPrompt: (tc, cancelled) => terminal!.promptApproval(tc, cancelled),
    out,
    onBusy: () => terminal?.onBusy(),
    onExpectInput: (text) => renderer.expectInput(text),
    onCompactEnd: (elapsedMs) => renderer.endCompact(elapsedMs),
    onReset: () => {
      renderer = newRenderer();
    },
  });

  const { banner } = session;
  out.write(
    `${t.header(
      "chat",
      buildInfo().describe,
      banner.agentId,
      banner.workspace,
      banner.modelDisplay,
      banner.connectionLabel,
    )}\n` +
      (banner.readinessNotice !== null ? `${banner.readinessNotice}\n` : "") +
      (banner.isNewConversation ? `${dim(t.chatNewConversation())}\n` : "") +
      `${t.chatHints()}\n`,
  );

  // On resume, first render the history messages of the current context (full messages, same
  // endpoint the Web history uses), then proceed to regular input. A run still under way comes
  // after them (the view draws it once started, below) and is followed before the first prompt.
  if (boot.bootstrap.resumed && session.session !== null) {
    const joined = await session.attachResumed();
    out.write(`${t.resumedBanner(session.session.sessionId, joined.count)}\n`);
    renderHistory(joined.messages, out, t, {
      collapseToolOutput: !verbose,
      sessionId: session.session.sessionId,
    });
    if (joined.running) {
      if (joined.legacy) out.write(`${dim(t.chatServerTooOld())}\n`);
      out.write(`${dim(t.chatFollowingResumed())}\n`);
      if (joined.omitted > 0) out.write(`${dim(t.chatRunOmitted(joined.omitted))}\n`);
    }
  }

  const writeError = (err: unknown): void => {
    out.write(`\n${formatErrorLines(err, t).join("\n")}\n`);
  };

  const reportPostResult = (text: string, response: TaskCreateResponse): void => {
    if (response.steered === true) {
      renderer.printSubmissionResult(dim(t.steerQueued(text)));
    } else if (response.queued === true) {
      renderer.printSubmissionResult(dim(t.messageQueued(text)));
    }
  };

  const reportTurnOutcome = (outcome: TurnOutcome): boolean => {
    if (outcome.status === "completed") return false;
    if (outcome.status === "session_create_failed") {
      out.write(
        `\n${t.error(outcome.error instanceof Error ? outcome.error.message : String(outcome.error))}\n`,
      );
      out.write(`${dim(t.chatMessageKept())}\n`);
      return true;
    }
    writeError(outcome.error);
    if (outcome.messageKept) out.write(`${dim(t.chatMessageKept())}\n`);
    return true;
  };

  // Typed while a run is followed: sent via `steerIfBusy`, never awaited by the prompt. A
  // control is refused, over a pipe too: the notice names it, so no line is lost silently.
  const steer = (text: string): void => {
    const control = controlName(text);
    if (control !== null) {
      renderer.printSubmissionResult(t.controlRefusedMidRun(control));
      return;
    }
    session
      .postMessage(text, { busyMode: "steer" })
      .then((response) => reportPostResult(text, response))
      .catch((err: unknown) => {
        for (const line of formatErrorLines(err, t)) renderer.printSubmissionResult(line);
      });
  };

  terminal = new ReplTerminal({
    out,
    t,
    approvalGate,
    getRenderer: () => renderer,
    isSessionBusy: () => session.busy,
    acceptsSteering: () => session.acceptsSteering,
    getKeptMessage: () => session.keptMessage,
    consumeKeptMessage: () => session.consumeKeptMessage(),
    onRunningSubmit: steer,
    onAbort: () => session.abortActiveTurn(),
  });

  try {
    // The resumed Session's view draws the run under way, if any, and follows from here.
    session.startView();

    for (;;) {
      const line = await terminal.askLine();
      if (line === null) break;
      if (line === BUSY) {
        // A run this chat did not start (still under way when it resumed, or another surface's):
        // followed like one of its own.
        if (session.view === null) continue;
        terminal.setState("running");
        terminal.mark("C");
        let failed = false;
        try {
          await session.followCurrentRun(terminal.closing);
        } catch (err) {
          failed = true;
          writeError(err);
        } finally {
          terminal.setState("idle");
          terminal.mark("D", failed ? 1 : 0);
        }
        continue;
      }

      let text = line.trim();
      // A message that was not sent goes again on an empty line where it could not be put
      // back into the input line (a pipe); a non-empty line replaces it.
      const kept = session.consumeKeptMessage();
      if (text.length === 0 && kept !== null) text = kept;
      if (text.length === 0) continue;

      const command = parseSlashCommand(text);
      if (command?.kind === "exit") break;

      // Instant local commands (no Task runs, state stays idle). Typed mid-run they are refused
      // (`steer`). Before the first message they change what the Session is created with.
      if (command?.kind === "thinking") {
        const outcome = await session.applyThinkingCommand(command.result);
        out.write(`${formatThinkingOutcome(outcome, t).join("\n")}\n`);
        continue;
      }

      let switchTarget: ModelTarget | null = null;
      if (command?.kind === "switch-model") {
        const outcome = session.prepareSwitchModelCommand(command.result);
        switch (outcome.kind) {
          case "usage_error":
            out.write(`${t.error(t.switchModelUsage())}\n`);
            continue;
          case "current":
            out.write(`${t.switchModelCurrent(outcome.label)}\n`);
            continue;
          case "held":
            out.write(`${t.switchModelHeld(outcome.label)}\n`);
            if (outcome.readinessNotice !== null) out.write(`${outcome.readinessNotice}\n`);
            continue;
          case "needs_turn":
            switchTarget = outcome.target;
            break;
        }
      }

      if (command?.kind === "verbose") {
        verbose = !verbose;
        renderer.setCollapseToolOutput(!verbose);
        out.write(`${verbose ? t.verboseOn() : t.verboseOff()}\n`);
        continue;
      }

      if ((command?.kind === "compact" || command?.kind === "clear") && session.session === null) {
        out.write(`${t.chatNoConversation()}\n`);
        continue;
      }

      if (command?.kind === "clear") {
        const cleared = session.clearConversation();
        if (cleared.resumeCommand !== null) {
          out.write(`${dim(t.resumeHint(cleared.resumeCommand))}\n`);
        }
        out.write(`${t.clearDone()}\n`);
        continue;
      }

      terminal.setState("running");
      terminal.mark("C");
      let failed = false;
      try {
        if (command?.kind === "compact") {
          const outcome = await session.compact(terminal.closing);
          if (outcome.kind === "nothing") out.write(`${t.compactNothing()}\n`);
        } else if (switchTarget !== null) {
          const outcome = await session.switchModel(switchTarget, terminal.closing);
          if (outcome.kind === "refused") {
            out.write(`${outcome.message}\n`);
          } else if (outcome.changed) {
            out.write(`${t.switchModelDone(outcome.previousLabel, outcome.currentLabel)}\n`);
          }
        } else if (command?.kind === "goal") {
          if (!command.result.ok) {
            const message =
              command.result.reason === "budget"
                ? t.goalBudgetInvalid(command.result.value)
                : t.goalUsage();
            out.write(`${t.error(message)}\n`);
          } else {
            const outcome = await session.executeGoalTurn(
              command.result.objective,
              command.result.budget,
              text,
              terminal.closing,
            );
            failed = reportTurnOutcome(outcome);
          }
        } else {
          const mode = await session.resolveComposerModeInput(text);
          if (mode.matched) {
            out.write(`${t.composerModeState(mode.command, mode.enabled)}\n`);
            if (!mode.body) continue;
            text = mode.body;
          }
          const outcome = await session.executeMessageTurn(text, terminal.closing, {
            busyMode: "steer",
            onPostResult: (res) => reportPostResult(text, res),
          });
          failed = reportTurnOutcome(outcome);
        }
      } catch (err) {
        failed = true;
        writeError(err);
      } finally {
        terminal.setState("idle");
        terminal.mark("D", failed ? 1 : 0);
      }
    }
  } finally {
    // Only the subscription ends: a run under way goes on on the server.
    session.detach();
    terminal.dispose();
    // On exit, print a dimmed resume command example; skipped when the Session has no history
    // yet (nothing to resume), and when there is no Session at all. The Session itself lives on
    // the server.
    const hintCommand = session.resumeHintCommand();
    if (hintCommand !== null) {
      // Through the renderer, which ends a line a run left open (`/exit` mid-reply).
      renderer.printLine(dim(t.resumeHint(hintCommand)));
    }
  }
}
