/**
 * `penguin chat` — interactive REPL over the server.
 *
 *   penguin chat [--project-id <id>] [--agent-id <id>] [--workspace <path>]
 *                [--model-id <id> --provider <group>] [--approve <mode>]
 *                [--thinking <level>] [--resume [sessionId]] [--verbose] [--server <url>]
 *
 * The REPL machinery (persistent readline, bracketed paste, the Ctrl-C state machine)
 * is unchanged; the transport is the server. Once the chat has a Session it holds one
 * subscription to it (session-view.ts), and every run is shown through it, whoever started
 * it: the prompt makes way while one runs and comes back when it ends. A message is one
 * POST /tasks with `steerIfBusy` — a new Task when idle, steering when a run is under way,
 * the server deciding.
 * `/goal[:<budget>] <objective>` runs goal mode; `/compact` POSTs a compaction and
 * renders its progress; `/clear` starts over, the next message creating a fresh Session;
 * `/thinking` shows or re-pins the Session's thinking level; `/switch-model <provider>
 * <model_id>` switches the Session's model in place (compacting on the current model
 * first) and bare `/switch-model` shows the current one; `/verbose` toggles tool-output
 * collapsing (display only); `/exit` or `/quit` exits, during a run too, which then goes on
 * on the server. Typing while a run is followed steers it (delivered between turns); Ctrl-C
 * during a run POSTs /abort.
 *
 * A new chat creates its Session at the first message, never before: opening the chat and
 * leaving it writes nothing on the server (no Session row, no Trace, no sidebar entry). The
 * banner shows the agent, Workspace and model the Session will have, and — read from the
 * Project's models (model-readiness.ts) — a line under it when that model cannot run (no default
 * model, a model the Project does not configure, no API key), naming the `penguin config` command
 * that fixes it; `/thinking` and `/switch-model` typed before then change what it is created with
 * (a model held that cannot run gets the same line), `/compact` and `/clear`
 * say there is no conversation yet. When creating it fails, the message is kept: the next
 * Enter sends it again. So it is when the server refuses that first message (a 4xx: no goal
 * plugin, no model credential), and the Session just created for it is deleted — it never ran,
 * and left behind it would be an empty conversation in every Web sidebar.
 *
 * `--resume` reuses an existing Session (full id or unique fragment; omitted = the
 * agent's most recent Session) and first renders its history from GET /messages; it
 * takes no model flags — `/switch-model` changes the model inside the chat. A Session still
 * running then (the terminal that started its Task closed, or another surface started one)
 * needs nothing of its own: the view joins the run under way and the chat follows it before
 * its first prompt, as it follows any run.
 * At an approval question only a clear yes allows and a clear no denies (approval-answer.ts in
 * the session library); anything else asks again. A message being typed when the question comes
 * is set aside and comes back after it, with what is pasted at the question; the end of the input
 * denies.
 * Ctrl-C behavior (state-dependent): buffer has content -> clear it; awaiting approval
 * -> deny; running -> abort the current turn; empty buffer -> y/N exit confirmation. While a run
 * is followed and the server is away (session-view.ts), nothing can be denied or aborted: it leaves
 * the chat.
 *
 * Without a terminal and without `--approve`, a new chat whose mode asks (the Project's default,
 * for one) stops at the first call that needs an approval and exits 1, as `penguin run` does.
 * Docs: /docs/cli § "penguin chat".
 */
import { clearLine, createInterface, cursorTo, type Interface, type Key } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import type { Command } from "commander";
import type { ApprovalDecision, ThinkingLevelName } from "@prismshadow/penguin-core";
import { buildInfo } from "@prismshadow/penguin-core";

import type { BareEnter, SessionInfo, Messages } from "@prismshadow/penguin-server/cli";
import {
  answerFrom,
  BARE_ENTER,
  bareEnterOn,
  confirmed,
  SETTLE_MS,
  TYPE_AHEAD_MS,
  resolveApprovalMode,
  ApiError,
  connectionLabel,
  resolveAgentId,
  resolveConnection,
  resolveProjectId,
  resolveSessionRef,
  ServerClient,
  listAgentSessions,
  terminalInput,
} from "@prismshadow/penguin-server/cli";
import type { TaskCreateResponse } from "@prismshadow/penguin-server/api";
import { StreamRenderer, dim, renderHistory } from "../render.js";
import { composerModeCommand } from "../composer-mode-command.js";
import { parseGoalCommand } from "../goal-command.js";
import {
  appliedOnModel,
  parseThinkingCommand,
  resolveThinkingLevel,
  thinkingChoices,
  type ModelThinkingFacts,
} from "../thinking-command.js";
import {
  formatModelLabel,
  parseSwitchModelCommand,
  switchModelRefusal,
  type ModelTarget,
} from "../switch-model-command.js";

import { LineComposer, PasteFilter } from "../input.js";

import {
  callerSessionContext,
  createServerSession,
  getSessionInfo,
  pinThinkingLevel,
  projectModels,
  resolveWorkspace,
} from "../server-session.js";
import { modelReadiness, modelReadinessNotice } from "../model-readiness.js";
import { SessionView, type SessionViewOptions } from "../session-view.js";
import type { ApprovalPrompt } from "../server-task.js";
import { modeAsks, UnaskedApproval } from "../unasked-approval.js";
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

/**
 * What a new chat's Session is created with at the first message: the flags, the calling
 * Session's values inside an agent, and what `/thinking` and `/switch-model` changed since.
 * No model is the Project's default; no level, the agent's configured one.
 */
interface PendingSession {
  workspace: string;
  modelId?: string;
  provider?: string;
  approvalMode?: string;
  thinkingLevel?: ThinkingLevelName;
}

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
  /** The rows of the prompt above the cursor's, which the next refresh goes up. */
  prevRows?: number;
  _refreshLine?: () => void;
}

