/**
 * `penguin session input` — send a message into an existing session, or poll its last answer.
 *
 *   penguin session input [session_id] [-m <text>] [--timeout <duration>]
 *                         [--project-id <id>] [--agent-id <id>] [--json] [--server <url>]
 *
 * `[session_id]` accepts a full id or a unique fragment (e.g. the 8-hex tail `penguin
 * session ls` prints); omitted, it is the agent's most recent session (announced as a dim
 * `[latest]` line on stderr — see resolveSessionTarget), which makes bare `penguin
 * session input` the answer to "what did my agent last say".
 *
 * With `-m`: one atomic `POST /tasks` with `steerIfBusy` decides under the Session lock —
 * steering when a running Task accepts it, queueing behind a compaction, a settling or
 * bootstrapping run, or an idle deferred model switch, or starting a new Task when idle.
 * The default waits and renders the stream until the turn ends (exit 0 on completed, exit 1
 * on failed or aborted); `--timeout` bounds the wait with soft-yield semantics — on expiry
 * the command detaches (exit 0, the task keeps running server-side) instead of erroring.
 * `--timeout 0` is the degenerate window: return immediately after delivery — the one timeout
 * knob covers "don't wait" too.
 *
 * Without `-m`: **poll** — print the session's most recent complete assistant text
 * (an idempotent last-answer snapshot from the messages tail; thinking, tool output and
 * internal compaction summaries are skipped), mirroring `input_subagent`'s empty-prompt
 * semantics. Nothing is queued or steered. A running session is waited on (silently, no
 * rendering) up to the window before the snapshot is taken; still running at expiry prints
 * the current latest text plus the still-running note, exit 0 (`--timeout 0` snapshots
 * immediately).
 *
 * The fragment search scopes to the project (PENGUIN_PROJECT_ID / default_project);
 * a full session id needs no scope.
 * Docs: /docs/cli § "penguin session input".
 */
