/**
 * `penguin run` — single-task non-interactive execution over the server.
 *
 *   penguin run -m <message> [--project-id <id>] [--agent-id <id>] [--workspace <path>]
 *               [--model-id <id> --provider <group>] [--approve <mode>]
 *               [--thinking <level>] [--session <sessionId>] [--title <title>]
 *               [--goal [budget]] [--timeout <duration>] [--background] [--json]
 *               [--server <url>]
 *
 * Creates a fresh Session (or reuses `--session`), POSTs the task, and streams its output
 * through `StreamRenderer` until `task_state` returns to `idle`. Inside an agent turn
 * (`PENGUIN_SESSION_ID` set), unspecified `--workspace`, `--model-id`/`--provider`,
 * `--approve` and `--thinking` inherit from the calling Session (the `run_subagent`
 * inheritance rule); `--session` excludes `--workspace` and the model pair, since an
 * existing Session already owns both.
 *
 * - `--background`: POST the task and exit immediately, printing the session id
 *   (`{"sessionId"}` under `--json`) — the task keeps running on the server.
 * - `--json` (non-background): suppress rendering and local approval prompts; print
 *   `{sessionId, status, text}` (with `error: {code, message}` on terminal failure).
 * - Ctrl-C: during an approval prompt → deny that call; before the Task request is sent →
 *   exit locally without starting or aborting a Task; once running → POST /abort (exit 1).
 * Docs: /docs/cli § "penguin run".
 */
import type { Command } from "commander";
import { Option } from "commander";

