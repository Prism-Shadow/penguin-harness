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
 * With `-m`: one POST /tasks with `steerIfBusy`, whatever the session is doing — an idle one
 * starts a new task, a running one takes the text as steering (delivered between turns), and
 * one compacting or between runs queues it behind the run under way. The default waits and
 * renders the stream until the turn completes — for a queued message, the run it starts;
 * Ctrl-C while it is still queued withdraws it rather than stopping the run ahead. A turn that
 * ends aborted or failed (a fatal or exhausted request, a failed compaction) exits 1, and
 * `--json` reports `failed` with the record's `error`. In a Session that asks, without a terminal,
 * a call that needs an approval ends the wait (unasked-approval.ts): the message's own run is
 * stopped (exit 1), and a run it only steered goes on, its call left waiting (exit 3). `--timeout`
 * bounds the wait with soft-yield semantics — on expiry the command detaches (exit 0, or 3 with a
 * question open; the task keeps running server-side) instead of erroring. `--timeout 0` is the
 * degenerate window: return immediately after delivery — the one timeout knob covers "don't wait"
 * too.
 *
 * Without `-m`: **poll** — print the session's most recent complete assistant text
 * (an idempotent last-answer snapshot from the messages tail; thinking, tool output and
 * compaction summaries are skipped), mirroring `input_subagent`'s empty-prompt semantics.
 * Nothing is queued or steered. A running session is waited on (silently, no rendering) up
 * to the window before the snapshot is taken; still running at expiry prints the current
 * latest text plus the still-running note, exit 0, or 3 when it waits for an approval, which is
 * said as soon as it is known. `--timeout 0` snapshots immediately and has not waited: exit 0.
 * An idle session whose last run failed or was stopped has its reason named, and exits 1. So does
 * one whose records the disk refuses: the end of its last run may be missing from the history.
 *
 * The fragment search scopes to the project (PENGUIN_PROJECT_ID / default_project);
 * a full session id needs no scope.
 * Docs: /docs/cli § "penguin session input".
 */
import type { Command } from "commander";
import { isEventMessage, isModelMessage, type AmspRecord } from "@prismshadow/penguin-core";
import type {
  SessionInfo,
  SessionUnsaved,
  TaskCreateResponse,
} from "@prismshadow/penguin-server/api";
import { toFallbackMarkdown } from "@prismshadow/a2ui";
import { StreamRenderer, dim } from "../render.js";
import { parseDurationMs } from "../duration.js";
import type { Messages } from "@prismshadow/penguin-server/cli";
import {
  promptApproval,
  resolveAgentId,
  resolveConnection,
  resolveProjectId,
  ServerClient,
  shortSessionId,
} from "@prismshadow/penguin-server/cli";

import { getSessionInfo, getSessionMessages, resolveSessionTarget } from "../server-session.js";
import { SessionStream, watchTask } from "../server-task.js";
import { lastRunEnd, type TaskEnd } from "../task-outcome.js";
import { jsonFailure, printsJson, sendMessage, type JsonProgress } from "../json-failure.js";
import {
  answerCommand,
  EXIT_APPROVAL_WAITING,
  hasTerminal,
  leaveBehind,
  modeAsks,
  UnaskedApproval,
} from "../unasked-approval.js";

/**
 * The most recent complete assistant text of the main session (poll's snapshot); null when none
 * exists yet. A compaction's summary, between its `compaction_begin` and `compaction_end` (or
 * the end of the history while one is open), is no answer.
 */
export function latestAssistantText(messages: AmspRecord[]): string | null {
  let latest: string | null = null;
  let inCompaction = false;
  for (const msg of messages) {
    if ((msg.origin?.length ?? 0) > 0) continue;
    if (isEventMessage(msg)) {
      if (msg.payload.type === "compaction_begin") inCompaction = true;
      if (msg.payload.type === "compaction_end") inCompaction = false;
      continue;
    }
    if (inCompaction || !isModelMessage(msg)) continue;
    const p = msg.payload as { type?: string; role?: string; text?: string };
    if (p.type === "text" && p.role !== "user" && typeof p.text === "string") latest = p.text;
  }
  return latest;
}

/** The calls that wait for an answer in a run that is known to have stopped at one. */
async function countWaiting(client: ServerClient, sessionId: string): Promise<number> {
  const session = await getSessionInfo(client, sessionId).catch(() => null);
  return Math.max(1, session?.pendingApprovalCount ?? 1);
}

/**
 * The history of a Session that was idle a moment ago, and how its last run ended; null when it
 * had none yet, or a new one has just begun. A run without an end has failed only if the Session
 * is idle after the history was read, and a second reading finds nothing more: PenguinHarness
 * went away in the middle of it. While the disk refuses records the history lacks them, so it
 * cannot tell which run was the last: `unsaved` instead. `before` is the Session as the command
 * found it, which may have been running then.
 */
