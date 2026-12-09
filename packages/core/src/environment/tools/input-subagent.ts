/**
 * input_subagent —— accesses a subagent session that `run_subagent` moved to the background
 * (BuiltinTool).
 *
 * A message here is the parent agent's input on the child, exactly like a user's input on any
 * agent: when `prompt` is empty it just polls; when non-empty and the subagent is idle, it
 * continues the same child Session with a new round; when non-empty and the subagent is still
 * RUNNING, it is queued as a steering message on the child's own steering queue — the same
 * mechanism a user steers the main session with, delivered as a `[user_steering]` message at
 * the child's next input assembly. The boolean `abort` argument aborts the child's CURRENT
 * run only; combined with a non-empty `prompt` it interrupts and redirects — the prompt
 * starts a fresh round once the aborted one settles. Within the window, queued approval
 * requests from the child session are also passed through (see subagent/session.ts). A round
 * this tool starts that is still running when the window ends is left unattended like a
 * background launch: its completion is reported to the parent as a harness user message.
 *
 * The model-facing output is the child's latest COMPLETE assistant text — every access reads
 * as "what it last said", not an incremental delta drain (live rendering still flows to the
 * frontend through the origin-tagged messages).
 *
 * Unlike a command's process, a subagent session is never destroyed: a released `subagent_id`
 * (idle eviction freed its slot) is resumed through the runner and continues — there is no
 * kill notion here, and interruption only aborts this particular access. The session leaves
 * for good only with the parent Session itself.
 * Docs: /docs/tools § "Subagents".
 */
import { partialToolCallOutput, userText } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { EnvironmentServices, ToolDefinitionConfig } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";
import {
  type ManagedSubagentSession,
  DEFAULT_SUBAGENT_POLL_YIELD_MS,
  DEFAULT_SUBAGENT_YIELD_MS,
  resultForSubagentExit,
} from "./subagent/index.js";
import { approvalHint, leaveSubagentUnattended } from "./run-subagent.js";
import { collectWindow } from "./subagent/collect.js";
import { clampYield } from "./background/index.js";
import { describeArgumentError } from "./tool-arguments.js";
import { INPUT_SUBAGENT_OUTPUT_SCHEMA } from "../../codemode/catalog.js";

/** Tool name constant. */
export const INPUT_SUBAGENT_NAME = "input_subagent";

