/**
 * input_subagent —— accesses a subagent session that `run_subagent` created (BuiltinTool).
 *
 * A message here is the parent agent's input on the child, exactly like a user's input on any
 * agent, and sending one never blocks on the child's work: a non-empty `prompt` is delivered —
 * queued as a steering message on the child's own steering queue while it RUNS (the same
 * mechanism a user steers the main session with, delivered as a `[user_steering]` message at
 * the child's next input assembly), or started as a new round on the same child Session while
 * it is idle (a released session is resumed first) — and the call returns at once with an
 * acknowledgement. The round the message lands in is left unattended like a
 * `run_in_background` launch: completion report, standing approval sink (the child's
 * approval requests reach the human through this call's own `approve`, not a later poll) and
 * live message tap. The boolean `abort` argument aborts the child's CURRENT run only; alone it
 * returns once the abort is issued (after a short settle wait), and with a non-empty `prompt`
 * it interrupts and redirects — the prompt starts a fresh round once the aborted one settles.
 *
 * An empty `prompt` is a poll, the only case that waits: within `yield_time_ms` it collects
 * the child's messages and passes queued approval requests through (see subagent/session.ts),
 * then returns the child's latest COMPLETE assistant text — every poll reads as "what it last
 * said", not an incremental delta drain (live rendering still flows to the frontend through
 * the origin-tagged messages). A poll answers for one round, the one in flight as it begins or
 * else the last: the end and the completion report are that round's, and the text is what the
 * child had said last as of it, whatever it has been asked since. A poll is detachable (the
 * user's "send to background" on the running call): the wait ends at once, the round in flight
 * is left unattended the same way, and the call returns a `DETACHED_TOOL_NOTE_PREFIX` note
 * telling the model the result will arrive on its own.
 *
 * Unlike a command's process, a subagent session is never destroyed: a released `subagent_id`
 * (idle eviction freed its slot) is resumed through the runner and continues — there is no
 * kill notion here, and interruption only aborts this particular access. The session leaves
 * for good only with the parent Session itself.
 * Docs: /docs/tools § "Subagents".
 */
import { partialToolCallOutput, userText } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { DETACHED_TOOL_NOTE_PREFIX } from "../../interfaces/index.js";
import type { EnvironmentServices, ToolDefinitionConfig } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";
import {
  type ManagedSubagentSession,
  DEFAULT_SUBAGENT_POLL_YIELD_MS,
  resultForSubagentExit,
} from "./subagent/index.js";
import { approvalHint, leaveSubagentUnattended } from "./run-subagent.js";
import { collectWindow } from "./subagent/collect.js";
import { callLabel, clampYield, collectUntil } from "./background/index.js";
import { describeArgumentError } from "./tool-arguments.js";
import { subagentReuseHint } from "../../internal/subagent-reuse-hint.js";

/** Tool name constant. */
export const INPUT_SUBAGENT_NAME = "input_subagent";

/** How long an abort alone waits for the aborted round to settle before it returns anyway. */
const ABORT_SETTLE_WAIT_MS = 1_000;