import type { Command } from "commander";
import {
  isEventMessage,
  isModelMessage,
  parseUserSteeringText,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import { toFallbackMarkdown } from "@prismshadow/a2ui";
import { renderHistory, StreamRenderer, dim } from "../render.js";
import { parseDurationMs } from "../duration.js";
import type { MessagesResponse, TaskCreateResponse } from "@prismshadow/penguin-server/api";
import type { Messages } from "@prismshadow/penguin-server/cli";
import {
  ApiError,
  denyActivePrompt,
  promptApproval,
  resolveAgentId,
  resolveConnection,
  resolveProjectId,
  ServerClient,
  shortSessionId,
} from "@prismshadow/penguin-server/cli";

import { getSessionInfo, getSessionMessages, resolveSessionTarget } from "../server-session.js";
import {
  capturePrePostAnchor,
  completedPostMessages,
  evaluateTaskRecords,
  hydrateLiveRunRecords,
  isMainDeliveredSteering,
  messagesAfterPreAnchor,
  raceDeadline,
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

/**
 * The most recent visible complete assistant text of the main session (poll's snapshot);
 * skips internal compaction summaries (`compaction_begin..compaction_end`) and subagents.
 */
export function latestAssistantText(messages: AmspRecord[]): string | null {
  let inCompaction = false;
  let latest: string | null = null;
  for (const msg of messages) {
    if ((msg.origin?.length ?? 0) > 0) continue;
    if (msg.type === "session_meta") {
      inCompaction = false;
      continue;
    }
    if (isEventMessage(msg)) {
      if (msg.payload.type === "compaction_begin") inCompaction = true;
      else if (msg.payload.type === "compaction_end" || msg.payload.type === "task_begin") {
        inCompaction = false;
      }
      continue;
    }
    if (!inCompaction && isModelMessage(msg)) {
      const p = msg.payload as { type?: string; role?: string; text?: string };
      if (p.type === "text" && p.role !== "user" && typeof p.text === "string") {
        latest = p.text;
      }
    }
  }
  return latest;
}

function renderCompletedInputRun(
  records: readonly AmspRecord[],
  result: WatchTaskResult,
  out: NodeJS.WritableStream,
  t: Messages,
  opts: { promptText: string; steered: boolean; tailCount?: number },
): void {
  if (opts.tailCount !== undefined) {
    if (opts.tailCount > 0 && records.length > 0) {
      let droppedPrompt = opts.steered;
      let removedBeforeCutoff = 0;
      const cutoff = Math.max(0, records.length - opts.tailCount);
      const filtered: AmspRecord[] = [];
      for (let i = 0; i < records.length; i++) {
        const m = records[i]!;
        if (!droppedPrompt && (m.origin?.length ?? 0) === 0 && isModelMessage(m)) {
          const p = m.payload as { type?: string; role?: string; text?: string; sender?: string };
          if (
            p.type === "text" &&
            p.role === "user" &&
            p.sender !== "harness" &&
            typeof p.text === "string" &&
            parseUserSteeringText(p.text) === null &&
            p.text === opts.promptText
          ) {
            droppedPrompt = true;
            if (i >= cutoff) removedBeforeCutoff += 1;
            continue;
          }
        }
        filtered.push(m);
      }
      const effectiveTail = Math.max(0, opts.tailCount - removedBeforeCutoff);
      if (effectiveTail > 0 && filtered.length > 0) {
        renderHistory(filtered, out, t, { tail: effectiveTail });
      }
    }
    if (result.failed && result.error !== undefined) {
      out.write(`${dim(t.llmFatalLabel(result.error.message))}\n`);
    }
    return;
  }

  let startIdx = 0;
  if (opts.steered) {
    startIdx = records.length;
    for (let i = records.length - 1; i >= 0; i--) {
      if (isMainDeliveredSteering(records[i]!, opts.promptText)) {
        startIdx = i;
        break;
      }
    }
  }
  let droppedInitialPrompt = opts.steered;
  const filtered = records.slice(startIdx).filter((m) => {
    if (!droppedInitialPrompt && (m.origin?.length ?? 0) === 0 && isModelMessage(m)) {
      const p = m.payload as { type?: string; role?: string; text?: string; sender?: string };
      if (
        p.type === "text" &&
        p.role === "user" &&
        p.sender !== "harness" &&
        typeof p.text === "string" &&
        parseUserSteeringText(p.text) === null &&
        p.text === opts.promptText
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

/** Registers `input` under the `penguin session` group (see session.ts). */
export function registerInputCommand(session: Command, t: Messages): void {
  session
    .command("input [sessionId]")
    .description(t.input.desc)
    .option("-m, --message <text>", t.input.message)
    .option("--timeout <duration>", t.common.timeout)
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.common.latestAgentId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (sessionRef: string | undefined, opts) => {
      const json = opts.json === true;
      if (opts.message !== undefined && String(opts.message).trim() === "") {
        process.stderr.write(`${t.error(t.usage.optionMissingArgument("-m, --message <text>"))}\n`);
        process.exitCode = 1;
        return;
      }
      let timeoutMs: number | undefined;
      if (opts.timeout !== undefined) {
        const parsed = parseDurationMs(String(opts.timeout));
        if (parsed === null) {
          process.stderr.write(`${t.error(t.client.timeoutInvalid(String(opts.timeout)))}\n`);
          process.exitCode = 1;
          return;
        }
        timeoutMs = parsed;
      }

      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const sessionId = await resolveSessionTarget(
        client,
        { ref: sessionRef, projectId, agentId: resolveAgentId(opts.agentId) },
        t,
      );
      if (sessionId === null) return;
      const out = process.stdout;

      // —— Poll form (no -m): print the last answer, waiting out a running turn first ——
      if (opts.message === undefined) {
        const info = await getSessionInfo(client, sessionId);
        let status: "idle" | "running" = info.status === "idle" ? "idle" : "running";
        if (status === "running" && timeoutMs !== 0) {
          const stream = new SessionStream(client, sessionId, t);
          try {
            const state = await stream.waitReady();
            if (state !== "idle") {
              const result = await watchTask(stream, {
                client,
                sessionId,
                t,
                ...(timeoutMs !== undefined ? { deadlineMs: Date.now() + timeoutMs } : {}),
              });
              status = result.timedOut ? "running" : "idle";
            } else {
              status = "idle";
            }
          } finally {
            stream.close();
          }
        }
        const text = latestAssistantText(await getSessionMessages(client, sessionId));
        if (json) {
          out.write(`${JSON.stringify({ sessionId, status, text: text ?? "" })}\n`);
        } else {
          if (text !== null) out.write(`${toFallbackMarkdown(text)}\n`);
          else out.write(`${dim(t.input.noReplyYet())}\n`);
          if (status === "running") {
            out.write(`${dim(t.client.stillRunning(shortSessionId(sessionId)))}\n`);
          }
        }
        return;
      }

      const text = String(opts.message);
      const encSessionId = encodeURIComponent(sessionId);
      const postInterruptedSentinel = Symbol("postInterrupted");
      const postWithSignal = async <T>(
        apiPath: string,
        body: unknown,
        signal?: AbortSignal,
      ): Promise<T | undefined> => {
        if (signal === undefined) {
          return client.request<T>("POST", apiPath, body);
        }
        const raced = await requestBounded<T>(client, "POST", apiPath, body, {
          interruptSignal: signal,
        });
        if (raced.interrupted || raced.timedOut) {
          throw postInterruptedSentinel;
        }
        return raced.value;
      };
      const deliver = async (signal?: AbortSignal): Promise<TaskCreateResponse> => {
        try {
          const res = await postWithSignal<TaskCreateResponse>(
            `/api/sessions/${encSessionId}/tasks`,
            {
              input: [{ type: "text", text }],
              steerIfBusy: true,
            },
            signal,
          );
          return res ?? { sessionId };
        } catch (err) {
          if (err === postInterruptedSentinel || signal?.aborted) throw postInterruptedSentinel;
          if (!(err instanceof ApiError)) throw err;
          if (err.code === "compacting") {
            const res = await postWithSignal<TaskCreateResponse>(
              `/api/sessions/${encSessionId}/tasks`,
              {
                input: [{ type: "text", text }],
                queueIfBusy: true,
              },
              signal,
            );
            return res ?? { sessionId, queued: true };
          }
          if (err.code !== "task_in_progress") throw err;
          try {
            await postWithSignal(`/api/sessions/${encSessionId}/steer`, { text }, signal);
            return { sessionId, queued: false, steered: true };
          } catch (steerErr) {
            if (steerErr === postInterruptedSentinel || signal?.aborted) {
              throw postInterruptedSentinel;
            }
            if (!(steerErr instanceof ApiError) || steerErr.code !== "not_running") throw steerErr;
            const res = await postWithSignal<TaskCreateResponse>(
              `/api/sessions/${encSessionId}/tasks`,
              {
                input: [{ type: "text", text }],
                queueIfBusy: true,
              },
              signal,
            );
            return res ?? { sessionId };
          }
        }
      };

      if (timeoutMs === 0) {
        const delivered = await deliver();
        const targetId = delivered.sessionId || sessionId;
        if (json) out.write(`${JSON.stringify({ sessionId: targetId, status: "running" })}\n`);
        else out.write(`${dim(t.client.stillRunning(shortSessionId(targetId)))}\n`);
        return;
      }

      let stream = new SessionStream(client, sessionId, t);
      let targetId = sessionId;
      let deadlineMs: number | undefined;
      const renderer = json ? undefined : new StreamRenderer(out, t);
      const texts: string[] = [];
      let interrupted = false;
      const sigintController = new AbortController();
      const postingAbort = new AbortController();
      let postingGraceTimer: ReturnType<typeof setTimeout> | undefined;
      let sigintPhase:
        "before_post" | "posting" | "queued" | "awaiting_start" | "watching" | "done" =
        "before_post";
      let queuedFollowUpId: string | undefined;
      let queueAmbiguous = false;
      let queueUnconfirmed = false;
      let queueLegacyWithoutIds = false;
      let recallDispatched = false;
      let recallSucceeded = false;
      let recallPromise: Promise<void> | undefined;
      let recallFailure: TaskFailure | undefined;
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

      const emitFailedAndExit = (failure: TaskFailure) => {
        if (json) {
          out.write(
            `${JSON.stringify({
              sessionId: targetId,
              status: "failed",
              text: "",
              error: failure,
            })}\n`,
          );
        } else {
          process.stderr.write(`${t.error(failure.message)}\n`);
        }
        process.exitCode = 1;
      };

      const recallQueuedById = (id: string): Promise<void> => {
        if (recallPromise !== undefined) return recallPromise;
        recallDispatched = true;
        const runRecall = async (): Promise<void> => {
          const encTarget = encodeURIComponent(targetId);
          const apiPath = `/api/sessions/${encTarget}/follow-ups/${encodeURIComponent(id)}`;
          const recallCapMs =
            deadlineMs !== undefined ? Math.min(deadlineMs, Date.now() + 2000) : Date.now() + 2000;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const raced = await requestBounded(client, "DELETE", apiPath, undefined, {
                deadlineMs: recallCapMs,
              });
              if (raced.timedOut || raced.interrupted) {
                recallFailure = {
                  code: "cancel_unconfirmed",
                  message:
                    "Timed out before follow-up withdrawal was confirmed; message may remain scheduled on the server.",
                };
                stream.close();
                return;
              }
              recallSucceeded = true;
              stream.close();
              return;
            } catch (err) {
              if (
                err instanceof ApiError &&
                (err.code === "follow_up_started" || err.status === 404)
              ) {
                return;
              }
              if (attempt === 0) {
                const waitRaced = await raceDeadline(
                  new Promise<void>((r) => setTimeout(r, 150)),
                  recallCapMs,
                );
                if (waitRaced.timedOut || waitRaced.interrupted) {
                  recallFailure = {
                    code: "cancel_unconfirmed",
                    message:
                      "Timed out before follow-up withdrawal was confirmed; message may remain scheduled on the server.",
                  };
                  stream.close();
                  return;
                }
                continue;
              }
              recallFailure = {
                code: err instanceof ApiError ? err.code : "recall_failed",
                message: err instanceof Error ? err.message : String(err),
              };
              stream.close();
              return;
            }
          }
        };
        recallPromise = runRecall();
        return recallPromise;
      };

      const failUnrecallableQueue = (code: string, message: string): void => {
        if (recallDispatched || recallFailure !== undefined) return;
        recallFailure = { code, message };
        stream.close();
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
          return;
        }
        if (sigintPhase === "queued") {
          if (queuedFollowUpId !== undefined) {
            void recallQueuedById(queuedFollowUpId);
          } else if (queueAmbiguous) {
            failUnrecallableQueue(
              "cancel_ambiguous",
              "Queued message could not be uniquely identified to withdraw; it remains scheduled on the server.",
            );
          } else if (queueUnconfirmed) {
            failUnrecallableQueue(
              "cancel_unconfirmed",
              "Interrupted after stream resync before queued follow-up ID arrived; message may remain scheduled on the server.",
            );
          } else if (queueLegacyWithoutIds) {
            failUnrecallableQueue(
              "cancel_unsupported",
              "Server does not expose queued follow-up IDs; queued message remains scheduled on the server.",
            );
          }
          return;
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
        const anchorCap = await capturePrePostAnchor(client, sessionId, sigintController.signal);
        if (anchorCap.interrupted || interrupted) {
          emitAbortedAndExit();
          return;
        }
        const pre = await stream.drainBeforePost(anchorCap.liveCursor);
        if (interrupted) {
          emitAbortedAndExit();
          return;
        }

        sigintPhase = "posting";
        let delivered: TaskCreateResponse;
        try {
          delivered = await deliver(postingAbort.signal);
          clearPostingGraceTimer();
        } catch (postErr) {
          clearPostingGraceTimer();
          if (postErr === postInterruptedSentinel || postingAbort.signal.aborted) {
            if (pre.state === "idle" && !stream.hasBufferedIdle()) {
              dispatchAbortOnce();
              emitAbortedAndExit();
              return;
            }
            emitFailedAndExit({
              code: "cancel_unconfirmed",
              message:
                "Interrupted before delivery completed; message may remain scheduled on the server.",
            });
            return;
          }
          throw postErr;
        }
        targetId = delivered.sessionId || sessionId;
        deadlineMs = timeoutMs !== undefined ? Date.now() + timeoutMs : undefined;
        const preAnchor: PrePostHistoryAnchor | undefined =
          targetId === sessionId ? anchorCap.anchor : undefined;
        const effectiveAnchorFailed = targetId === sessionId && anchorCap.anchorFailed === true;

        let result: WatchTaskResult | undefined;
        let seedRecords: AmspRecord[] | undefined;
        let seedOmitted: number | undefined;
        let seedRenderedToStream = false;
        let initialInCompaction = false;
        let initialTaskLifecycle: "none" | "open" | "closed" = "none";
        let initialApprovals: ServerEventFrame[] | undefined = pre.pendingApprovals;
        let initialResyncError: TaskFailure | undefined;
        let initialSawSteeringProtocol = false;
        let initialSawReturnedSteering = false;
        let minSteeringCount: number | undefined;
        let minDeliveredSteeringCount: number | undefined;
        let initialDeliveredSteeringCount: number | undefined;
        let prePendingSteeringIds: ReadonlySet<string> | undefined;

        if (targetId !== sessionId) {
          initialApprovals = undefined;
          stream.close();
          stream = new SessionStream(client, targetId, t);
          if (delivered.queued === true) {
            sigintPhase = "queued";
          } else {
            sigintPhase = "awaiting_start";
          }
          const readyRaced = await raceDeadline(stream.waitReady(), deadlineMs, {
            interruptSignal: sigintController.signal,
          });
          if (readyRaced.interrupted) {
            if (delivered.queued === true) {
              emitFailedAndExit(
                recallFailure ?? {
                  code: "cancel_unconfirmed",
                  message:
                    "Interrupted before queued follow-up ID arrived; message may remain scheduled on the server.",
                },
              );
              return;
            }
            dispatchAbortOnce();
            emitAbortedAndExit();
            return;
          }
          if (readyRaced.timedOut) {
            emitSoftYield();
            return;
          }
          const replacedState = readyRaced.value;
          let replacedPostCursor: string | undefined;
          let replacedPostCursorUnconfirmed = false;
          let replacedRes: MessagesResponse | undefined;
          let replacedErr: unknown;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const curCapMs =
                delivered.queued === true && interrupted
                  ? deadlineMs !== undefined
                    ? Math.min(deadlineMs, Date.now() + 2000)
                    : Date.now() + 2000
                  : deadlineMs;
              const msgRaced = await requestBounded<MessagesResponse>(
                client,
                "GET",
                `/api/sessions/${encodeURIComponent(targetId)}/messages?live=run`,
                undefined,
                {
                  ...(curCapMs !== undefined ? { deadlineMs: curCapMs } : {}),
                  ...(delivered.queued !== true
                    ? { interruptSignal: sigintController.signal }
                    : {}),
                },
              );
              if (msgRaced.interrupted) {
                if (replacedState !== "idle" && !stream.hasBufferedIdle()) dispatchAbortOnce();
                emitAbortedAndExit();
                return;
              }
              if (msgRaced.timedOut) {
                if (delivered.queued === true && interrupted) {
                  replacedPostCursorUnconfirmed = true;
                  break;
                }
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
                  {
                    ...(delivered.queued !== true
                      ? { interruptSignal: sigintController.signal }
                      : {}),
                  },
                );
                if (waitRaced.interrupted) {
                  if (replacedState !== "idle" && !stream.hasBufferedIdle()) dispatchAbortOnce();
                  emitAbortedAndExit();
                  return;
                }
                if (waitRaced.timedOut) {
                  emitSoftYield();
                  return;
                }
                continue;
              }
              replacedPostCursorUnconfirmed = true;
            }
          }
          if (replacedRes !== undefined) {
            const res = replacedRes;
            replacedPostCursor = res.live?.cursor;
            const allMessages = res.messages as unknown as AmspRecord[];
            if (res.live?.records !== undefined && delivered.queued !== true) {
              if (res.live.status === "idle") {
                const target = sliceTargetRunRecords(allMessages, {
                  ...(delivered.steered === true
                    ? { afterSteeringText: text }
                    : { expectedInputText: text }),
                });
                const evaluated = evaluateTaskRecords(target, {
                  requireNonEmptyTranscript: true,
                  ...(delivered.steered === true ? { afterSteeringText: text } : {}),
                });
                if (!json) {
                  renderCompletedInputRun(target, evaluated.result, out, t, {
                    promptText: text,
                    steered: delivered.steered === true,
                  });
                }
                texts.push(...evaluated.texts);
                result = evaluated.result;
              } else {
                const hydrated = await hydrateLiveRunRecords(client, targetId, res.live, {
                  ...(delivered.steered === true
                    ? { afterSteeringText: text }
                    : { expectedInputText: text }),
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
                    if (delivered.steered === true) {
                      const idx = hydrated.records.findLastIndex((m) =>
                        isMainDeliveredSteering(m, text),
                      );
                      if (idx >= 0) {
                        const preSteer = evaluateTaskRecords(hydrated.records.slice(0, idx));
                        renderer.syncCompactionState(preSteer.inCompaction);
                        for (const rec of hydrated.records.slice(idx)) renderer.handle(rec);
                      }
                    } else {
                      for (const rec of hydrated.records) renderer.handle(rec);
                    }
                    seedRenderedToStream = true;
                  }
                  stream.skipThrough(res.live.cursor);
                  seedRecords = hydrated.records;
                  seedOmitted = hydrated.omitted;
                }
              }
            } else if (replacedState === "idle" && delivered.queued !== true) {
              const target = sliceTargetRunRecords(allMessages, {
                ...(delivered.steered === true
                  ? { afterSteeringText: text }
                  : { expectedInputText: text }),
              });
              const evaluated = evaluateTaskRecords(target, {
                requireNonEmptyTranscript: true,
                ...(delivered.steered === true ? { afterSteeringText: text } : {}),
              });
              if (!json) {
                renderCompletedInputRun(target, evaluated.result, out, t, {
                  promptText: text,
                  steered: delivered.steered === true,
                });
              }
              texts.push(...evaluated.texts);
              result = evaluated.result;
            }
          } else if (
            delivered.queued !== true &&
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
          if (delivered.queued !== true) {
            sigintPhase = result === undefined ? "watching" : "done";
          }
          if (delivered.queued === true && result === undefined) {
            const started = await waitForTaskStart(stream, {
              initialState: replacedState,
              queued: true,
              existingSession: true,
              interruptSignal: sigintController.signal,
              queuedText: text,
              ...(replacedPostCursor !== undefined ? { postCursor: replacedPostCursor } : {}),
              ...(replacedPostCursorUnconfirmed ? { postCursorUnconfirmed: true } : {}),
              onQueuedId: (id) => {
                queuedFollowUpId = id;
                if (interrupted && sigintPhase === "queued") void recallQueuedById(id);
              },
              onAmbiguousQueue: () => {
                queueAmbiguous = true;
                if (interrupted && sigintPhase === "queued") {
                  failUnrecallableQueue(
                    "cancel_ambiguous",
                    "Queued message could not be uniquely identified to withdraw; it remains scheduled on the server.",
                  );
                }
              },
              onUnconfirmedQueue: () => {
                queueUnconfirmed = true;
                if (interrupted && sigintPhase === "queued") {
                  failUnrecallableQueue(
                    "cancel_unconfirmed",
                    "Interrupted after stream resync before queued follow-up ID arrived; message may remain scheduled on the server.",
                  );
                }
              },
              onLegacyQueueWithoutIds: () => {
                queueLegacyWithoutIds = true;
                if (interrupted && sigintPhase === "queued") {
                  failUnrecallableQueue(
                    "cancel_unsupported",
                    "Server does not expose queued follow-up IDs; queued message remains scheduled on the server.",
                  );
                }
              },
              client,
              sessionId: targetId,
              t,
              ...(renderer ? { renderer } : {}),
              ...(!json ? { approvalPrompt: () => promptApproval({ t }) } : {}),
              ...(deadlineMs !== undefined ? { deadlineMs } : {}),
            });
            if (recallPromise !== undefined) {
              await recallPromise;
            }
            if (started.status === "ambiguous") {
              emitFailedAndExit(
                recallFailure ?? {
                  code: "ambiguous_follow_up",
                  message:
                    "Multiple identical follow-up messages were queued concurrently; could not uniquely attribute which Task run belongs to this command.",
                },
              );
              return;
            }
            if (started.status === "timeout") {
              if (interrupted) {
                if (recallSucceeded) {
                  emitAbortedAndExit();
                  return;
                }
                emitFailedAndExit(
                  recallFailure ?? {
                    code: "cancel_unconfirmed",
                    message:
                      "Interrupted before follow-up withdrawal was confirmed; message may remain scheduled on the server.",
                  },
                );
                return;
              }
              emitSoftYield();
              return;
            }
            if (started.status === "cancelled") {
              if (recallFailure !== undefined) {
                emitFailedAndExit(recallFailure);
                return;
              }
              emitAbortedAndExit();
              return;
            }
            if (started.finished !== undefined) {
              sigintPhase = "done";
              if (!json) {
                renderCompletedInputRun(started.finished.records, started.finished.result, out, t, {
                  promptText: text,
                  steered: false,
                });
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
              initialApprovals = started.pendingApprovals;
              initialResyncError = started.resyncError;
            }
          }
        } else if (delivered.steered === true) {
          sigintPhase = "awaiting_start";
          const steered = await stream.advanceAfterSteer(pre, text);
          let sawRunning = steered.sawRunning;
          let alreadyEnded = steered.alreadyEnded;
          initialInCompaction = steered.inCompaction;
          initialTaskLifecycle = steered.taskLifecycle;
          initialApprovals = steered.pendingApprovals;
          initialSawSteeringProtocol = steered.sawSteeringProtocol;
          initialSawReturnedSteering = steered.sawReturnedSteering;
          const trimmedSteer = text.trim();
          const deliveredBaseline =
            steered.crossedIdleBoundary || anchorCap.liveStatus === "idle"
              ? 0
              : anchorCap.liveRecords.filter((m) => isMainDeliveredSteering(m, text)).length +
                pre.postCursorDeliveredSteerTexts.filter((s) => s === text || s === trimmedSteer)
                  .length;
          minDeliveredSteeringCount = deliveredBaseline + 1;
          prePendingSteeringIds = steered.remainingPrePendingSteerIds;
          minSteeringCount = deliveredBaseline + steered.remainingPrePendingSteerIds.size + 1;
          initialDeliveredSteeringCount = deliveredBaseline + steered.consumedSteerDeliveries;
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
              if (!alreadyEnded && !stream.hasBufferedIdle()) dispatchAbortOnce();
              emitAbortedAndExit();
              return;
            }
            if (msgRaced.timedOut) {
              emitSoftYield();
              return;
            }
            const res = msgRaced.value;
            const allMessages = res.messages as unknown as AmspRecord[];
            const completedWindow = messagesAfterPreAnchor(allMessages, preAnchor);
            const completedSteerMatches = completedWindow.filter((m) =>
              isMainDeliveredSteering(m, text),
            ).length;
            const completedHasSteer =
              !effectiveAnchorFailed && completedSteerMatches >= minDeliveredSteeringCount;
            if (res.live?.records !== undefined) {
              const liveSteerMatches = res.live.records.filter((m) =>
                isMainDeliveredSteering(m, text),
              ).length;
              const movedPastOurSteer =
                res.live.status !== "idle" &&
                liveSteerMatches < minDeliveredSteeringCount &&
                completedHasSteer;
              if (res.live.status !== "idle" && !movedPastOurSteer) {
                sawRunning = true;
                const hydrated = await hydrateLiveRunRecords(client, targetId, res.live, {
                  ...(preAnchor !== undefined ? { preAnchor } : {}),
                  ...(effectiveAnchorFailed ? { anchorFailed: true } : {}),
                  afterSteeringText: text,
                  ...(deadlineMs !== undefined ? { deadlineMs } : {}),
                  interruptSignal: sigintController.signal,
                });
                if (hydrated.timedOut) {
                  if (hydrated.interrupted) {
                    if (!alreadyEnded && !stream.hasBufferedIdle()) dispatchAbortOnce();
                    emitAbortedAndExit();
                    return;
                  }
                  emitSoftYield();
                  return;
                }
                if (hydrated.records.length > 0 || hydrated.omitted > 0) {
                  if (renderer !== undefined && hydrated.records.length > 0) {
                    const requiredCount = minSteeringCount;
                    const matchIndices: number[] = [];
                    for (let i = 0; i < hydrated.records.length; i++) {
                      if (isMainDeliveredSteering(hydrated.records[i]!, text)) {
                        matchIndices.push(i);
                      }
                    }
                    if (matchIndices.length >= requiredCount) {
                      const idx = matchIndices[requiredCount - 1]!;
                      const preSteer = evaluateTaskRecords(hydrated.records.slice(0, idx));
                      renderer.syncCompactionState(preSteer.inCompaction);
                      for (const rec of hydrated.records.slice(idx)) renderer.handle(rec);
                    }
                    seedRenderedToStream = true;
                  }
                  stream.skipThrough(res.live.cursor);
                  seedRecords = hydrated.records;
                  seedOmitted = hydrated.omitted;
                }
              } else if (
                (res.live.status === "idle" || movedPastOurSteer) &&
                (completedSteerMatches >= minSteeringCount ||
                  ((steered.alreadyEnded || movedPastOurSteer) &&
                    (completedHasSteer || (!effectiveAnchorFailed && completedWindow.length > 0))))
              ) {
                alreadyEnded = true;
                const target = completedHasSteer
                  ? sliceTargetRunRecords(allMessages, {
                      ...(preAnchor !== undefined ? { preAnchor } : {}),
                      ...(effectiveAnchorFailed ? { anchorFailed: true } : {}),
                      preferEarliestAfterAnchor: true,
                      afterSteeringText: text,
                    })
                  : sliceTargetRunRecords(allMessages, {
                      ...(preAnchor !== undefined ? { preAnchor } : {}),
                      ...(effectiveAnchorFailed ? { anchorFailed: true } : {}),
                    });
                const evaluated = evaluateTaskRecords(target, {
                  afterSteeringText: text,
                  minSteeringCount,
                  minDeliveredSteeringCount,
                  sawReturnedSteering: steered.sawReturnedSteering,
                  requireNonEmptyTranscript: true,
                });
                if (!json) {
                  renderCompletedInputRun(target, evaluated.result, out, t, {
                    promptText: text,
                    steered: true,
                  });
                }
                texts.push(...evaluated.texts);
                result = evaluated.result;
              }
            }
          } catch {
            // Optional on minimal test servers without `/messages?live=run`.
          }
          if (result === undefined && !sawRunning) {
            const started = await waitForTaskStart(stream, {
              initialState: "idle",
              queued: false,
              existingSession: true,
              ...(preAnchor !== undefined ? { preAnchor } : {}),
              ...(effectiveAnchorFailed ? { anchorFailed: true } : {}),
              initialApprovals: steered.pendingApprovals,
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
                renderCompletedInputRun(started.finished.records, started.finished.result, out, t, {
                  promptText: text,
                  steered: true,
                });
              }
              texts.push(...started.finished.texts);
              result = started.finished.result;
            } else {
              if (renderer !== undefined && started.seedRecords !== undefined) {
                const idx = started.seedRecords.findLastIndex((m) =>
                  isMainDeliveredSteering(m, text),
                );
                if (idx >= 0) {
                  const preSteer = evaluateTaskRecords(started.seedRecords.slice(0, idx));
                  renderer.syncCompactionState(preSteer.inCompaction);
                  for (const rec of started.seedRecords.slice(idx)) renderer.handle(rec);
                }
                seedRenderedToStream = true;
              }
              seedRecords = started.seedRecords;
              seedOmitted = started.seedOmitted;
              initialApprovals = started.pendingApprovals ?? steered.pendingApprovals;
              initialResyncError = started.resyncError;
            }
          }
          sigintPhase = result === undefined ? "watching" : "done";
        } else {
          let postCursor: string | undefined;
          let postCursorUnconfirmed = false;
          if (delivered.queued === true) {
            sigintPhase = "queued";
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                const curCapMs = interrupted
                  ? deadlineMs !== undefined
                    ? Math.min(deadlineMs, Date.now() + 2000)
                    : Date.now() + 2000
                  : deadlineMs;
                const curRaced = await requestBounded<MessagesResponse>(
                  client,
                  "GET",
                  `/api/sessions/${encodeURIComponent(targetId)}/messages?live=run&tailLimit=1`,
                  undefined,
                  { ...(curCapMs !== undefined ? { deadlineMs: curCapMs } : {}) },
                );
                if (curRaced.timedOut || curRaced.interrupted) {
                  if (interrupted) {
                    postCursorUnconfirmed = true;
                    break;
                  }
                  emitSoftYield();
                  return;
                }
                postCursor = curRaced.value.live?.cursor;
                break;
              } catch (err) {
                if (err instanceof ApiError && err.status === 404) break;
                if (attempt === 0) {
                  const waitRaced = await raceDeadline(
                    new Promise<void>((r) => setTimeout(r, 150)),
                    deadlineMs,
                  );
                  if (waitRaced.timedOut) {
                    if (interrupted) {
                      postCursorUnconfirmed = true;
                      break;
                    }
                    emitSoftYield();
                    return;
                  }
                  continue;
                }
                postCursorUnconfirmed = true;
              }
            }
          } else {
            sigintPhase = "awaiting_start";
          }
          const started = await waitForTaskStart(stream, {
            initialState: pre.state,
            queued: delivered.queued === true,
            existingSession: true,
            ...(preAnchor !== undefined ? { preAnchor } : {}),
            ...(effectiveAnchorFailed ? { anchorFailed: true } : {}),
            ...(postCursor !== undefined ? { postCursor } : {}),
            ...(postCursorUnconfirmed ? { postCursorUnconfirmed: true } : {}),
            ...(delivered.queued === true ? { interruptSignal: sigintController.signal } : {}),
            initialFollowUpIds: pre.followUpIds,
            queuedText: text,
            expectedInputText: text,
            onQueuedId: (id) => {
              queuedFollowUpId = id;
              if (interrupted && sigintPhase === "queued") {
                void recallQueuedById(id);
              }
            },
            onAmbiguousQueue: () => {
              queueAmbiguous = true;
              if (interrupted && sigintPhase === "queued") {
                failUnrecallableQueue(
                  "cancel_ambiguous",
                  "Queued message could not be uniquely identified to withdraw; it remains scheduled on the server.",
                );
              }
            },
            onUnconfirmedQueue: () => {
              queueUnconfirmed = true;
              if (interrupted && sigintPhase === "queued") {
                failUnrecallableQueue(
                  "cancel_unconfirmed",
                  "Interrupted after stream resync before queued follow-up ID arrived; message may remain scheduled on the server.",
                );
              }
            },
            onLegacyQueueWithoutIds: () => {
              queueLegacyWithoutIds = true;
              if (interrupted && sigintPhase === "queued") {
                failUnrecallableQueue(
                  "cancel_unsupported",
                  "Server does not expose queued follow-up IDs; queued message remains scheduled on the server.",
                );
              }
            },
            initialApprovals: pre.pendingApprovals,
            client,
            sessionId: targetId,
            t,
            ...(renderer ? { renderer } : {}),
            ...(!json ? { approvalPrompt: () => promptApproval({ t }) } : {}),
            ...(deadlineMs !== undefined ? { deadlineMs } : {}),
          });
          if (recallPromise !== undefined) {
            await recallPromise;
          }
          if (started.status === "ambiguous") {
            emitFailedAndExit(
              recallFailure ?? {
                code: "ambiguous_follow_up",
                message:
                  "Multiple identical follow-up messages were queued concurrently; could not uniquely attribute which Task run belongs to this command.",
              },
            );
            return;
          }
          if (started.status === "timeout") {
            if (delivered.queued === true && interrupted) {
              if (recallSucceeded) {
                emitAbortedAndExit();
                return;
              }
              emitFailedAndExit(
                recallFailure ?? {
                  code: "cancel_unconfirmed",
                  message:
                    "Interrupted before follow-up withdrawal was confirmed; message may remain scheduled on the server.",
                },
              );
              return;
            }
            emitSoftYield();
            return;
          }
          if (started.status === "cancelled") {
            if (recallFailure !== undefined) {
              emitFailedAndExit(recallFailure);
              return;
            }
            emitAbortedAndExit();
            return;
          }
          if (started.finished !== undefined) {
            sigintPhase = "done";
            if (!json) {
              renderCompletedInputRun(started.finished.records, started.finished.result, out, t, {
                promptText: text,
                steered: false,
              });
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
            existingSession: true,
            ...(preAnchor !== undefined ? { preAnchor } : {}),
            ...(effectiveAnchorFailed ? { anchorFailed: true } : {}),
            ...(delivered.queued === true ? { wasQueued: true } : {}),
            ...(renderer ? { renderer } : {}),
            ...(!json ? { approvalPrompt: () => promptApproval({ t }) } : {}),
            ...(initialInCompaction ? { initialInCompaction: true } : {}),
            ...(initialTaskLifecycle !== "none" ? { initialTaskLifecycle } : {}),
            ...(initialApprovals !== undefined && initialApprovals.length > 0
              ? { initialApprovals }
              : {}),
            ...(initialResyncError !== undefined ? { initialResyncError } : {}),
            ...(delivered.steered === true
              ? {
                  afterSteeringText: text,
                  ...(minSteeringCount !== undefined ? { minSteeringCount } : {}),
                  ...(minDeliveredSteeringCount !== undefined ? { minDeliveredSteeringCount } : {}),
                  ...(initialDeliveredSteeringCount !== undefined
                    ? { initialDeliveredSteeringCount }
                    : {}),
                  ...(prePendingSteeringIds !== undefined ? { prePendingSteeringIds } : {}),
                  initialSteeringIds: pre.steeringIds,
                  initialSawSteeringProtocol,
                  initialSawReturnedSteering,
                }
              : { expectedInputText: text }),
            ...(seedRecords !== undefined ? { seedRecords } : {}),
            ...(seedOmitted !== undefined ? { seedOmitted } : {}),
            ...(seedRenderedToStream ? { seedRenderedToStream: true } : {}),
            interruptSignal: sigintController.signal,
            onAbortConfirmed: dispatchAbortOnce,
            onAssistantText: (chunk) => {
              texts.push(chunk);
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
              renderCompletedInputRun(recoveredSlice.records, result, out, t, {
                promptText: text,
                steered: delivered.steered === true,
                tailCount: recoveredSlice.tailCount,
              });
            } else if (result.failed && result.error !== undefined && result.errorNeedsPrint) {
              out.write(`${dim(t.llmFatalLabel(result.error.message))}\n`);
            }
          }
        }

        if (result.timedOut) {
          emitSoftYield();
          return;
        }
        const status = result.failed ? "failed" : result.aborted ? "aborted" : "completed";
        if (json) {
          out.write(
            `${JSON.stringify({
              sessionId: targetId,
              status,
              text: texts.join("\n"),
              ...(result.error !== undefined ? { error: result.error } : {}),
            })}\n`,
          );
        }
        if (result.failed || result.aborted) process.exitCode = 1;
      } finally {
        clearPostingGraceTimer();
        process.off("SIGINT", onSigint);
        stream.close();
      }
    });
}