export function createInputSubagentTool(
  definition: ToolDefinitionConfig,
  services?: EnvironmentServices,
): BuiltinTool {
  const manager = services?.subagentSessions;
  const enrichedDefinition: ToolDefinitionConfig = {
    ...definition,
    outputSchema: definition.outputSchema ?? INPUT_SUBAGENT_OUTPUT_SCHEMA,
    sequential: definition.sequential ?? false,
  };
  return {
    name: INPUT_SUBAGENT_NAME,
    definition: enrichedDefinition,
    async *execute(
      args: Record<string, unknown>,
      ctx: ToolExecutionContext,
    ): AsyncGenerator<AmspRecord, ToolResult | void> {
      const { toolCallId, signal, approve } = ctx;
      const delta = (output: string): AmspRecord =>
        partialToolCallOutput({ eventType: "delta", output, toolCallId });

      if (!manager) {
        const message = "[input_subagent unavailable: no subagent session manager configured]";
        yield delta(message);
        return { status: "fatal", error: { code: "service_unavailable", message } };
      }

      const subagentId = args["subagent_id"];
      if (typeof subagentId !== "string" || subagentId.length === 0) {
        const message = describeArgumentError(definition, args, {
          argument: "subagent_id",
          kind: "missing",
        });
        yield delta(message);
        return { status: "fatal", error: { code: "invalid_arguments", message } };
      }
      const prompt = typeof args["prompt"] === "string" ? (args["prompt"] as string) : "";
      const empty = prompt.trim().length === 0;
      const yieldMs = clampYield(
        args["yield_time_ms"],
        empty ? DEFAULT_SUBAGENT_POLL_YIELD_MS : DEFAULT_SUBAGENT_YIELD_MS,
        definition.timeoutMs,
      );

      if (signal?.aborted) return { status: "aborted" };
      let session: ManagedSubagentSession | undefined;
      try {
        const resolved = await manager.resolveHistorical?.(subagentId);
        if (resolved?.hosted) {
          const result = await resolved.hosted.access({
            prompt,
            abort: args["abort"] === true,
            yieldMs,
            ...(signal ? { signal } : {}),
          });
          if (signal?.aborted) return { status: "aborted" };
          if (result.action) yield delta(result.action + "\n");
          if (result.text) yield delta(result.text);
          const hostedAction: "steered" | "started" | "aborted" | "polled" =
            args["abort"] === true && empty
              ? "aborted"
              : result.action?.includes("steering")
                ? "steered"
                : !empty
                  ? result.running
                    ? "steered"
                    : "started"
                  : args["abort"] === true
                    ? "aborted"
                    : "polled";
          return {
            status: "completed",
            note: `[subagent ${result.running ? "still running" : "idle"} with subagent_id ${subagentId}]`,
            structured: result.running
              ? {
                  action: hostedAction,
                  running: true,
                  subagent_id: subagentId,
                  session_id: resolved.sessionId,
                  summary: result.text ?? "",
                  pending_approvals: 0,
                }
              : {
                  action: hostedAction,
                  running: false,
                  subagent_id: subagentId,
                  session_id: resolved.sessionId,
                  status: "completed",
                  summary: result.text ?? "",
                },
          };
        }
        const clue = resolved ?? manager.localTarget(subagentId);
        session = clue ? manager.bySessionId(clue.sessionId) : undefined;
        if (!session) {
          const runner = services?.subagentRunner;
          if (clue?.agentId === null) {
            const message = `[input_subagent error: the original child for ${subagentId} is missing and cannot be resumed]`;
            yield delta(message);
            return { status: "fatal", error: { code: "subagent_missing", message } };
          }
          if (clue && runner) {
            if (!manager.bySessionId(clue.sessionId) && !manager.makeRoom()) {
              const message = `[input_subagent error: all subagent slots are busy; retry when one becomes idle]`;
              yield delta(message);
              return { status: "fatal", error: { code: "capacity_exhausted", message } };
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
        const message = err instanceof Error ? err.message : String(err);
        yield delta(`[input_subagent error: ${message}]`);
        return { status: "fatal", error: { code: "subagent_error", message } };
      }
      if (!session) {
        const message =
          `[input_subagent error: unknown subagent_id ${subagentId} ` +
          `(no accessible subagent Session has this ID or suffix)]`;
        yield delta(message);
        return { status: "fatal", error: { code: "unknown_subagent_id", message } };
      }
      ctx.onSubagentSession?.(session.sessionId);

      if (signal?.aborted) return { status: "aborted" };

      let action: "steered" | "started" | "aborted" | "polled" = "polled";

      // Abort the child's CURRENT run (per-run scope; the session survives). Waiting for the
      // aborted round to settle keeps the follow-up prompt path below deterministic — the
      // wait is bounded by this call's own signal (timeout/interruption).
      if (args["abort"] === true) {
        action = "aborted";
        if (session.abortRun()) {
          yield delta(`[aborting subagent ${subagentId}'s current run]\n`);
          while (session.running && signal?.aborted !== true) await session.waitWake(200);
        } else {
          yield delta(`[subagent ${subagentId} was already idle; nothing to abort]\n`);
        }
        if (signal?.aborted) return { status: "aborted" };
      }

      // A non-empty prompt: steering while the child runs (the child's own steering queue —
      // the same mechanism a user steers the main session with; sender "parent_agent" like
      // the follow-up prompts), a follow-up run while it is idle. steer() itself answers
      // false on an idle child, so the running/idle race settles on whichever side is true
      // at delivery.
      let startedRound = false;
      if (!empty) {
        if (session.steer([userText(prompt, "parent_agent")])) {
          action = "steered";
          yield delta(`[steering message queued for subagent ${subagentId}]\n`);
        } else if (!session.running) {
          // startRun expresses edge cases like already-disposed via throw, collapsed here into failed (the tool never throws outward).
          try {
            session.startRun([userText(prompt, "parent_agent")]);
            startedRound = true;
            action = "started";
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            yield delta(`[input_subagent error: ${message}]`);
            return { status: "fatal", error: { code: "subagent_error", message } };
          }
        } else {
          // Running, but the handle predates steering (an older embedder's SubagentRunner).
          const message =
            `[input_subagent error: subagent ${subagentId} is still running; ` +
            `poll with an empty prompt to collect progress first]`;
          yield delta(message);
          return { status: "fatal", error: { code: "subagent_busy", message } };
        }
      }

      // Text deltas do not mirror into this tool's output (includeText: false): the model
      // reads the child's latest COMPLETE assistant text below — an idempotent "what it last
      // said" snapshot — instead of an incremental delta drain. Messages and approvals still
      // flow through the window as before.
      yield* collectWindow(session, {
        yieldMs,
        toolCallId,
        includeText: false,
        ...(signal ? { signal } : {}),
        ...(approve ? { approve } : {}),
      });

      // Interruption only aborts this access, it doesn't end the child session.
      if (signal?.aborted) return { status: "aborted" };
      const latest = session.lastAssistantText;
      if (latest !== null) yield delta(latest);
      const summary = latest ?? "";
      if (session.running && startedRound) {
        // The round this call started outlives its window: the call is about to return, so
        // the child is handed everything an unattended round needs. The session may be a
        // fresh instance (resumed after its slot was freed) or one that was only ever
        // polled, and neither carries a completion report; one that already does gets it
        // replaced, so the report names this round's prompt and still fires once. A round
        // that settles inside the window is never handed over here — its result is this
        // call's own output.
        const childSessionId = session.sessionId;
        const registeredId = manager
          .listLive()
          .find((child) => child.sessionId === childSessionId)?.subagentId;
        leaveSubagentUnattended(session, registeredId ?? subagentId, prompt, services, approve);
        // No approval hint: the standing sink just attached carries a queued request to the
        // user itself, so "poll to review" would send the model after work it is not doing.
        return {
          status: "completed",
          note:
            `[subagent still running with subagent_id ${subagentId}; its completion will ` +
            `arrive as a [background_task_done] user message — no need to poll]`,
          structured: {
            action,
            running: true,
            subagent_id: subagentId,
            session_id: session.sessionId,
            summary,
            pending_approvals: session.pendingApprovals,
          },
        };
      }
      if (session.running) {
        return {
          status: "completed",
          note: `[subagent still running with subagent_id ${subagentId}]` + approvalHint(session),
          structured: {
            action,
            running: true,
            subagent_id: subagentId,
            session_id: session.sessionId,
            summary,
            pending_approvals: session.pendingApprovals,
          },
        };
      }
      // This round of work has ended: report the end state; the session is kept (can be resumed), not removed from the registry.
      const result = resultForSubagentExit(session.exit);
      const idleHint = `[subagent idle with subagent_id ${subagentId}; send a follow-up prompt to continue]`;
      const termStatus = result.status ?? "completed";
      return {
        ...result,
        note: result.note !== undefined ? `${result.note} ${idleHint}` : idleHint,
        structured: {
          action,
          running: false,
          subagent_id: subagentId,
          session_id: session.sessionId,
          status: termStatus,
          summary,
          ...(result.note !== undefined ? { error: result.note } : {}),
        },
      };
    },
  };
}