import {
  buildInfo,
  isModelMessage,
  parseUserSteeringText,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import { renderHistory, StreamRenderer, dim } from "../render.js";
import { parseDurationMs } from "../duration.js";
import { parseTokenBudget, UNLIMITED_BUDGET } from "../goal-command.js";
import { resolveThinkingLevel } from "../thinking-command.js";
import type { MessagesResponse, TaskCreateResponse } from "@prismshadow/penguin-server/api";
import type { Messages } from "@prismshadow/penguin-server/cli";
import {
  ApiError,
  denyActivePrompt,
  promptApproval,
  resolveApprovalMode,
  connectionLabel,
  resolveAgentId,
  resolveConnection,
  resolveProjectId,
  resolveSessionRef,
  ServerClient,
  shortSessionId,
} from "@prismshadow/penguin-server/cli";

import {
  callerSessionContext,
  checkSessionTitle,
  createServerSession,
  getSessionInfo,
  pinThinkingLevel,
  renameSession,
  resolveWorkspace,
} from "../server-session.js";
import {
  capturePrePostAnchor,
  evaluateTaskRecords,
  hydrateLiveRunRecords,
  raceDeadline,
  recoverGoalOutcome,
  requestBounded,
  SessionStream,
  sliceTargetRunRecords,
  waitForTaskStart,
  watchTask,
  type PrePostHistoryAnchor,
  type RecoveredRunSlice,
  type ServerEventFrame,
  type TaskFailure,
  type WatchTaskResult,
} from "../server-task.js";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { CliCommandCode, CliCommandProgram } from "@prismshadow/penguin-core/cli";

function renderCompletedRun(
  records: readonly AmspRecord[],
  result: WatchTaskResult,
  out: NodeJS.WritableStream,
  t: Messages,
  promptText: string,
  tailCount?: number,
): void {
  if (tailCount !== undefined) {
    if (tailCount > 0 && records.length > 0) {
      let droppedInitialPrompt = false;
      let removedInTail = 0;
      const cutoff = Math.max(0, records.length - tailCount);
      const filtered: AmspRecord[] = [];
      for (let i = 0; i < records.length; i++) {
        const m = records[i]!;
        if (!droppedInitialPrompt && (m.origin?.length ?? 0) === 0 && isModelMessage(m)) {
          const p = m.payload as { type?: string; role?: string; text?: string; sender?: string };
          if (
            p.type === "text" &&
            p.role === "user" &&
            p.sender !== "harness" &&
            typeof p.text === "string" &&
            parseUserSteeringText(p.text) === null &&
            p.text === promptText
          ) {
            droppedInitialPrompt = true;
            if (i >= cutoff) removedInTail += 1;
            continue;
          }
        }
        filtered.push(m);
      }
      const effectiveTail = Math.max(0, tailCount - removedInTail);
      if (effectiveTail > 0 && filtered.length > 0) {
        renderHistory(filtered, out, t, { tail: effectiveTail });
      }
    }
    if (result.failed && result.error !== undefined) {
      out.write(`${dim(t.llmFatalLabel(result.error.message))}\n`);
    }
    return;
  }

  let droppedInitialPrompt = false;
  const filtered = records.filter((m) => {
    if (!droppedInitialPrompt && (m.origin?.length ?? 0) === 0 && isModelMessage(m)) {
      const p = m.payload as { type?: string; role?: string; text?: string; sender?: string };
      if (
        p.type === "text" &&
        p.role === "user" &&
        p.sender !== "harness" &&
        typeof p.text === "string" &&
        parseUserSteeringText(p.text) === null &&
        p.text === promptText
      ) {
        droppedInitialPrompt = true;
        return false;
      }
    }
    return true;
  });
  if (filtered.length > 0) {
    renderHistory(filtered, out, t);
  }
  if (result.failed && result.error !== undefined) {
    out.write(`${dim(t.llmFatalLabel(result.error.message))}\n`);
  }
}

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;
export function registerRunCommand(run: Command, t: Messages): void {
  run
    .requiredOption("-m, --message <message>", t.run.message)
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.common.agentId)
    .option("--workspace <path>", t.common.workspace)
    .option("--model-id <id>", t.common.modelId)
    .option("--provider <group>", t.common.provider)
    .option("--approve <mode>", t.common.approve)
    .option("--thinking <level>", t.common.thinking)
    .option("--session <sessionId>", t.run.session)
    .option("--title <title>", t.run.title)
    // compat(0.3.0): the retired `--source benchmark`, kept out of the help (see the action).
    .addOption(new Option("--source <source>").hideHelp())
    .option("--background", t.run.background)
    .option("--timeout <duration>", t.common.timeout)
    .option("--goal [budget]", t.run.goal)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (opts) => {
      if (Boolean(opts.modelId) !== Boolean(opts.provider)) {
        process.stderr.write(`${t.error(t.modelRefIncomplete())}\n`);
        process.exitCode = 1;
        return;
      }
      let goalBudget: number | null = null;
      if (opts.goal !== undefined) {
        goalBudget = opts.goal === true ? UNLIMITED_BUDGET : parseTokenBudget(String(opts.goal));
        if (goalBudget === null) {
          process.stderr.write(`${t.error(t.goalBudgetInvalid(String(opts.goal)))}\n`);
          process.exitCode = 1;
          return;
        }
        if (String(opts.message).trim() === "") {
          process.stderr.write(`${t.error(t.goalObjectiveEmpty())}\n`);
          process.exitCode = 1;
          return;
        }
      }
      if (opts.source !== undefined) {
        if (String(opts.source) !== "benchmark") {
          process.stderr.write(`${t.error(t.run.sourceInvalid(String(opts.source)))}\n`);
          process.exitCode = 1;
          return;
        }
        process.stderr.write(`${dim(t.run.sourceIgnored())}\n`);
      }
      if (opts.session !== undefined && (opts.workspace || opts.modelId || opts.provider)) {
        process.stderr.write(`${t.error(t.run.sessionNoOverride())}\n`);
        process.exitCode = 1;
        return;
      }
      let timeoutMs: number | undefined;
      if (opts.timeout !== undefined) {
        if (opts.background === true) {
          process.stderr.write(`${t.error(t.run.timeoutWithBackground())}\n`);
          process.exitCode = 1;
          return;
        }
        const parsed = parseDurationMs(String(opts.timeout));
        if (parsed === null) {
          process.stderr.write(`${t.error(t.client.timeoutInvalid(String(opts.timeout)))}\n`);
          process.exitCode = 1;
          return;
        }
        timeoutMs = parsed;
      }

      const mode = resolveApprovalMode(opts.approve, t);
      const thinking = resolveThinkingLevel(opts.thinking, t);
      const json = opts.json === true;
      const title = opts.title === undefined ? undefined : checkSessionTitle(String(opts.title), t);
      if (title === null) return;

      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const agentId = resolveAgentId(opts.agentId);

      const existingSession = opts.session !== undefined;
      let session;
      let callerThinking: string | undefined;
      if (existingSession) {
        const sessionId = await resolveSessionRef(client, projectId, String(opts.session), t);
        session = await getSessionInfo(client, sessionId);
        if (opts.approve !== undefined) {
          await client.request("PATCH", `/api/sessions/${encodeURIComponent(session.sessionId)}`, {
            approvalMode: mode,
          });
        }
      } else {
        const caller = await callerSessionContext(client, t);
        session = await createServerSession(client, {
          projectId,
          agentId,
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
          source: "cli",
        });
        if (thinking === undefined && caller?.thinkingLevel !== undefined) {
          callerThinking = caller.thinkingLevel;
        }
      }

      const effectiveThinking = thinking ?? callerThinking;
      if (effectiveThinking) await pinThinkingLevel(client, session.sessionId, effectiveThinking);
      if (title !== undefined) await renameSession(client, session.sessionId, title);
      const messageText = String(opts.message);
      const encInitialId = encodeURIComponent(session.sessionId);
      const taskBody = {
        input: [{ type: "text", text: messageText }],
        ...(goalBudget !== null ? { goal: { budget: goalBudget } } : {}),
      };

      if (opts.background === true) {
        const created = await client.request<TaskCreateResponse>(
          "POST",
          `/api/sessions/${encInitialId}/tasks`,
          taskBody,
        );
        const targetId = created?.sessionId || session.sessionId;
        process.stdout.write(
          json ? `${JSON.stringify({ sessionId: targetId })}\n` : `${targetId}\n`,
        );
        return;
      }

      if (timeoutMs === 0) {
        const created = await client.request<TaskCreateResponse>(
          "POST",
          `/api/sessions/${encInitialId}/tasks`,
          taskBody,
        );
        const targetId = created?.sessionId || session.sessionId;
        if (json) {
          process.stdout.write(`${JSON.stringify({ sessionId: targetId, status: "running" })}\n`);
        } else {
          process.stdout.write(`${dim(t.client.stillRunning(shortSessionId(targetId)))}\n`);
        }
        return;
      }

      const out = process.stdout;
      if (!json) {
        out.write(
          `${t.header(
            "run",
            buildInfo().describe,
            session.agentId,
            session.workspace,
            session.modelId,
            connectionLabel(client.conn),
          )}\n`,
        );
      }

      let stream = new SessionStream(client, session.sessionId, t);
      let targetId = session.sessionId;
      const renderer = json ? undefined : new StreamRenderer(out, t);
      const texts: string[] = [];
      let interrupted = false;
      const sigintController = new AbortController();
      const postingAbort = new AbortController();
      let postingGraceTimer: ReturnType<typeof setTimeout> | undefined;
      let sigintPhase: "before_post" | "posting" | "awaiting_start" | "watching" | "done" =
        "before_post";
      let abortDispatched = false;

      const clearPostingGraceTimer = (): void => {
        if (postingGraceTimer !== undefined) {
          clearTimeout(postingGraceTimer);
          postingGraceTimer = undefined;
        }
      };

      const dispatchAbortOnce = (): void => {
        if (abortDispatched) return;
        abortDispatched = true;
        void requestBounded(
          client,
          "POST",
          `/api/sessions/${encodeURIComponent(targetId)}/abort`,
          undefined,
          { deadlineMs: Date.now() + 2000 },
        ).catch(() => undefined);
      };

      const emitSoftYield = () => {
        if (json) {
          out.write(
            `${JSON.stringify({ sessionId: targetId, status: "running", text: texts.join("\n") })}\n`,
          );
        } else {
          out.write(`${dim(t.client.stillRunning(shortSessionId(targetId)))}\n`);
        }
      };

      const emitAbortedAndExit = () => {
        if (json) {
          out.write(
            `${JSON.stringify({
              sessionId: targetId,
              status: "aborted",
              text: "",
            })}\n`,
          );
        }
        process.exitCode = 1;
      };

      const onSigint = () => {
        if (denyActivePrompt()) return;
        if (interrupted) {
          if (sigintPhase === "posting") {
            clearPostingGraceTimer();
            postingAbort.abort();
          }
          return;
        }
        interrupted = true;
        sigintController.abort();
        if (!json) out.write(`\n${t.taskInterrupted()}\n`);
        if (sigintPhase === "before_post") {
          stream.close();
          return;
        }
        if (sigintPhase === "posting") {
          postingGraceTimer = setTimeout(() => {
            postingGraceTimer = undefined;
            postingAbort.abort();
          }, 500);
          postingGraceTimer.unref?.();
        }
      };
      process.on("SIGINT", onSigint);
      try {
        try {
          await stream.waitReady();
        } catch (err) {
          if (interrupted) {
            emitAbortedAndExit();
            return;
          }
          throw err;
        }
        let preAnchor: PrePostHistoryAnchor | undefined;
        let anchorFailed = false;
        let liveCursor: string | undefined;
        if (existingSession) {
          const anchorCap = await capturePrePostAnchor(
            client,
            session.sessionId,
            sigintController.signal,
          );
          if (anchorCap.interrupted || interrupted) {
            emitAbortedAndExit();
            return;
          }
          preAnchor = anchorCap.anchor;
          anchorFailed = anchorCap.anchorFailed === true;
          liveCursor = anchorCap.liveCursor;
        }
        const pre = await stream.drainBeforePost(liveCursor);
        if (interrupted) {
          emitAbortedAndExit();
          return;
        }
        sigintPhase = "posting";
        let created: TaskCreateResponse | undefined;
        try {
          const postRaced = await requestBounded<TaskCreateResponse>(
            client,
            "POST",
            `/api/sessions/${encInitialId}/tasks`,
            taskBody,
            { interruptSignal: postingAbort.signal },
          );
          clearPostingGraceTimer();
          if (postRaced.interrupted || postRaced.timedOut) {
            if (!existingSession || (pre.state === "idle" && !stream.hasBufferedIdle())) {
              dispatchAbortOnce();
            }
            emitAbortedAndExit();
            return;
          }
          created = postRaced.value;
        } catch (postErr) {
          clearPostingGraceTimer();
          if (postingAbort.signal.aborted) {
            if (!existingSession || (pre.state === "idle" && !stream.hasBufferedIdle())) {
              dispatchAbortOnce();
            }
            emitAbortedAndExit();
            return;
          }
          throw postErr;
        }
        targetId = created?.sessionId || session.sessionId;
        const deadlineMs = timeoutMs !== undefined ? Date.now() + timeoutMs : undefined;
        const effectivePreAnchor = targetId === session.sessionId ? preAnchor : undefined;
        const effectiveAnchorFailed = targetId === session.sessionId && anchorFailed;

        let result: WatchTaskResult | undefined;
        let seedRecords: AmspRecord[] | undefined;
        let seedOmitted: number | undefined;
        let seedRenderedToStream = false;
        let initialApprovals: ServerEventFrame[] | undefined = pre.pendingApprovals;
        let initialResyncError: TaskFailure | undefined;

        if (targetId !== session.sessionId) {
          sigintPhase = "awaiting_start";
          initialApprovals = undefined;
          stream.close();
          stream = new SessionStream(client, targetId, t);
          const readyRaced = await raceDeadline(stream.waitReady(), deadlineMs, {
            interruptSignal: sigintController.signal,
          });
          if (readyRaced.interrupted) {
            dispatchAbortOnce();
            emitAbortedAndExit();
            return;
          }
          if (readyRaced.timedOut) {
            emitSoftYield();
            return;
          }
          const replacedState = readyRaced.value;
          let replacedRes: MessagesResponse | undefined;
          let replacedErr: unknown;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const msgRaced = await requestBounded<MessagesResponse>(
                client,
                "GET",
                `/api/sessions/${encodeURIComponent(targetId)}/messages?live=run`,
                undefined,
                {
                  ...(deadlineMs !== undefined ? { deadlineMs } : {}),
                  interruptSignal: sigintController.signal,
                },
              );
              if (msgRaced.interrupted) {
                if (replacedState !== "idle" && !stream.hasBufferedIdle()) {
                  dispatchAbortOnce();
                }
                emitAbortedAndExit();
                return;
              }
              if (msgRaced.timedOut) {
                emitSoftYield();
                return;
              }
              replacedRes = msgRaced.value;
              break;
            } catch (err) {
              replacedErr = err;
              if (err instanceof ApiError && err.status === 404) break;
              if (attempt === 0) {
                const waitRaced = await raceDeadline(
                  new Promise<void>((r) => setTimeout(r, 150)),
                  deadlineMs,
                  { interruptSignal: sigintController.signal },
                );
                if (waitRaced.interrupted) {
                  if (replacedState !== "idle" && !stream.hasBufferedIdle()) {
                    dispatchAbortOnce();
                  }
                  emitAbortedAndExit();
                  return;
                }
                if (waitRaced.timedOut) {
                  emitSoftYield();
                  return;
                }
              }
            }
          }
          if (replacedRes !== undefined) {
            const res = replacedRes;
            const allMessages = res.messages as unknown as AmspRecord[];
            if (res.live?.records !== undefined) {
              if (res.live.status === "idle") {
                const target = sliceTargetRunRecords(allMessages, {
                  expectedInputText: messageText,
                });
                const evaluated = evaluateTaskRecords(target, { requireNonEmptyTranscript: true });
                if (!json) renderCompletedRun(target, evaluated.result, out, t, messageText);
                texts.push(...evaluated.texts);
                result = evaluated.result;
              } else {
                const hydrated = await hydrateLiveRunRecords(client, targetId, res.live, {
                  expectedInputText: messageText,
                  ...(deadlineMs !== undefined ? { deadlineMs } : {}),
                  interruptSignal: sigintController.signal,
                });
                if (hydrated.timedOut) {
                  if (hydrated.interrupted) {
                    if (!stream.hasBufferedIdle()) dispatchAbortOnce();
                    emitAbortedAndExit();
                    return;
                  }
                  emitSoftYield();
                  return;
                }
                if (hydrated.records.length > 0 || hydrated.omitted > 0) {
                  if (renderer !== undefined && hydrated.records.length > 0) {
                    for (const rec of hydrated.records) renderer.handle(rec);
                    seedRenderedToStream = true;
                  }
                  stream.skipThrough(res.live.cursor);
                  seedRecords = hydrated.records;
                  seedOmitted = hydrated.omitted;
                }
              }
            } else if (replacedState === "idle") {
              const target = sliceTargetRunRecords(allMessages, {
                expectedInputText: messageText,
              });
              const evaluated = evaluateTaskRecords(target, { requireNonEmptyTranscript: true });
              if (!json) renderCompletedRun(target, evaluated.result, out, t, messageText);
              texts.push(...evaluated.texts);
              result = evaluated.result;
            }
          } else if (
            replacedState === "idle" &&
            !stream.hasBufferedQueuedOrRunningWork() &&
            !(replacedErr instanceof ApiError && replacedErr.status === 404)
          ) {
            const failure: TaskFailure = {
              code: replacedErr instanceof ApiError ? replacedErr.code : "resync_failed",
              message:
                replacedErr instanceof Error
                  ? replacedErr.message
                  : String(replacedErr ?? "Replacement session history read failed."),
            };
            if (!json) out.write(`${dim(t.llmFatalLabel(failure.message))}\n`);
            result = {
              aborted: false,
              failed: true,
              error: failure,
              errorNeedsPrint: false,
              timedOut: false,
            };
          }
          sigintPhase = result === undefined ? "watching" : "done";
        } else {
          sigintPhase = "awaiting_start";
          const started = await waitForTaskStart(stream, {
            initialState: pre.state,
            queued: false,
            existingSession,
            ...(effectivePreAnchor !== undefined ? { preAnchor: effectivePreAnchor } : {}),
            ...(effectiveAnchorFailed ? { anchorFailed: true } : {}),
            initialApprovals: pre.pendingApprovals,
            expectedInputText: messageText,
            client,
            sessionId: targetId,
            t,
            ...(renderer ? { renderer } : {}),
            ...(deadlineMs !== undefined ? { deadlineMs } : {}),
          });
          if (started.status === "timeout") {
            emitSoftYield();
            return;
          }
          if (started.status === "cancelled" || started.status === "ambiguous") {
            emitAbortedAndExit();
            return;
          }
          if (started.finished !== undefined) {
            sigintPhase = "done";
            if (!json) {
              renderCompletedRun(
                started.finished.records,
                started.finished.result,
                out,
                t,
                messageText,
              );
            }
            texts.push(...started.finished.texts);
            result = started.finished.result;
          } else {
            sigintPhase = "watching";
            if (started.seedRecords !== undefined) {
              for (const rec of started.seedRecords) renderer?.handle(rec);
              seedRenderedToStream = renderer !== undefined;
            }
            seedRecords = started.seedRecords;
            seedOmitted = started.seedOmitted;
            initialApprovals = started.pendingApprovals ?? pre.pendingApprovals;
            initialResyncError = started.resyncError;
          }
        }

        if (result === undefined) {
          let recoveredSlice: RecoveredRunSlice | undefined;
          result = await watchTask(stream, {
            client,
            sessionId: targetId,
            t,
            existingSession,
            ...(effectivePreAnchor !== undefined ? { preAnchor: effectivePreAnchor } : {}),
            ...(effectiveAnchorFailed ? { anchorFailed: true } : {}),
            ...(renderer ? { renderer } : {}),
            ...(!json ? { approvalPrompt: () => promptApproval({ t }) } : {}),
            ...(initialApprovals !== undefined && initialApprovals.length > 0
              ? { initialApprovals }
              : {}),
            ...(initialResyncError !== undefined ? { initialResyncError } : {}),
            expectedInputText: messageText,
            ...(seedRecords !== undefined ? { seedRecords } : {}),
            ...(seedOmitted !== undefined ? { seedOmitted } : {}),
            ...(seedRenderedToStream ? { seedRenderedToStream: true } : {}),
            ...(goalBudget !== null && !json ? { goal: { out } } : {}),
            ...(goalBudget !== null && json ? { goal: { out: new NullSink() } } : {}),
            interruptSignal: sigintController.signal,
            onAbortConfirmed: dispatchAbortOnce,
            onAssistantText: (text) => {
              texts.push(text);
            },
            onResetAssistantText: (next) => {
              texts.splice(0, texts.length, ...next);
            },
            onRecoveredRecords: (recs) => {
              recoveredSlice = recs;
            },
            ...(deadlineMs !== undefined ? { deadlineMs } : {}),
          });
          sigintPhase = "done";
          if (!json && !result.timedOut) {
            if (recoveredSlice !== undefined) {
              renderCompletedRun(
                recoveredSlice.records,
                result,
                out,
                t,
                messageText,
                recoveredSlice.tailCount,
              );
            } else if (result.failed && result.error !== undefined && result.errorNeedsPrint) {
              out.write(`${dim(t.llmFatalLabel(result.error.message))}\n`);
            }
          }
        }

        if (
          goalBudget !== null &&
          !result.timedOut &&
          result.goal === undefined &&
          !result.failed
        ) {
          const goalRecovered = await recoverGoalOutcome(client, targetId, messageText, deadlineMs);
          if (goalRecovered.timedOut) {
            emitSoftYield();
            return;
          }
          if (goalRecovered.goal !== undefined) {
            result = { ...result, goal: goalRecovered.goal };
          }
        }

        if (result.timedOut) {
          emitSoftYield();
          return;
        }
        const goalComplete = goalBudget !== null && result.goal?.outcome === "complete";
        const status =
          goalBudget !== null
            ? (result.goal?.outcome ?? (result.failed ? "failed" : "aborted"))
            : result.failed
              ? "failed"
              : result.aborted
                ? "aborted"
                : "completed";
        const error = !goalComplete ? result.error : undefined;
        if (json) {
          out.write(
            `${JSON.stringify({
              sessionId: targetId,
              status,
              text: texts.join("\n"),
              ...(error !== undefined ? { error } : {}),
            })}\n`,
          );
        }
        if (goalBudget !== null) {
          if (!goalComplete) process.exitCode = 1;
        } else if (result.failed || result.aborted) {
          process.exitCode = 1;
        }
      } finally {
        clearPostingGraceTimer();
        process.off("SIGINT", onSigint);
        stream.close();
      }
      if (!json) out.write("\n");
    });
}

/** Swallows goal round lines under --json (the outcome still reaches the JSON object). */
class NullSink {
  write(_chunk: string): boolean {
    return true;
  }
}

/** `penguin run`. */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.run",
        key: "run",
        summary: {
          en: "Run a single Task",
          zh: "单次运行一个 Task",
        },
      },
    ],
  },
})
export class RunCommand {
  @Bind("cli.run") command!: CliCommandCode<Messages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerRunCommand(node(command), ctx.messages);
      },
    };
  }
}