async function readIdleSession(
  client: ServerClient,
  sessionId: string,
  before: SessionInfo,
): Promise<{ messages: AmspRecord[]; end: TaskEnd | null; unsaved?: SessionUnsaved }> {
  const info = before.status === "idle" ? before : await getSessionInfo(client, sessionId);
  const messages = await getSessionMessages(client, sessionId);
  if (info.unsaved !== undefined) return { messages, end: null, unsaved: info.unsaved };
  const last = lastRunEnd(messages);
  if (last === null || !last.open) return { messages, end: last?.end ?? null };
  if ((await getSessionInfo(client, sessionId)).status !== "idle") return { messages, end: null };
  const again = await getSessionMessages(client, sessionId);
  const now = lastRunEnd(again);
  const begun = now === null || (now.open && again.length > messages.length);
  return { messages: again, end: begun ? null : now.end };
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
      const progress: JsonProgress = json ? printsJson() : {};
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
      const agentId = resolveAgentId(opts.agentId);
      const sessionId = await resolveSessionTarget(
        client,
        { ref: sessionRef, projectId, agentId },
        t,
      );
      if (sessionId === null) {
        // No Session to act on; the hint is on stderr already.
        const object = jsonFailure(new Error(t.client.noSessionsYet(agentId, projectId)));
        if (object !== null) process.stdout.write(object);
        return;
      }
      progress.sessionId = sessionId;
      const out = process.stdout;

      // —— Poll form (no -m): print the last answer, waiting out a running turn first ——
      if (opts.message === undefined) {
        const info = await getSessionInfo(client, sessionId);
        let status: "idle" | "running" = info.status === "idle" ? "idle" : "running";
        // A run is under way: an error of this command's own does not tell how it ends.
        progress.sent = status === "running";
        // Said once, and before the wait, which an open question would make endless.
        let said = false;
        const sayItWaits = (): void => {
          const message = t.run.approvalWaits(answerCommand(client, sessionId, t));
          if (!said) process.stderr.write(`${dim(message)}\n`);
          said = true;
        };
        if (info.pendingApprovalCount > 0) sayItWaits();
        if (status === "running" && timeoutMs !== 0) {
          // Wait (silently — the snapshot is the output, not the stream) for the turn to
          // end, bounded by --timeout when given; unbounded like every waiting command
          // otherwise. A zero window skips the wait entirely: snapshot right away.
          const stream = new SessionStream(client, sessionId, t);
          try {
            const state = await stream.waitReady();
            if (state !== "idle") {
              const result = await watchTask(stream, {
                client,
                sessionId,
                t,
                // The snapshot is the final answer: owed background reports are waited out.
                untilQuiescent: {},
                onApprovalLeft: sayItWaits,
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
        const { messages, end, unsaved } =
          status === "idle"
            ? await readIdleSession(client, sessionId, info)
            : { messages: await getSessionMessages(client, sessionId), end: null };
        const text = latestAssistantText(messages);
        const error =
          unsaved !== undefined
            ? { code: "session_unsaved", message: t.input.unsaved(unsaved.reason) }
            : end !== null && end.status !== "completed"
              ? end.error
              : undefined;
        const approvals =
          status === "running"
            ? await leaveBehind(client, sessionId, t, { waited: timeoutMs !== 0, said })
            : {};
        if (json) {
          out.write(
            `${JSON.stringify({
              sessionId,
              status,
              text: text ?? "",
              ...approvals,
              ...(end !== null ? { lastRun: end.status } : {}),
              ...(error !== undefined ? { error } : {}),
            })}\n`,
          );
        } else {
          // Printed as the terminal shows replies: a2ui blocks as their text fallback. --json
          // keeps the stored text, which is what a program reading it expects.
          if (text !== null) out.write(`${toFallbackMarkdown(text)}\n`);
          else out.write(`${dim(t.input.noReplyYet())}\n`);
          if (status === "running") {
            out.write(`${dim(t.client.stillRunning(shortSessionId(sessionId)))}\n`);
          }
        }
        if (error !== undefined) {
          const failed = end?.status === "failed";
          const cause = end?.status === "aborted" ? t.abortCause(error.code) : undefined;
          const why = [cause, error.message].filter(Boolean).join(": ") || error.code;
          const line =
            end === null ? why : failed ? t.input.lastRunFailed(why) : t.input.lastRunStopped(why);
          process.stderr.write(`${t.error(line)}\n`);
          process.exitCode = 1;
        }
        return;
      }

      const text = String(opts.message);
      // One request whatever the Session is doing, as the chat sends its messages: idle, it
      // starts a Task; running, the run takes it as steering; compacting or between runs, it
      // waits in the queue for the run ahead to end. Choosing between /steer and /tasks on a
      // status read raced the Session changing state, and a compacting one took neither.
      const post = (): Promise<TaskCreateResponse> =>
        sendMessage(progress, () =>
          client.request<TaskCreateResponse>("POST", `/api/sessions/${sessionId}/tasks`, {
            input: [{ type: "text", text }],
            steerIfBusy: true,
          }),
        );

      if (timeoutMs === 0) {
        // The zero window: deliver and return — no subscription, no rendering. The
        // still-running note carries the id for the later poll/follow.
        await post();
        const approvals = await leaveBehind(client, sessionId, t, { waited: false });
        if (json) out.write(`${JSON.stringify({ sessionId, status: "running", ...approvals })}\n`);
        else out.write(`${dim(t.client.stillRunning(shortSessionId(sessionId)))}\n`);
        return;
      }

      const stream = new SessionStream(client, sessionId, t);
      const renderer = json ? undefined : new StreamRenderer(out, t);
      /** Prints the calls it asks about: under --json on stderr, as stdout holds the object alone. */
      const asker = renderer ?? new StreamRenderer(process.stderr, t);
      const texts: string[] = [];
      progress.texts = texts;
      let interrupted = false;
      /** The message's follow-up id while it waits in the queue; null otherwise. */
      let queuedId: string | null = null;
      let withdrawn = false;
      /** The turn completed and the watch waits for owed background reports (see watchTask). */
      let awaitingReports = false;
      const onSigint = () => {
        if (awaitingReports) {
          // No Task runs while the watch waits for owed reports: Ctrl-C ends the wait with the
          // answer at hand and stops nothing; the work's report starts a Task later.
          awaitingReports = false;
          if (!json) out.write(`\n${dim(t.waitEnded())}\n`);
          stream.close();
          return;
        }
        if (interrupted) return;
        interrupted = true;
        if (!json) out.write(`\n${t.taskInterrupted()}\n`);
        const abort = (): void => {
          void client.request("POST", `/api/sessions/${sessionId}/abort`).catch(() => undefined);
        };
        if (queuedId === null) return abort();
        // Still queued: the run under way is somebody else's, so only the message goes. Refused,
        // it has just started, and the run under way is its own.
        const followUp = `/api/sessions/${sessionId}/follow-ups/${encodeURIComponent(queuedId)}`;
        client.request("DELETE", followUp).then(() => {
          withdrawn = true;
          stream.close();
        }, abort);
      };
      process.on("SIGINT", onSigint);
      const unasked = new UnaskedApproval(client, sessionId, t);
      try {
        await stream.waitReady();
        /** The Session asks, and there is no terminal to ask on. */
        const cannotAsk =
          !hasTerminal() && modeAsks((await getSessionInfo(client, sessionId)).approvalMode);
        const delivered = await post();
        /** Steered into a run that was under way: somebody else's, and so are its approvals. */
        const steered = delivered.steered === true;
        // The soft-yield clock starts once the message is delivered.
        const result = await watchTask(stream, {
          client,
          sessionId,
          t,
          ...(renderer ? { renderer } : {}),
          asker,
          approvalPrompt: (_toolCall, asked) =>
            promptApproval({ t, output: json ? process.stderr : out, ...asked }),
          onAssistantText: (chunk) => {
            texts.push(chunk);
          },
          untilQuiescent: {
            onWaiting: (waiting) => {
              awaitingReports = waiting;
            },
            onFollowUpTask: () => {
              texts.length = 0;
            },
          },
          ...(timeoutMs !== undefined ? { deadlineMs: Date.now() + timeoutMs } : {}),
          ...(delivered.queued === true && !steered
            ? {
                queued: {
                  text,
                  knownIds: stream.queuedAtReady,
                  onQueued: (id: string | null) => {
                    queuedId = id;
                  },
                },
              }
            : {}),
          // In place of the question above, which nobody here could answer.
          ...(cannotAsk
            ? {
                approvalPrompt: async (toolCall, { show }) => {
                  const tool = toolCall.payload.name;
                  show();
                  return steered
                    ? unasked.leave(t.input.approvalLeft(tool, answerCommand(client, sessionId, t)))
                    : unasked.stop(t.input.approvalNoTerminal(tool, shortSessionId(sessionId)));
                },
              }
            : {}),
        });
        if (result.timedOut && unasked.error === null) {
          // Soft yield: detach, task keeps running server-side.
          const approvals = await leaveBehind(client, sessionId, t, { waited: true });
          if (json) {
            out.write(
              `${JSON.stringify({
                sessionId,
                status: "running",
                text: texts.join("\n"),
                ...approvals,
              })}\n`,
            );
          } else {
            out.write(`${dim(t.client.stillRunning(shortSessionId(sessionId)))}\n`);
          }
          return;
        }
        // Withdrawn from the queue, the message ran nothing: whatever streamed was the run ahead's.
        const end = withdrawn || result.withdrawn === true ? null : result.end;
        const status =
          unasked.error === null ? (end?.status ?? "aborted") : steered ? "running" : "aborted";
        const error = unasked.error ?? (end?.status === "failed" ? end.error : undefined);
        /** The steered run waits for an answer to a call this command could not ask about. */
        const leftWaiting = steered && unasked.error !== null;
        if (json) {
          out.write(
            `${JSON.stringify({
              sessionId,
              status,
              text: end === null ? "" : texts.join("\n"),
              ...(leftWaiting ? { pendingApprovals: await countWaiting(client, sessionId) } : {}),
              ...(error !== undefined ? { error } : {}),
            })}\n`,
          );
        }
        if (leftWaiting) process.exitCode = EXIT_APPROVAL_WAITING;
        else if (status !== "completed") process.exitCode = 1;
      } finally {
        process.off("SIGINT", onSigint);
        stream.close();
      }
    });
}
