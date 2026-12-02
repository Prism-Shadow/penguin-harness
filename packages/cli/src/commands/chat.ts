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
 * banner shows the agent, Workspace and model the Session will have; `/thinking` and
 * `/switch-model` typed before then change what it is created with, `/compact` and `/clear`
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
 * Ctrl-C behavior (state-dependent): buffer has content -> clear it; awaiting approval
 * -> deny; running -> abort the current turn; empty buffer -> y/N exit confirmation.
 * Docs: /docs/cli § "penguin chat".
 */
import { clearLine, createInterface, cursorTo, type Interface, type Key } from "node:readline";
import type { Command } from "commander";
import type {
  ApprovalDecision,
  AmspRecord,
  ThinkingLevelName,
  ToolCallPayload,
} from "@prismshadow/penguin-core";
import {
  buildInfo,
  clampThinkingLevel,
  isThinkingLevelName,
  updatedModel,
} from "@prismshadow/penguin-core";

import type { SessionInfo, Messages } from "@prismshadow/penguin-server/cli";
import {
  parseApprovalAnswer,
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
import type { ModelInfo, TaskCreateResponse } from "@prismshadow/penguin-server/api";
import { StreamRenderer, dim, renderHistory } from "../render.js";
import { composerModeCommand } from "../composer-mode-command.js";
import { parseGoalCommand } from "../goal-command.js";
import {
  contextHasPriorHistory,
  parseThinkingCommand,
  resolveThinkingLevel,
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
import { SessionView, type SessionViewOptions } from "../session-view.js";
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
      const modelsByProject = new Map<string, Awaited<ReturnType<typeof projectModels>>>();
      const ensureModels = async (targetProjectId: string = projectId) => {
        if (!modelsByProject.has(targetProjectId)) {
          modelsByProject.set(targetProjectId, await projectModels(client, targetProjectId));
        }
        return modelsByProject.get(targetProjectId);
      };
      const findModelInfo = async (
        provider?: string,
        modelId?: string,
        targetProjectId: string = session?.projectId ?? projectId,
      ): Promise<ModelInfo | undefined> => {
        if (provider === undefined || modelId === undefined) return undefined;
        const catalog = await ensureModels(targetProjectId);
        return catalog?.models.find((m) => m.provider === provider && m.modelId === modelId);
      };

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
          // Most recent Session of the agent (the list is newest-first).
          sessionId = (await listAgentSessions(client, projectId, agentId))[0]?.sessionId;
        }
        if (!sessionId) {
          out.write(`${t.error(t.resumeNoSession())}\n`);
          process.exitCode = 1;
          return;
        }
        let resumed = await getSessionInfo(client, sessionId);
        if (flagThinking) {
          const info = await findModelInfo(resumed.provider, resumed.modelId, resumed.projectId);
          if (info !== undefined && !info.thinkingLevels.includes(flagThinking)) {
            process.stderr.write(
              `${t.error(t.thinkingUnsupported(resumed.modelId, flagThinking, info.thinkingLevels))}\n`,
            );
            process.exitCode = 1;
            return;
          }
        }
        if (opts.approve !== undefined) {
          await client.request("PATCH", `/api/sessions/${resumed.sessionId}`, {
            approvalMode: mode,
          });
        }
        if (flagThinking) {
          await pinThinkingLevel(client, resumed.sessionId, flagThinking);
          resumed = { ...resumed, thinkingLevel: flagThinking };
        }
        session = resumed;
      } else {
        const caller = await callerSessionContext(client, t);
        const needModelsNow = flagThinking !== undefined || caller?.thinkingLevel !== undefined;
        const initialCatalog = needModelsNow ? await ensureModels() : undefined;
        const modelPair = opts.modelId
          ? { modelId: String(opts.modelId), provider: String(opts.provider) }
          : caller
            ? { modelId: caller.modelId, provider: caller.provider }
            : initialCatalog?.defaultModel
              ? {
                  modelId: initialCatalog.defaultModel.modelId,
                  provider: initialCatalog.defaultModel.provider,
                }
              : undefined;
        const targetInfo =
          needModelsNow && modelPair
            ? await findModelInfo(modelPair.provider, modelPair.modelId)
            : undefined;
        if (flagThinking !== undefined && targetInfo !== undefined) {
          if (!targetInfo.thinkingLevels.includes(flagThinking)) {
            process.stderr.write(
              `${t.error(t.thinkingUnsupported(targetInfo.modelId, flagThinking, targetInfo.thinkingLevels))}\n`,
            );
            process.exitCode = 1;
            return;
          }
        }
        const thinking =
          flagThinking ?? clampThinkingLevel(caller?.thinkingLevel, targetInfo?.thinkingLevels);
        pending = {
          workspace: resolveWorkspace(opts.workspace, caller?.workspace),
          ...(opts.modelId
            ? { modelId: opts.modelId, provider: opts.provider }
            : caller
              ? { modelId: caller.modelId, provider: caller.provider }
              : {}),
          ...(opts.approve !== undefined
            ? { approvalMode: mode }
            : caller
              ? { approvalMode: caller.approvalMode }
              : {}),
          ...(thinking ? { thinkingLevel: thinking } : {}),
        };
      }

      // A new chat that names no model gets the Project's default: read, not created, for the
      // banner and a bare /switch-model.
      const defaultCatalog =
        pending !== null && pending.modelId === undefined ? await ensureModels() : undefined;
      const projectDefault =
        pending !== null && pending.modelId === undefined
          ? defaultCatalog === undefined
            ? undefined
            : (defaultCatalog.defaultModel ?? null)
          : undefined;
      const activeModelInfo = async (): Promise<ModelInfo | undefined> => {
        if (session !== null) return findModelInfo(session.provider, session.modelId);
        if (pending?.modelId !== undefined && pending.provider !== undefined) {
          return findModelInfo(pending.provider, pending.modelId);
        }
        if (projectDefault) return findModelInfo(projectDefault.provider, projectDefault.modelId);
        return undefined;
      };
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

      // The chat follows runs it did not start, whose input nobody typed here: echo it.
      const newRenderer = (): StreamRenderer =>
        new StreamRenderer(out, t, {
          collapseToolOutput: !verbose,
          echoInput: true,
          hideInput: () => hideSteeringPrompt(),
        });
      let renderer = newRenderer();

      /**
       * The view of the Session the chat is on (session-view.ts): one subscription through which
       * every run is shown, whoever started it. Joined when there is a Session — at once on
       * --resume, at the first message otherwise — and replaced when the chat moves to another.
       */
      const composerModes = new Set<string>();
      let view: SessionView | null = null;
      let contextHasTurns = false;
      let lastContextThinkingLevel: ThinkingLevelName | null | undefined;
      let externalSwitchPending = false;
      let runSawRequest = false;
      let runSawAbort = false;
      let runCompactionOutcome: string | null = null;
      const observeRecord = (record: AmspRecord): void => {
        if (record.origin && record.origin.length > 0) return;
        const switchedModel = updatedModel(record);
        if (switchedModel !== undefined) {
          contextHasTurns = false;
          lastContextThinkingLevel = undefined;
          externalSwitchPending = true;
          if (session !== null) {
            modelsByProject.delete(session.projectId);
            session = {
              ...session,
              provider: switchedModel.provider,
              modelId: switchedModel.model_id,
            };
          }
          return;
        }
        const payload = record.payload as {
          type?: string;
          status?: string;
          role?: string;
          thinking_level?: unknown;
        };
        if (record.type === "event_msg" && payload.type === "compaction_end") {
          runCompactionOutcome = payload.status ?? "unknown";
          if (payload.status === "completed") {
            contextHasTurns = false;
            lastContextThinkingLevel = undefined;
          }
          return;
        }
        if (record.type === "event_msg" && payload.type === "abort") {
          runSawAbort = true;
          return;
        }
        if (record.type === "event_msg" && payload.type === "request_begin") {
          runSawRequest = true;
          contextHasTurns = true;
          lastContextThinkingLevel = isThinkingLevelName(payload.thinking_level)
            ? payload.thinking_level
            : null;
          return;
        }
        if (
          record.type === "model_msg" &&
          ((payload.type === "text" && payload.role !== "user") ||
            payload.type === "thinking" ||
            payload.type === "tool_call")
        ) {
          runSawRequest = true;
          contextHasTurns = true;
        }
      };
      const viewOptions = (sessionId: string): SessionViewOptions => ({
        client,
        sessionId,
        t,
        renderer: () => renderer,
        approvalPrompt: (tc) => interactivePrompt(tc),
        out,
        onBusy: () => onBusy(),
        onRecord: observeRecord,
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
        for (const msg of joined.messages) observeRecord(msg);
        contextHasTurns = contextHasPriorHistory(joined.messages);
        out.write(`${t.resumedBanner(session.sessionId, joined.count)}\n`);
        renderHistory(joined.messages, out, t, { collapseToolOutput: !verbose });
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
      /** Set while a run is followed; SIGINT posts /abort through it exactly once per run. */
      let abortTurn: (() => void) | null = null;
      let pendingLine: ((line: string | null | typeof BUSY) => void) | null = null;
      let pendingApproval: ((decision: ApprovalDecision) => void) | null = null;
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
        // typed line. Only the y/N answers (approval, exit confirmation) take no paste.
        pasteFilter.on("paste", (text: string) => {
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
          const resolve = pendingApproval;
          pendingApproval = null;
          // Tool approval defaults to allow: pressing Enter (empty input) is treated as allow.
          resolve(parseApprovalAnswer(line, "allow"));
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

      rl.on("SIGINT", () => {
        const hasBuffer = rli.line.length > 0 || composer.hasPending();
        const action = decideSigint(state, hasBuffer);
        if (action === "deny") {
          if (pendingApproval) {
            const resolve = pendingApproval;
            pendingApproval = null;
            out.write("\n");
            resolve("deny");
          }
        } else if (action === "abort") {
          if (abortTurn) {
            out.write(`\n${t.taskInterrupted()}\n`);
            abortTurn();
            abortTurn = null;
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
        markClosed();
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

      // Interactive approval prompt: reuses the persistent readline; the tool call is
      // already rendered above via streaming, so it is not re-rendered here.
      const interactivePrompt = (_tc: AmspRecord<ToolCallPayload>): Promise<ApprovalDecision> =>
        new Promise((resolve) => {
          const { line, cursor } = rli;
          rli.line = "";
          rli.cursor = 0;
          state = "approving";
          pendingApproval = (decision) => {
            state = "running";
            rli.line = line;
            rli.cursor = cursor;
            // A paste still waiting for Enter holds output again before the screen unlocks
            // and drains what queued during the question.
            syncInputHold();
            resolve(decision);
            if (line.length > 0 || composer.hasPending()) queueMicrotask(showSteeringPrompt);
          };
          rl.setPrompt(t.approvePrompt());
          rl.prompt();
        });

      /** The view of `current`, joined now when the chat has none on it (a Session just created or switched to). */
      const viewOn = async (current: SessionInfo): Promise<SessionView> => {
        if (view !== null && view.sessionId === current.sessionId) return view;
        view?.close();
        view = null;
        const { view: joined } = await SessionView.join(viewOptions(current.sessionId));
        joined.start();
        view = joined;
        return joined;
      };

      /** Runs `body` as this chat's turn on `current`: Ctrl-C POSTs /abort, exactly once. */
      const asTurn = async <T>(current: SessionView, body: () => Promise<T>): Promise<T> => {
        let aborted = false;
        abortTurn = () => {
          if (aborted) return;
          aborted = true;
          void client
            .request("POST", `/api/sessions/${current.sessionId}/abort`)
            .catch(() => undefined);
        };
        try {
          return await body();
        } finally {
          abortTurn = null;
        }
      };

      /**
       * Until a run ends after `after` runs had (SessionView.untilIdle) — or the chat closes:
       * `/exit` stops following and leaves the run going.
       */
      const runEnds = (current: SessionView, after: number): Promise<void> =>
        Promise.race([current.untilIdle(after), closing]);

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
          contextHasTurns = false;
          lastContextThinkingLevel = undefined;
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
        let justCreated: PendingSession | null = null;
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
          justCreated = held;
        }
        if (pinAfterCreate !== null) {
          const level = pinAfterCreate;
          try {
            await pinThinkingLevel(client, current.sessionId, level);
          } catch (err) {
            if (
              justCreated !== null &&
              err instanceof ApiError &&
              err.status >= 400 &&
              err.status < 500
            ) {
              await client
                .request("DELETE", `/api/sessions/${current.sessionId}`)
                .catch(() => undefined);
              session = null;
              pending = justCreated;
              pinAfterCreate = null;
            }
            throw err;
          }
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
            if (parsed.ok && session !== null && externalSwitchPending) {
              externalSwitchPending = false;
              modelsByProject.delete(session.projectId);
              session = await getSessionInfo(client, session.sessionId).catch(() => session);
            }
            const info = parsed.ok ? await activeModelInfo() : undefined;
            const resolveWarnCompact = async (
              prevPin: ThinkingLevelName | undefined,
              nextPin: ThinkingLevelName | undefined,
            ): Promise<boolean> => {
              if (!contextHasTurns || session === null) return false;
              try {
                const pid = encodeURIComponent(session.projectId);
                const aid = encodeURIComponent(session.agentId);
                const [agentRes, defaultsRes] = await Promise.all([
                  client.request<{ config?: { model?: { thinkingLevel?: unknown } } }>(
                    "GET",
                    `/api/projects/${pid}/agents/${aid}/config`,
                  ),
                  client
                    .request<{ thinkingLevel?: unknown }>(
                      "GET",
                      `/api/projects/${pid}/chat-defaults`,
                    )
                    .catch(() => ({ thinkingLevel: undefined })),
                ]);
                const agentLevel = agentRes.config?.model?.thinkingLevel;
                const projLevel = defaultsRes.thinkingLevel;
                const unpinned = isThinkingLevelName(agentLevel)
                  ? agentLevel
                  : isThinkingLevelName(projLevel)
                    ? projLevel
                    : undefined;
                const prevEff =
                  lastContextThinkingLevel !== undefined
                    ? (lastContextThinkingLevel ?? undefined)
                    : clampThinkingLevel(prevPin ?? unpinned, info?.thinkingLevels);
                const nextEff = clampThinkingLevel(nextPin ?? unpinned, info?.thinkingLevels);
                return prevEff !== nextEff;
              } catch {
                return prevPin !== nextPin;
              }
            };
            if (!parsed.ok) {
              out.write(`${t.error(t.thinkingInvalid(parsed.value))}\n`);
            } else if (parsed.level === null) {
              out.write(`${t.thinkingCurrent(sessionThinkingLevel(), info?.thinkingLevels)}\n`);
            } else if (parsed.level === "default") {
              if (session === null) {
                if (pending !== null) delete pending.thinkingLevel;
                pinAfterCreate = null;
                out.write(`${t.thinkingHeldCleared()}\n`);
              } else {
                try {
                  const prevPin = session.thinkingLevel;
                  await pinThinkingLevel(client, session.sessionId, null);
                  const { thinkingLevel: _dropped, ...rest } = session;
                  session = rest;
                  pinAfterCreate = null;
                  const warnCompact = await resolveWarnCompact(prevPin, undefined);
                  out.write(`${t.thinkingCleared(warnCompact)}\n`);
                } catch (err) {
                  out.write(`${t.error(err instanceof Error ? err.message : String(err))}\n`);
                }
              }
            } else if (info !== undefined && !info.thinkingLevels.includes(parsed.level)) {
              out.write(
                `${t.error(t.thinkingUnsupported(info.modelId, parsed.level, info.thinkingLevels))}\n`,
              );
            } else if (session === null) {
              if (pending !== null) pending.thinkingLevel = parsed.level;
              out.write(`${t.thinkingHeld(parsed.level)}\n`);
            } else {
              try {
                const prevPin = session.thinkingLevel;
                await pinThinkingLevel(client, session.sessionId, parsed.level);
                session = { ...session, thinkingLevel: parsed.level };
                pinAfterCreate = null;
                const warnCompact = await resolveWarnCompact(prevPin, parsed.level);
                out.write(
                  `${warnCompact ? t.thinkingSet(parsed.level) : t.thinkingSetImmediate(parsed.level)}\n`,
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
                if (pending.thinkingLevel !== undefined) {
                  const targetInfo = await findModelInfo(
                    parsed.target.provider,
                    parsed.target.modelId,
                  );
                  if (targetInfo !== undefined) {
                    const clamped = clampThinkingLevel(
                      pending.thinkingLevel,
                      targetInfo.thinkingLevels,
                    );
                    if (clamped !== undefined) pending.thinkingLevel = clamped;
                    else delete pending.thinkingLevel;
                  }
                }
              }
              out.write(
                `${t.switchModelHeld(formatModelLabel(parsed.target.provider, parsed.target.modelId))}\n`,
              );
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
            contextHasTurns = false;
            lastContextThinkingLevel = undefined;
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
              runCompactionOutcome = null;
              try {
                await runTurn(() => client.request("POST", `/api/sessions/${sessionId}/compact`));
                resumable = true;
                if (runCompactionOutcome === null || runCompactionOutcome === "completed") {
                  contextHasTurns = false;
                }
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
                  runSawRequest = false;
                  runSawAbort = false;
                  runCompactionOutcome = null;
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
                  if ((runSawRequest || !runSawAbort) && runCompactionOutcome !== "completed") {
                    contextHasTurns = true;
                  }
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
                runSawRequest = false;
                runSawAbort = false;
                runCompactionOutcome = null;
                await runTurn(() => postMessage(text, [...composerModes]));
                if ((runSawRequest || !runSawAbort) && runCompactionOutcome !== "completed") {
                  contextHasTurns = true;
                }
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