export function createInputSubagentTool(
  definition: ToolDefinitionConfig,
  services?: EnvironmentServices,
): BuiltinTool {
  const manager = services?.subagentSessions;
  return {
    name: INPUT_SUBAGENT_NAME,
    definition,
    detachable: true,
    async *execute(
      args: Record<string, unknown>,
      ctx: ToolExecutionContext,
    ): AsyncGenerator<AmspRecord, ToolResult | void> {
      const { toolCallId, signal, approve, detachSignal } = ctx;
      // Either an interruption or a detach ends a wait below; which one fired is read after.
      const waitSignal = collectUntil(signal, detachSignal);
      const delta = (output: string): AmspRecord =>
        partialToolCallOutput({ eventType: "delta", output, toolCallId });

      if (!manager) {
        yield delta("[input_subagent unavailable: no subagent session manager configured]");
        return { status: "fatal" };
      }

      const subagentId = args["subagent_id"];
      if (typeof subagentId !== "string" || subagentId.length === 0) {
        yield delta(
          describeArgumentError(definition, args, { argument: "subagent_id", kind: "missing" }),
        );
        return { status: "fatal" };
      }
      const prompt = typeof args["prompt"] === "string" ? (args["prompt"] as string) : "";
      const empty = prompt.trim().length === 0;
      const abort = args["abort"] === true;
      // Only a poll waits; a message is delivered and the call returns.
      const yieldMs = empty
        ? clampYield(args["yield_time_ms"], DEFAULT_SUBAGENT_POLL_YIELD_MS, definition.timeoutMs)
        : 0;

      if (signal?.aborted) return { status: "aborted" };
      /** The handle the registry knows a live child by, when it is registered. */
      const registeredIdOf = (live: ManagedSubagentSession): string | null | undefined =>
        manager.listLive().find((child) => child.sessionId === live.sessionId)?.subagentId;
      let session: ManagedSubagentSession | undefined;
      try {
        const resolved = await manager.resolveHistorical?.(subagentId);
        if (resolved?.hosted) {
          const result = await resolved.hosted.access({
            prompt,
            abort,
            yieldMs,
            ...(waitSignal ? { signal: waitSignal } : {}),
          });
          if (signal?.aborted) return { status: "aborted" };
          if (result.action) yield delta(result.action + "\n");
          if (result.text) yield delta(result.text);
          if (!empty) {
            // Delivered to a child another Session drives: that Session reports the round to
            // its own conversation, not to this one, so the result stays one poll away.
            return {
              status: "completed",
              note:
                `[subagent ${result.running ? "still running" : "idle"} with subagent_id ` +
                `${subagentId}; message delivered. It runs under the Session that drives it, which ` +
                `sends no completion notice here — poll it with input_subagent later if its ` +
                `result is needed]`,
            };
          }
          if (result.running && detachSignal?.aborted) {
            // The child is driven by another Session, which reports its completion to its own
            // conversation, not to this one: the wait ends, and the result stays one poll away.
            return {
              status: "completed",
              note:
                `${DETACHED_TOOL_NOTE_PREFIX} with subagent_id ${subagentId}; it keeps running ` +
                `under the Session that drives it, which sends no completion notice here. Move on ` +
                `to other work, and poll it with input_subagent later if its result is needed]`,
            };
          }
          return {
            status: "completed",
            note: `[subagent ${result.running ? "still running" : "idle"} with subagent_id ${subagentId}]`,
          };
        }
        const clue = resolved ?? manager.localTarget(subagentId);
        session = clue ? manager.bySessionId(clue.sessionId) : undefined;
        if (!session) {
          const runner = services?.subagentRunner;
          if (clue?.agentId === null) {
            yield delta(
              `[input_subagent error: the original child for ${subagentId} is missing and cannot be resumed]`,
            );
            return { status: "fatal" };
          }
          if (clue && runner) {
            if (!manager.bySessionId(clue.sessionId) && !manager.makeRoom()) {
              yield delta(
                `[input_subagent error: all subagent slots are busy; retry when one becomes idle]`,
              );
              return { status: "fatal" };
            }
            session =
              (await manager.restore(
                {
                  sessionId: clue.sessionId,
                  ...(clue.agentId !== undefined ? { agentId: clue.agentId } : {}),
                },
                runner,
                "alias" in clue && typeof clue.alias === "string" ? clue.alias : subagentId,
                signal,
              )) ?? undefined;
            if (signal?.aborted || manager.isDisposed) return { status: "aborted" };
            if (session) yield delta(`[subagent ${subagentId} resumed]\n`);
          }
        }
      } catch (err) {
        yield delta(`[input_subagent error: ${err instanceof Error ? err.message : String(err)}]`);
        return { status: "fatal" };
      }
      if (!session) {
        yield delta(
          `[input_subagent error: unknown subagent_id ${subagentId} ` +
            `(no accessible subagent Session has this ID or suffix)]`,
        );
        return { status: "fatal" };
      }
      ctx.onSubagentSession?.(session.sessionId);

      if (signal?.aborted) return { status: "aborted" };

      // Abort the child's CURRENT run (per-run scope; the session survives). A redirect waits
      // for the aborted round to settle so the prompt below starts a fresh round rather than
      // steering the dying one; an abort alone waits only briefly, to report the settled state
      // when it is near-instant — the wait is bounded by this call's own signal either way.
      //
      // The round this call is about: the one in flight now, or else the last. A later one can
      // start on the child while the call waits, or while a line it yields is handed over.
      const { round } = session;
      let aborted = false;
      if (abort) {
        if (session.abortRun()) {
          aborted = true;
          yield delta(`[aborting subagent ${subagentId}'s current run]\n`);
          const settleBy = empty ? Date.now() + ABORT_SETTLE_WAIT_MS : Number.POSITIVE_INFINITY;
          while (round?.running && signal?.aborted !== true && Date.now() < settleBy) {
            await session.waitWake(Math.min(200, Math.max(1, settleBy - Date.now())));
          }
        } else {
          yield delta(`[subagent ${subagentId} was already idle; nothing to abort]\n`);
        }
        if (signal?.aborted) return { status: "aborted" };
      }

      if (!empty) {
        // A message: steering while the child runs (the child's own steering queue — the same
        // mechanism a user steers the main session with; sender "parent_agent" like the
        // follow-up prompts), a follow-up run while it is idle. steer() itself answers false
        // on an idle child, so the running/idle race settles on whichever side is true at
        // delivery. Either way the call returns at once: nothing here waits on the child.
        let ack: string;
        if (session.steer([userText(prompt, "parent_agent")])) {
          ack = `[steering message queued for subagent ${subagentId}; it reads it at its next step]`;
          // Of the round that takes the message: another can have started since this call began.
          if (session.round) session.round.prompt ||= prompt;
        } else if (!session.running) {
          // startRun expresses edge cases like already-disposed via throw, collapsed here into failed (the tool never throws outward).
          try {
            session.startRun([userText(prompt, "parent_agent")]).purpose = callLabel(args);
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            yield delta(`[input_subagent error: ${message}]`);
            return { status: "fatal" };
          }
          ack = aborted
            ? `[subagent ${subagentId} interrupted and redirected: a new run started with this prompt]`
            : `[follow-up run started on subagent ${subagentId}]`;
        } else {
          // Running, but the handle predates steering (an older embedder's SubagentRunner).
          yield delta(
            `[input_subagent error: subagent ${subagentId} is still running; ` +
              `poll with an empty prompt to collect progress first]`,
          );
          return { status: "fatal" };
        }
        // The model now waits on the round that took the message, whoever started it. Armed in
        // the same tick, before the acknowledgement goes out: the round can end meanwhile. The
        // session may be a fresh instance (resumed after its slot was freed) or one that was
        // only ever polled, and neither carries a report; one that already does gets it
        // replaced, and a round is reported once either way.
        leaveSubagentUnattended(session, registeredIdOf(session) ?? subagentId, services, approve);
        yield delta(ack + "\n");
        // No approval hint: the standing sink just attached carries a queued request to the
        // user itself, so "poll to review" would send the model after work it is not doing.
        return {
          status: "completed",
          note:
            `[subagent still running with subagent_id ${subagentId}; its completion will ` +
            `arrive as a [background_task_done] user message — no need to poll]`,
        };
      }

      // A poll (or an abort alone). Text deltas do not mirror into this tool's output
      // (includeText: false): the model reads the child's latest COMPLETE assistant text
      // below — an idempotent "what it last said" snapshot — instead of an incremental delta
      // drain. Messages and approvals flow through the window; an abort alone does not wait
      // in it (yield 0: one drain, then the state as it is). A round this window sees end is
      // this call's result: its completion report is held while the call waits, and dropped when
      // the call returns the end.
      const release = round?.hold();
      let ended = false;
      try {
        yield* collectWindow(session, {
          yieldMs: abort ? 0 : yieldMs,
          toolCallId,
          includeText: false,
          ...(waitSignal ? { signal: waitSignal } : {}),
          ...(approve ? { approve } : {}),
        });
        ended = !signal?.aborted && !round?.running;
      } finally {
        release?.(ended);
      }

      // Interruption only aborts this access, it doesn't end the child session.
      if (signal?.aborted) return { status: "aborted" };
      // What the call returns is settled here, before the text goes out: a round that ends while
      // the text is handed over was still running for this call, and reports its end itself.
      const latest = round?.lastSaid ?? null;
      const detached = !ended && !aborted && detachSignal?.aborted === true;
      if (detached) {
        // Moved to the background by the user mid-wait. The round in flight — one the model
        // started, or one it was only polling — is handed everything an unattended round
        // needs; nobody is going to poll for it.
        leaveSubagentUnattended(session, registeredIdOf(session) ?? subagentId, services, approve);
      }
      if (latest !== null) yield delta(latest);
      if (detached) {
        return {
          status: "completed",
          note:
            `${DETACHED_TOOL_NOTE_PREFIX} with subagent_id ${subagentId}; leave it running ` +
            `unattended: do not poll it or send it input — its completion will arrive on its own ` +
            `as a [background_task_done] user message. Move on to other work, or end the turn if ` +
            `nothing else is pending; input_subagent with abort: true still stops its current ` +
            `run if the user asks]`,
        };
      }
      if (!ended && aborted) {
        return {
          status: "completed",
          note: `[abort issued; the current run of subagent_id ${subagentId} is still stopping]`,
        };
      }
      if (!ended) {
        return {
          status: "completed",
          note: `[subagent still running with subagent_id ${subagentId}]` + approvalHint(session),
        };
      }
      // This round of work has ended: report the end state; the session is kept (can be resumed), not removed from the registry.
      // When it ended just before this call, its report may still wait to be delivered, and
      // would repeat what the call returns.
      if (round?.report && services?.withdrawReport?.(round.report)) round.report = null;
      const result = resultForSubagentExit(round?.exit ?? null);
      // Byte-stable prefixes: the web chip and Trace readers parse `[subagent idle with subagent_id X;`
      // and `[subagent still running with subagent_id X`, and a restarted server takes the latter
      // for a report the model is still owed. That is so when a round started since is to be
      // reported, or its report waits to be delivered; one the user started is not.
      const next = session.round === round ? null : session.round;
      const state =
        next?.reports || next?.report
          ? `[subagent still running with subagent_id ${subagentId}; the round above has ended, ` +
            `and a later message has started another]`
          : `[subagent idle with subagent_id ${subagentId}; send a follow-up prompt to continue]`;
      const older =
        latest !== null && round?.answer === null
          ? " [the reply above is from an earlier round]"
          : "";
      const note = `${result.note ?? ""}${older} ${state}`.trimStart();
      return {
        ...result,
        note: result.status === "completed" ? `${note}\n${subagentReuseHint(subagentId)}` : note,
      };
    },
  };
}