/**
 * How long nothing is typed before somebody writing a message is taken to have looked up. Longer
 * than the gap between two keys, shorter than reading a question takes.
 */
const TYPING_PAUSE_MS = 400;

/** How long a Ctrl-C tries to reach a server that is away before it leaves the chat. */
const ABORT_WAIT_MS = 1000;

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

export function registerChatCommand(chat: Command, t: Messages): void {
  chat
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.common.agentId)
    .option("--workspace <path>", t.common.workspace)
    .option("--model-id <id>", t.common.modelId)
    .option("--provider <group>", t.common.provider)
    .option("--approve <mode>", t.common.approve)
    .option("--thinking <level>", t.common.thinking)
    .option("--resume [sessionId]", t.chat.resume)
    .option("--verbose", t.chat.verbose)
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
      const mode = resolveApprovalMode(opts.approve, t);
      const flagThinking = resolveThinkingLevel(opts.thinking, t);
      // Tool-output collapsing (display only; the Trace keeps everything): on by default,
      // `--verbose` starts with full output, `/verbose` toggles it mid-chat.
      let verbose = opts.verbose === true;
      const out = process.stdout;

      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const agentId = resolveAgentId(opts.agentId);

      // --resume reuses an existing Session (its own workspace and model). A new chat has
      // none until the first message (see the module doc): `pending` holds what it will be
      // created with, and `session` stays null. `session` is reassigned by /clear and
      // /switch-model after the closures below capture it, so it stays a let.
      let session: SessionInfo | null = null;
      let pending: PendingSession | null = null;
      /**
       * A level the Session created at the first message still has to be pinned to: kept when
       * that pin failed, for the next message to retry.
       */
      let pinAfterCreate: ThinkingLevelName | null = null;
      if (opts.resume !== undefined) {
        let sessionId: string | undefined;
        if (typeof opts.resume === "string") {
          sessionId = await resolveSessionRef(client, projectId, opts.resume, t);
        } else {
          // The agent's most recently active Session (the list leads with it).
          sessionId = (await listAgentSessions(client, projectId, agentId))[0]?.sessionId;
        }
        if (!sessionId) {
          out.write(`${t.error(t.resumeNoSession())}\n`);
          process.exitCode = 1;
          return;
        }
        let resumed = await getSessionInfo(client, sessionId);
        if (opts.approve !== undefined) {
          await client.request("PATCH", `/api/sessions/${resumed.sessionId}`, {
            approvalMode: mode,
          });
        }
        // The thinking level is pinned on the Session (PATCH) and core applies it from the
        // next LLM request — the soft-limited parameter: a mid-context change is allowed,
        // and the /thinking reply advises compacting first since it costs the provider's
        // cached context. `--thinking` under `--resume` pins the existing Session the same
        // way; `/thinking <level>` re-pins.
        if (flagThinking) {
          await pinThinkingLevel(client, resumed.sessionId, flagThinking);
          resumed = { ...resumed, thinkingLevel: flagThinking };
        }
        session = resumed;
      } else {
        // Inside a harness agent, unspecified fields default to the CALLING session's
        // values — the run_subagent inheritance, applied to the CLI surface. Per field:
        // explicit flag > caller value > the plain fallback. `--thinking` (with no flag, the
        // caller's level) pins the Session once created (sticky server-side: it rides every
        // later request of this Session; a subagent it spawns inherits the level its
        // parent's context opened with, not the pin — run_subagent's own argument sets a
        // child's level).
        const { session: caller, approvalMode } = await callerSessionContext(client, t);
        const thinking = flagThinking ?? caller?.thinkingLevel;
        pending = {
          workspace: resolveWorkspace(opts.workspace, caller?.workspace),
          ...(opts.modelId
            ? { modelId: opts.modelId, provider: opts.provider }
            : caller
              ? { modelId: caller.modelId, provider: caller.provider }
              : {}),
          ...(opts.approve !== undefined
            ? { approvalMode: mode }
            : approvalMode !== undefined
              ? { approvalMode }
              : {}),
          ...(thinking ? { thinkingLevel: thinking } : {}),
        };
      }

      // A new chat reads the Project's models: a chat that names no model gets the Project's
      // default — read, not created, for the banner and a bare /switch-model — and whichever model
      // the Session will be created on is checked, so a model that cannot run (no default, not
      // configured, no API key) is said under the banner with the commands that fix it, before a
      // message is typed. The server refuses the first message the same way either way.
      const models = pending !== null ? await projectModels(client, projectId) : undefined;
      const projectDefault =
        pending !== null && pending.modelId === undefined
          ? models === undefined
            ? undefined
            : (models.defaultModel ?? null)
          : undefined;
      const readinessNotice =
        pending !== null && models !== undefined
          ? modelReadinessNotice(
              modelReadiness(
                models,
                pending.modelId !== undefined
                  ? { provider: pending.provider ?? "", modelId: pending.modelId }
                  : undefined,
              ),
              projectId,
              t,
              client.conn.loopback ? undefined : client.conn.baseUrl,
            )
          : null;
      /** What stands for the Project's default when it is not a model: none, or unread. */
      const noModelLabel = (): string =>
        projectDefault === null ? t.chatNoDefaultModel() : t.chatProjectDefaultModel();
      /** The model the conversation is on, or will be created on, as /switch-model labels it. */
      const modelLabel = (): string => {
        if (session !== null) return formatModelLabel(session.provider, session.modelId);
        if (pending?.modelId !== undefined) {
          return formatModelLabel(pending.provider ?? "", pending.modelId);
        }
        return projectDefault
          ? formatModelLabel(projectDefault.provider, projectDefault.modelId)
          : noModelLabel();
      };
      const sessionThinkingLevel = (): string =>
        (session !== null ? session.thinkingLevel : pending?.thinkingLevel) ??
        t.chatThinkingConfigured();
      /**
       * The thinking levels of the model the conversation is on (or will be created on), read
       * from GET models now; undefined where the server reports none (an older server).
       */
      const modelThinking = async (): Promise<ModelThinkingFacts | undefined> => {
        const listed = await projectModels(client, projectId);
        const ref =
          session !== null
            ? { provider: session.provider, modelId: session.modelId }
            : pending?.modelId !== undefined
              ? { provider: pending.provider ?? "", modelId: pending.modelId }
              : listed?.defaultModel;
        if (listed === undefined || ref === undefined) return undefined;
        return listed.models.find((m) => m.provider === ref.provider && m.modelId === ref.modelId)
          ?.thinking;
      };
      /** The line naming what a level applies as on the conversation's model, where it does not list it. */
      const appliedNote = (thinking: ModelThinkingFacts | undefined, level: string): string => {
        const applied = appliedOnModel(thinking, level);
        return applied !== undefined ? `${t.thinkingApplied(level, applied)}\n` : "";
      };

      // The chat follows runs it did not start, whose input nobody typed here: echo it.
      const newRenderer = (): StreamRenderer =>
        new StreamRenderer(out, t, {
          collapseToolOutput: !verbose,
          echoInput: true,
          hideInput: () => hideQuestion() ?? hideSteeringPrompt(),
        });
      let renderer = newRenderer();

      /**
       * The view of the Session the chat is on (session-view.ts): one subscription through which
       * every run is shown, whoever started it. Joined when there is a Session — at once on
       * --resume, at the first message otherwise — and replaced when the chat moves to another.
       */
      const composerModes = new Set<string>();
      let view: SessionView | null = null;
      const viewOptions = (sessionId: string): SessionViewOptions => ({
        client,
        sessionId,
        t,
        renderer: () => renderer,
        approvalPrompt: (tc, asked) => interactivePrompt(tc, asked),
        out,
        onBusy: () => onBusy(),
      });

      out.write(
        `${t.header(
          "chat",
          buildInfo().describe,
          session?.agentId ?? agentId,
          session?.workspace ?? pending?.workspace ?? "",
          session?.modelId ?? pending?.modelId ?? projectDefault?.modelId ?? noModelLabel(),
          connectionLabel(client.conn),
        )}\n` +
          (readinessNotice !== null ? `${readinessNotice}\n` : "") +
          (session === null ? `${dim(t.chatNewConversation())}\n` : "") +
          `${t.chatHints()}\n`,
      );
      // On resume, first render the history messages of the current context (full
      // messages, same endpoint the Web history uses), then proceed to regular input. A run
      // still under way comes after them (the view draws it once started, below) and is
      // followed before the first prompt.
      if (opts.resume !== undefined && session !== null) {
        const { view: joinedView, joined } = await SessionView.join(viewOptions(session.sessionId));
        view = joinedView;
        out.write(`${t.resumedBanner(session.sessionId, joined.count)}\n`);
        renderHistory(joined.messages, out, t, {
          collapseToolOutput: !verbose,
          sessionId: session.sessionId,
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
      /** When a key last came, or the open approval question. */
      let lastKeyAt = 0;
      /** At a question over a message being typed: the keys since are still that message's. */
      let typesOn = false;
      /** Whoever sits here has looked up from that message: they were answering the question that went. */
      let lookedUp = false;
      /** That message, out of the input line until the question is answered. */
      let aside = { line: "", cursor: 0 };
      /** Puts what was typed at the question into that message, where its cursor stood. */
      const typedOn = (text: string): void => {
        const { line, cursor } = aside;
        aside = {
          line: line.slice(0, cursor) + text + line.slice(cursor),
          cursor: cursor + text.length,
        };
      };
      let steeringVisible = false;
      const showSteeringPrompt = (): void => {
        if (
          steeringVisible ||
          state !== "running" ||
          !view?.acceptsSteering ||
          !isTTY ||
          !out.isTTY
        )
          return;
        renderer.setInputHold(true);
        steeringVisible = true;
        rl.setPrompt(t.steerPrompt());
        rl.prompt(true);
      };
      // Let readline erase its own wrapped rows. The draft and its cursor survive a
      // run ending or an approval temporarily taking the terminal.
      const eraseInput = (): void => {
        const { line, cursor } = rli;
        rli.line = "";
        rli.cursor = 0;
        rl.setPrompt("");
        rl.prompt(true);
        rli.line = line;
        rli.cursor = cursor;
      };
      const hideSteeringPrompt = (): (() => void) | undefined => {
        if (!steeringVisible) return;
        steeringVisible = false;
        eraseInput();
        return showSteeringPrompt;
      };
      // A question is asked again below what is printed while it is open: an Enter approves only
      // what stands right above it. Over a pipe nothing can be erased, and it stays there too.
      const hideQuestion = (): (() => void) | undefined => {
        // Behind a yes the question is off the line already.
        if (state !== "approving" || pendingApproval === null || behindYes !== null) return;
        if (isTTY && out.isTTY) eraseInput();
        else out.write("\n");
        return () => {
          rl.setPrompt(t.approvePrompt(bareEnter));
          rl.prompt(true);
        };
      };
      if (isTTY) {
        // Readline echoes a printable key immediately, including keys followed by Enter
        // in the same stdin chunk. Establish the prompt before its keypress listener.
        inputStream.prependListener("keypress", (text: string | undefined, key: Key) => {
          const now = Date.now();
          if (typesOn && now - lastKeyAt >= TYPING_PAUSE_MS) {
            // From here on the keys are an answer; what stands in the line is still the message.
            typesOn = false;
            typedOn(rli.line);
            rli.line = "";
            rli.cursor = 0;
            rl.prompt();
          }
          lastKeyAt = now;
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
      /** Set while a run is followed; SIGINT posts /abort through it exactly once per run. */
      let abortTurn: (() => Promise<unknown>) | null = null;
      let pendingLine: ((line: string | null | typeof BUSY) => void) | null = null;
      let pendingApproval: ((decision: ApprovalDecision | null) => void) | null = null;
      /** What Enter alone does at the open approval question. */
      let bareEnter: BareEnter = BARE_ENTER;
      /** When that question went on the screen, the last time it was asked. */
      let askedAt = 0;
      /** A yes and the lines right behind it, until it is known whether it stood alone. */
      let behindYes: string[] | null = null;
      const askAgain = (why: string): void => {
        out.write(`${why}\n`);
        askedAt = Date.now();
        bareEnter = "ask";
        rl.setPrompt(t.approvePrompt(bareEnter));
        rl.prompt();
      };
      /** A paste at the question is no answer, whatever it says: its text goes to the message. */
      const pastedAtQuestion = (text: string): void => {
        typedOn(text.replace(/[\r\n]+$/, ""));
        // The input line holds one row of plain text; anything else waits in the composer.
        if (/\p{Cc}/u.test(aside.line)) {
          composer.pushPaste(aside.line);
          aside = { line: "", cursor: 0 };
        }
        askAgain(t.approveUnclear());
      };
      /**
       * Approves unless more comes right behind the yes: a terminal without bracketed paste hands
       * over a paste line by line, and its first line answers nothing.
       */
      const approveIfAlone = async (line: string): Promise<void> => {
        const lines = [line];
        behindYes = lines;
        const seen = (): string => `${lines.length}:${rli.line}`;
        let last: string;
        do {
          last = seen();
          await delay(TYPE_AHEAD_MS);
          // Denied, taken back, or part of a paste by now.
          if (behindYes !== lines) return;
        } while (last !== seen());
        behindYes = null;
        const resolve = pendingApproval;
        if (last === "1:") {
          pendingApproval = null;
          resolve?.("allow");
          return;
        }
        const rest = rli.line;
        rli.line = "";
        rli.cursor = 0;
        if (rest !== "") out.write("\n");
        const more = [...lines.slice(1), rest];
        if (more.every((part) => part.trim() === "")) askAgain(t.approveUnclear());
        else pastedAtQuestion([line, ...more].join("\n"));
      };
      /** Settles when readline closes: `/exit` typed while a run is followed leaves it running. */
      let markClosed: () => void = () => {};
      const closing = new Promise<void>((resolve) => {
        markClosed = resolve;
      });
      /**
       * A message that was not sent because its Session could not be created: offered again at
       * the next prompt — back in the input line on a terminal (a multi-line one waiting in the
       * composer, like a paste), else sent by the next empty line.
       */
      let kept: string | null = null;

      /** The conversation's Session, where one must exist: a turn, a steer, a switch. */
      const live = (): SessionInfo => {
        if (session === null) throw new Error("penguin chat: no Session yet");
        return session;
      };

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
        // typed line. It answers no y/N question: at an approval it waits until that is answered.
        pasteFilter.on("paste", (text: string) => {
          if (state === "approving" && pendingApproval) {
            const { line, cursor } = rli;
            const before = behindYes ?? [];
            behindYes = null;
            out.write(`${text.replace(/\r\n?/g, "\n")}\n`);
            rli.line = "";
            rli.cursor = 0;
            rli.prevRows = 0;
            lastKeyAt = Date.now();
            // What was typed around it was no answer either.
            const typed = line.slice(0, cursor) + text + line.slice(cursor);
            pastedAtQuestion([...before, typed].join("\n"));
            return;
          }
          if (state !== "idle" && state !== "running") return;
          const { lineCount, normalized } = composer.pushPaste(text);
          if (lineCount === 0) return;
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
       * A message, sent as one request whatever the Session is doing (`steerIfBusy`): idle, it
       * starts a Task; running, the server hands it to the run as steering; compacting, it waits
       * in the queue for the compaction to end. The run it starts or waits behind is followed by
       * the view, so nothing here waits for it.
       */
      const postMessage = async (
        text: string,
        promptHooks: string[] = [],
      ): Promise<TaskCreateResponse> => {
        // Its echo, should it start a run, is on the screen already: the typed line.
        renderer.expectInput(text);
        try {
          const response = await client.request<TaskCreateResponse>(
            "POST",
            `/api/sessions/${live().sessionId}/tasks`,
            {
              input: [{ type: "text", text }],
              steerIfBusy: true,
              ...(promptHooks.length ? { promptHooks } : {}),
            },
          );
          if (response.steered === true) {
            renderer.expectInput(null);
            renderer.printSubmissionResult(dim(t.steerQueued(text)));
          } else if (response.queued === true) {
            renderer.printSubmissionResult(dim(t.messageQueued(text)));
          }
          return response;
        } catch (err) {
          renderer.expectInput(null);
          throw err;
        }
      };

      /**
       * The lines for a request that failed. A message refused as `task_in_progress` met a
       * server that ignores `steerIfBusy`: an older one, which is worth upgrading.
       */
      const errorLines = (err: unknown): string[] => [
        t.error(err instanceof Error ? err.message : String(err)),
        ...(err instanceof ApiError && err.code === "task_in_progress"
          ? [dim(t.chatServerTooOld())]
          : []),
      ];
      const writeError = (err: unknown): void => {
        out.write(`\n${errorLines(err).join("\n")}\n`);
      };

      // Typed while a run is followed: sent the same way, never awaited by the prompt.
      const steer = (text: string): void => {
        postMessage(text).catch((err: unknown) => {
          for (const line of errorLines(err)) renderer.printSubmissionResult(line);
        });
      };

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
          if (confirmed(line)) {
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
          if (behindYes !== null) {
            behindYes.push(line);
            return;
          }
          // Somebody writing "why" when the question comes has typed `y` and Enter after it.
          if (typesOn) typedOn(line);
          const decision = typesOn ? null : answerFrom(stdin, line, bareEnter);
          // A yes that comes before anybody can have read the question was not for it.
          const unread = isTTY && decision === "allow" && Date.now() - askedAt < SETTLE_MS;
          if (decision === null || unread) {
            // The call goes on waiting, and the question comes again. Its Enter alone answers
            // nothing: the line may be the first of several.
            askAgain(unread ? t.approveTooSoon() : t.approveUnclear());
            return;
          }
          if (isTTY && decision === "allow") {
            void approveIfAlone(line);
            return;
          }
          const resolve = pendingApproval;
          pendingApproval = null;
          resolve(decision);
          return;
        }
        // running: a non-empty message becomes a steering message for the running Task, a
        // paste waiting in the composer included (this Enter sends it whole).
        if (state === "running") {
          // Readline has committed this line and moved the cursor to the next row.
          steeringVisible = false;
          const { message } = composer.pushTypedLine(line);
          if (message === undefined) {
            if (isTTY && out.isTTY && view?.acceptsSteering) showSteeringPrompt();
            else {
              rl.setPrompt(CONT_PROMPT);
              rl.prompt();
            }
            return;
          }
          const text = message.trim();
          if (text.length === 0) return;
          // Leaving: the subscription ends, the run goes on on the server.
          if (text === "/exit" || text === "/quit") {
            rl.close();
            return;
          }
          steer(text);
        }
      });

      const leave = (): void => {
        if (closed) return;
        out.write("\n");
        rl.close();
      };

      /** Ctrl-C while a run is followed: stops it, or leaves the chat when no server hears that. */
      const interrupt = async (): Promise<void> => {
        const away = view?.connected === false;
        const abort = abortTurn;
        abortTurn = null;
        if (abort === null) {
          if (away) leave();
          return;
        }
        const answer = abort();
        if (!away) {
          out.write(`\n${t.taskInterrupted()}\n`);
          // Any answer will do: a run that is over already is refused.
          answer.catch((err: unknown) => {
            if (!(err instanceof ApiError)) leave();
          });
          return;
        }
        const taken = await Promise.race([
          answer.then(
            () => true,
            () => false,
          ),
          delay(ABORT_WAIT_MS, false, { ref: false }),
        ]);
        if (taken) renderer.note(t.taskInterrupted());
        else leave();
      };

      rl.on("SIGINT", () => {
        const hasBuffer = rli.line.length > 0 || composer.hasPending();
        const action = decideSigint(state, hasBuffer);
        if (action === "deny") {
          if (view?.connected === false) leave();
          else if (pendingApproval) {
            const resolve = pendingApproval;
            pendingApproval = null;
            out.write("\n");
            resolve("deny");
          }
        } else if (action === "abort") {
          void interrupt();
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
          leave();
        }
      });

      rl.on("close", () => {
        closed = true;
        markClosed();
        // The end of the input is no yes.
        if (pendingApproval) {
          const resolve = pendingApproval;
          pendingApproval = null;
          resolve("deny");
        }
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
          if (view?.busy === true) {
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

      /**
       * The Session this chat created asks, or a command-policy `rule` does, nobody here chose that,
       * and the input is no terminal: the next line of a pipe is a message, not an answer. A resumed
       * Session still asks here, as the run under way in it may be somebody else's.
       */
      const cannotAsk = (rule?: string): boolean => {
        if (opts.resume !== undefined || isTTY || session === null) return false;
        const asks = modeAsks(session.approvalMode);
        return opts.approve === undefined
          ? asks || rule !== undefined
          : !asks && rule !== undefined;
      };

      /** Stops the run at the first call that needs an approval, and ends the chat with exit 1. */
      let unasked: UnaskedApproval | null = null;
      const stopUnasked = async (tool: string, rule?: string): Promise<"stopped"> => {
        const { sessionId, approvalMode } = live();
        unasked ??= new UnaskedApproval(client, sessionId, t);
        const stopped = await unasked.stop(
          rule !== undefined
            ? t.run.approvalRule(tool, rule)
            : t.run.approvalNoTerminal(tool, approvalMode),
        );
        process.exitCode = 1;
        rl.close();
        return stopped;
      };

      // Interactive approval prompt: reuses the persistent readline; the tool call is
      // already rendered above via streaming, so it is not re-rendered here. What was typed before
      // the question is no answer to it: keys still on their way go to the line they were typed
      // for, and that line steps aside whole and comes back once the question is answered. Its
      // writer may not have looked up yet: until they pause, what they type goes on with it. The
      // Enter meant to send it may be the next key, so over a waiting message Enter alone answers
      // nothing. A question that is open no longer goes, and the keys of whoever was answering it
      // with it: they neither answer the next one, which then takes a typed yes only, nor send the
      // message that comes back.
      const interactivePrompt: ApprovalPrompt = async (tc, { rule, signal, swapped, show }) => {
        if (cannotAsk(rule)) {
          show();
          return stopUnasked(tc.payload.name, rule);
        }
        if (swapped) {
          const gone = new Promise((resolve) => signal.addEventListener("abort", resolve));
          await Promise.race([pasteFilter?.settled, gone]);
        } else if (isTTY) await delay(TYPE_AHEAD_MS);
        if (signal.aborted) return null;
        if (closed) return "deny";
        show();
        return new Promise((resolve) => {
          aside = { line: rli.line, cursor: rli.cursor };
          rli.line = "";
          rli.cursor = 0;
          state = "approving";
          const waits = aside.line.length > 0 || composer.hasPending();
          typesOn = isTTY && waits && !(swapped && lookedUp);
          askedAt = lastKeyAt = Date.now();
          // Written to a file, the question may be seen by nobody: Enter alone is no answer to it.
          const seen = out.isTTY === true;
          bareEnter = isTTY && (typesOn || swapped || !seen) ? "ask" : bareEnterOn(stdin);
          const gone = (): void => {
            // Whoever is still writing their message never saw the question: their keys count.
            lookedUp = !typesOn || Date.now() - lastKeyAt >= TYPING_PAUSE_MS;
            if (lookedUp) void pasteFilter?.settle(SETTLE_MS);
            const close = pendingApproval;
            pendingApproval = null;
            close?.(null);
          };
          signal.addEventListener("abort", gone);
          pendingApproval = (decision) => {
            signal.removeEventListener("abort", gone);
            state = "running";
            // Ctrl-C answers in the middle of the message: what was typed on is part of it.
            if (typesOn) typedOn(rli.line);
            typesOn = false;
            behindYes = null;
            rli.line = aside.line;
            rli.cursor = aside.cursor;
            // The rows of the question are done with, also where no Enter told readline so.
            rli.prevRows = 0;
            // A paste still waiting for Enter holds output again before the screen unlocks
            // and drains what queued during the question.
            syncInputHold();
            resolve(decision);
            if (closed || (aside.line.length === 0 && !composer.hasPending())) return;
            // Behind what is said about a question that was taken back.
            if (decision === null) setImmediate(showSteeringPrompt);
            else queueMicrotask(showSteeringPrompt);
          };
          rl.setPrompt(t.approvePrompt(bareEnter));
          rl.prompt();
        });
      };

      /**
       * The view of `current`, joined now when the chat has none on it (a Session just created or
       * switched to), or when the server was away: the run that follows is then seen from its start.
       */
      const viewOn = async (current: SessionInfo): Promise<SessionView> => {
        if (view !== null && view.sessionId === current.sessionId) {
          if (view.connected) return view;
          // While it is still away, the message fails here, at once, and the view goes on waiting.
          await getSessionInfo(client, current.sessionId);
        }
        view?.close();
        view = null;
        const { view: joined } = await SessionView.join(viewOptions(current.sessionId));
        joined.start();
        view = joined;
        return joined;
      };

      /** Runs `body` as this chat's turn on `current`: Ctrl-C POSTs /abort, exactly once. */
      const asTurn = async <T>(current: SessionView, body: () => Promise<T>): Promise<T> => {
        abortTurn = () => client.request("POST", `/api/sessions/${current.sessionId}/abort`);
        try {
          return await body();
        } finally {
          abortTurn = null;
        }
      };

      /**
       * Until a run ends after `after` runs had (SessionView.untilIdle) — or the chat closes:
       * `/exit` stops following and leaves the run going. A run that may still ask where nobody can
       * answer is followed to its end, or to that call (stopUnasked), though the input is over.
       */
      const runEnds = (current: SessionView, after: number): Promise<void> =>
        cannotAsk() ? current.untilIdle(after) : Promise.race([current.untilIdle(after), closing]);

      /**
       * One request that may start a run — a message, /goal, /compact, /switch-model — then the
       * run it started, steered or queued behind, followed to its end. `inline` recognizes a
       * response that settled the request inside the POST (nothing runs for it); the result
       * says whether a run was followed.
       */
      const runTurn = async (
        post: () => Promise<unknown>,
        watch: { goal?: boolean; inline?: (response: unknown) => boolean } = {},
      ): Promise<boolean> => {
        const current = await viewOn(live());
        return asTurn(current, async () => {
          const after = current.runsEnded;
          current.expectGoal(watch.goal === true);
          let response: unknown;
          try {
            response = await post();
          } catch (err) {
            current.expectGoal(false);
            throw err;
          }
          if (watch.inline?.(response)) {
            current.expectGoal(false);
            return false;
          }
          await runEnds(current, after);
          return true;
        });
      };

      // Whether this Session already has (or gained) history worth a resume hint.
      let resumable = opts.resume !== undefined;

      /**
       * `/switch-model <provider> <model_id>`: POST /switch-model through runTurn. A 202
       * streams like /compact — an ordinary compaction, rendered as any compaction is (none
       * for a context just compacted) — and the Session is re-read once it ends. A 200 carries
       * the Session back: it never ran, so it switched inside the request (under a new id when
       * the server had to rebuild one that left no Trace, which the chat follows). The model
       * line prints only when the model actually changed, since a failed compaction already
       * said why it did not. A 409 prints one localized line per refusal code.
       */
      const switchModel = async (target: ModelTarget): Promise<void> => {
        const previous = live();
        const startedAt = Date.now();
        let streamed: boolean;
        let switched: SessionInfo | undefined;
        try {
          streamed = await runTurn(
            () =>
              client.request("POST", `/api/sessions/${previous.sessionId}/switch-model`, target),
            // 200 SessionResponse vs 202 TaskCreateResponse: only the former has `session`.
            {
              inline: (response) => {
                switched = (response as { session?: SessionInfo } | null)?.session;
                return switched !== undefined;
              },
            },
          );
        } catch (err) {
          if (err instanceof ApiError && err.status === 409) {
            const line = switchModelRefusal(err, target, previous.projectId, t);
            if (line !== null) {
              out.write(`${line}\n`);
              return;
            }
          }
          throw err;
        } finally {
          renderer.endCompact(Date.now() - startedAt);
        }
        if (streamed) resumable = true;
        const now = switched ?? (await getSessionInfo(client, previous.sessionId));
        session = now;
        // Rebuilt under a new id: the chat follows that Session from here.
        if (now.sessionId !== previous.sessionId) await viewOn(now);
        if (now.provider !== previous.provider || now.modelId !== previous.modelId) {
          out.write(
            `${t.switchModelDone(
              formatModelLabel(previous.provider, previous.modelId),
              formatModelLabel(now.provider, now.modelId),
            )}\n`,
          );
        }
      };

      /**
       * Creates the Session at the first message, with what `pending` holds — the first write
       * this chat makes — and pins the held level. Retried by the next message when either
       * step failed: a Session created whose pin failed stays this chat's, and only the pin is
       * tried again.
       */
      const ensureSession = async (): Promise<SessionInfo> => {
        let current = session;
        if (current === null) {
          const held: PendingSession = pending ?? { workspace: process.cwd() };
          current = await createServerSession(client, {
            projectId,
            agentId,
            workspace: held.workspace,
            ...(held.modelId !== undefined
              ? { modelId: held.modelId, provider: held.provider }
              : {}),
            ...(held.approvalMode !== undefined ? { approvalMode: held.approvalMode } : {}),
          });
          session = current;
          pending = null;
          pinAfterCreate = held.thinkingLevel ?? null;
        }
        if (pinAfterCreate !== null) {
          const level = pinAfterCreate;
          await pinThinkingLevel(client, current.sessionId, level);
          current = { ...current, thinkingLevel: level };
          session = current;
          pinAfterCreate = null;
        }
        return current;
      };

      /**
       * The Session a message goes to, created now when it is the first (ensureSession), or
       * null when that failed: the error is shown and the message kept, offered again at the
       * next prompt, so a server that was down or a sign-in that lapsed costs no typed text.
       */
      const sessionFor = async (message: string): Promise<SessionInfo | null> => {
        if (session !== null && pinAfterCreate === null) return session;
        try {
          return await ensureSession();
        } catch (err) {
          out.write(`\n${t.error(err instanceof Error ? err.message : String(err))}\n`);
          out.write(`${dim(t.chatMessageKept())}\n`);
          kept = message;
          return null;
        }
      };

      // The copy-pastable resume command for one Session: includes this run's Project /
      // Agent options so it works as-is.
      const resumeCommand = (sessionId: string): string =>
        `penguin chat --resume ${sessionId}` +
        (opts.projectId ? ` --project-id ${opts.projectId}` : "") +
        (opts.agentId ? ` --agent-id ${opts.agentId}` : "");

      try {
        // The resumed Session's view draws the run under way, if any, and follows from here.
        view?.start();
        for (;;) {
          const line = await askLine();
          if (line === null) break;
          if (line === BUSY) {
            // A run this chat did not start (still under way when it resumed, or another
            // surface's): followed like one of its own.
            const current = view;
            if (current === null) continue;
            state = "running";
            mark("C");
            let failed = false;
            try {
              await asTurn(current, () => runEnds(current, current.runsEnded));
            } catch (err) {
              failed = true;
              writeError(err);
            } finally {
              state = "idle";
              mark("D", failed ? 1 : 0);
            }
            continue;
          }
          let text = line.trim();
          // A message that was not sent goes again on an empty line where it could not be put
          // back into the input line (a pipe); a non-empty line replaces it.
          if (text.length === 0 && kept !== null) text = kept;
          kept = null;
          if (text === "/exit" || text === "/quit") break;
          if (text.length === 0) continue;

          // Instant local commands (no Task runs, state stays idle). Typed mid-run they
          // are steering text. Before the first message they change what the Session is
          // created with.
          if (text === "/thinking" || text.startsWith("/thinking ")) {
            const parsed = parseThinkingCommand(text);
            if (!parsed.ok) {
              out.write(`${t.error(t.thinkingInvalid(parsed.value))}\n`);
            } else if (parsed.level === null) {
              const thinking = await modelThinking();
              const level = sessionThinkingLevel();
              const choices = thinkingChoices(thinking);
              out.write(
                `${choices !== undefined ? t.thinkingCurrent(level, choices) : t.thinkingCurrent(level)}\n` +
                  appliedNote(thinking, level),
              );
            } else if (session === null) {
              if (pending !== null) pending.thinkingLevel = parsed.level;
              out.write(
                `${t.thinkingHeld(parsed.level)}\n` +
                  appliedNote(await modelThinking(), parsed.level),
              );
            } else {
              try {
                await pinThinkingLevel(client, session.sessionId, parsed.level);
                session = { ...session, thinkingLevel: parsed.level };
                pinAfterCreate = null;
                out.write(
                  `${t.thinkingSet(parsed.level)}\n` +
                    appliedNote(await modelThinking(), parsed.level),
                );
              } catch (err) {
                out.write(`${t.error(err instanceof Error ? err.message : String(err))}\n`);
              }
            }
            continue;
          }
          let switchTarget: ModelTarget | null = null;
          if (text === "/switch-model" || text.startsWith("/switch-model ")) {
            const parsed = parseSwitchModelCommand(text);
            if (!parsed.ok) {
              out.write(`${t.error(t.switchModelUsage())}\n`);
              continue;
            }
            if (parsed.target === null) {
              out.write(`${t.switchModelCurrent(modelLabel())}\n`);
              continue;
            }
            if (session === null) {
              // Nothing to switch yet: the Session created at the first message runs on it, and
              // the server checks it then.
              if (pending !== null) {
                pending.provider = parsed.target.provider;
                pending.modelId = parsed.target.modelId;
              }
              out.write(
                `${t.switchModelHeld(formatModelLabel(parsed.target.provider, parsed.target.modelId))}\n`,
              );
              // The model held is checked as the opening one was.
              const heldNotice =
                models === undefined
                  ? null
                  : modelReadinessNotice(
                      modelReadiness(models, parsed.target),
                      projectId,
                      t,
                      client.conn.loopback ? undefined : client.conn.baseUrl,
                    );
              if (heldNotice !== null) out.write(`${heldNotice}\n`);
              continue;
            }
            switchTarget = parsed.target;
          }
          if (text === "/verbose") {
            verbose = !verbose;
            renderer.setCollapseToolOutput(!verbose);
            out.write(`${verbose ? t.verboseOn() : t.verboseOff()}\n`);
            continue;
          }
          if ((text === "/compact" || text === "/clear") && session === null) {
            out.write(`${t.chatNoConversation()}\n`);
            continue;
          }
          if (text === "/clear") {
            // Start over: the next message creates a brand-new blank Session on the same
            // Workspace and model, pinned to the same level (whether it came from --thinking,
            // /thinking or the calling session's context). Nothing is created now. The old
            // Session stays on the server (resumable), so its resume command is printed first.
            const previous = live();
            composerModes.clear();
            const level = previous.thinkingLevel ?? pinAfterCreate ?? undefined;
            if (resumable) out.write(`${dim(t.resumeHint(resumeCommand(previous.sessionId)))}\n`);
            pending = {
              workspace: previous.workspace,
              modelId: previous.modelId,
              provider: previous.provider,
              approvalMode: previous.approvalMode,
              ...(level !== undefined ? { thinkingLevel: level } : {}),
            };
            session = null;
            pinAfterCreate = null;
            view?.close();
            view = null;
            renderer = newRenderer();
            resumable = false;
            out.write(`${t.clearDone()}\n`);
            continue;
          }

          state = "running";
          mark("C");
          let failed = false;
          // What a Session this message creates is created with, for the catch below to put back.
          const unstarted: {
            pending: PendingSession | null;
            pinAfterCreate: ThinkingLevelName | null;
          } | null = session === null ? { pending, pinAfterCreate } : null;
          try {
            if (text === "/compact") {
              // Proactive context compaction: POST /compact and render its paired events
              // from the stream; a 409 (nothing to compact / just compacted) prints one
              // line of feedback. endCompact settles the renderer's counters afterwards.
              const startedAt = Date.now();
              const sessionId = live().sessionId;
              try {
                await runTurn(() => client.request("POST", `/api/sessions/${sessionId}/compact`));
                resumable = true;
              } catch (err) {
                if (err instanceof ApiError && err.status === 409) {
                  out.write(`${t.compactNothing()}\n`);
                } else {
                  throw err;
                }
              } finally {
                renderer.endCompact(Date.now() - startedAt);
              }
            } else if (switchTarget !== null) {
              await switchModel(switchTarget);
            } else if (text === "/goal" || text.startsWith("/goal:") || text.startsWith("/goal ")) {
              // Goal mode: one POST drives the whole loop server-side; Ctrl-C aborts the
              // entire goal. A malformed one creates no Session.
              const parsed = parseGoalCommand(text);
              if (!parsed.ok) {
                const message =
                  parsed.reason === "budget" ? t.goalBudgetInvalid(parsed.value) : t.goalUsage();
                out.write(`${t.error(message)}\n`);
              } else {
                const current = await sessionFor(text);
                if (current === null) {
                  failed = true;
                } else {
                  resumable = true;
                  // The goal's echo is its objective, which the typed /goal line holds.
                  renderer.expectInput(parsed.objective);
                  await runTurn(
                    () =>
                      client.request("POST", `/api/sessions/${current.sessionId}/tasks`, {
                        input: [{ type: "text", text: parsed.objective }],
                        goal: { budget: parsed.budget },
                      }),
                    { goal: true },
                  );
                }
              }
            } else {
              const mode = await composerModeCommand(
                client,
                session?.projectId ?? projectId,
                session?.agentId ?? agentId,
                text,
              );
              if (mode) {
                const enabled = mode.body.length > 0 || !composerModes.has(mode.name);
                if (enabled) composerModes.add(mode.name);
                else composerModes.delete(mode.name);
                out.write(`${t.composerModeState(mode.command, enabled)}\n`);
                if (!mode.body) continue;
                text = mode.body;
              }
              const current = await sessionFor(text);
              if (current === null) {
                failed = true;
              } else {
                resumable = true;
                await runTurn(() => postMessage(text, [...composerModes]));
              }
            }
          } catch (err) {
            failed = true;
            writeError(err);
            // The server refused the first message of the Session this message just created (no
            // goal plugin, no model credential): that Session never ran and never will, and left
            // on the server it is an empty conversation in every Web sidebar. It goes, and the
            // message is kept for the next one, the way a failed create keeps it. A network error
            // or a 5xx keeps the Session: the request may have reached it, and a resend goes there.
            if (
              unstarted !== null &&
              session !== null &&
              err instanceof ApiError &&
              err.status >= 400 &&
              err.status < 500
            ) {
              const refused = session.sessionId;
              view?.close();
              view = null;
              await client.request("DELETE", `/api/sessions/${refused}`).catch(() => undefined);
              session = null;
              ({ pending, pinAfterCreate } = unstarted);
              resumable = false;
              kept = text;
              out.write(`${dim(t.chatMessageKept())}\n`);
            }
          } finally {
            state = "idle";
            mark("D", failed ? 1 : 0);
          }
        }
      } finally {
        // Only the subscription ends: a run under way goes on on the server.
        view?.close();
        rl.close();
        cleanup();
        process.removeListener("exit", cleanup);
        // On exit, print a dimmed resume command example; skipped when the Session has
        // no history yet (nothing to resume), and when there is no Session at all. The
        // Session itself lives on the server.
        if (resumable && session !== null) {
          // Through the renderer, which ends a line a run left open (`/exit` mid-reply).
          renderer.printLine(dim(t.resumeHint(resumeCommand(session.sessionId))));
        }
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
