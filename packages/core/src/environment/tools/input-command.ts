/**
 * input_command — accesses a long-running command session started by `exec_command` (BuiltinTool).
 *
 * Finds the session by `process_id`: if `chars` is non-empty, writes it to stdin first (when it is exactly `\u0003`, special-cased as sending SIGINT to the
 * process group, i.e. Ctrl-C — it must be sent alone; mixing it with other content errors out,
 * since a pipe has no terminal line discipline and a mixed-in ETX byte would just be written
 * into stdin silently with no effect), and if empty, nothing is written and it only polls.
 * It then collects new output within `yield_time_ms` or waits for exit. If the command is still
 * running, returns the same `process_id`; once exited, returns the trailing output and exit
 * status and cleans up the session.
 *
 * `kill: true` terminates the session instead (a process is a real OS object — unlike a
 * subagent session, it IS destroyed): the pending completion report is disarmed first (this
 * call reads the outcome right here), the yet-undelivered output drains as this call's own
 * output, then the whole process group is killed (SIGTERM, escalating to SIGKILL) and the
 * session leaves the registry. Works on already-exited sessions too (reports the recorded
 * exit and removes the row).
 *
 * Shares the same `CommandSessionManager` injected by Environment with exec_command. An
 * interruption only cancels this poll — **it does not kill the background process** (the process
 * was started independently earlier; interrupting one poll shouldn't kill it as a side effect).
 * Docs: /docs/tools § "Command sessions".
 */
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { EnvironmentServices, ToolDefinitionConfig } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";
import {
  DEFAULT_EMPTY_POLL_YIELD_MS,
  DEFAULT_WRITE_YIELD_MS,
  isStopSignal,
  resultForExit,
} from "./command/index.js";
import { clampYield } from "./background/index.js";
import { describeArgumentError } from "./tool-arguments.js";
import { INPUT_COMMAND_OUTPUT_SCHEMA } from "../../codemode/catalog.js";
import { CODEMODE_COMMAND_OUTPUT_CAP_CHARS } from "./exec-command.js";

/** Tool name constant. */
export const INPUT_COMMAND_NAME = "input_command";

function resolveCodemodeOutputCap(maxOutputLength: number | undefined): number {
  if (
    maxOutputLength !== undefined &&
    maxOutputLength > 0 &&
    maxOutputLength !== 16000
  ) {
    return Math.min(maxOutputLength, CODEMODE_COMMAND_OUTPUT_CAP_CHARS);
  }
  return CODEMODE_COMMAND_OUTPUT_CAP_CHARS;
}

/** Ctrl-C: the ETX control character (U+0003). Received alone, it sends SIGINT to the process group instead of writing the byte into stdin (so the command policy exempts it — it is not typed text). */
export const INTERRUPT = String.fromCharCode(3); // U+0003 (ETX)

export function createInputCommandTool(
  definition: ToolDefinitionConfig,
  services?: EnvironmentServices,
): BuiltinTool {
  const manager = services?.commandSessions;
  const enrichedDefinition: ToolDefinitionConfig = {
    ...definition,
    outputSchema: definition.outputSchema ?? INPUT_COMMAND_OUTPUT_SCHEMA,
    sequential: definition.sequential ?? false,
  };
  return {
    name: INPUT_COMMAND_NAME,
    definition: enrichedDefinition,
    async *execute(
      args: Record<string, unknown>,
      ctx: ToolExecutionContext,
    ): AsyncGenerator<AmspRecord, ToolResult | void> {
      const { toolCallId, signal } = ctx;
      const delta = (output: string): AmspRecord =>
        partialToolCallOutput({ eventType: "delta", output, toolCallId });

      if (!manager) {
        const message = "[input_command unavailable: no command session manager configured]";
        yield delta(message);
        return { status: "fatal", error: { code: "service_unavailable", message } };
      }

      const processId = args["process_id"];
      if (typeof processId !== "string" || processId.length === 0) {
        const message = describeArgumentError(definition, args, {
          argument: "process_id",
          kind: "missing",
        });
        yield delta(message);
        return { status: "fatal", error: { code: "invalid_arguments", message } };
      }
      const session = manager.get(processId);
      if (!session) {
        const message = `[input_command error: unknown process_id ${processId} (the session may have exited and been cleared)]`;
        yield delta(message);
        return { status: "fatal", error: { code: "unknown_process_id", message } };
      }

      const outputCap = resolveCodemodeOutputCap(definition.maxOutputLength);

      // Termination path (kill: true): disarm the report, drain, kill the group, drop the row.
      if (args["kill"] === true) {
        session.clearExitWatchers();
        const pending = session.drainPending();
        if (pending) yield delta(pending);
        const pendingTruncated = pending.length > outputCap;
        const cappedPending = pendingTruncated ? pending.slice(0, outputCap) : pending;
        const wasRunning = session.running;
        const exit = session.exit;
        manager.kill(processId);
        if (wasRunning) {
          return {
            status: "completed",
            note: `[process ${processId} killed (SIGTERM to the process group, SIGKILL after a grace period)]`,
            structured: {
              running: false,
              process_id: processId,
              output: cappedPending,
              truncated: pendingTruncated,
              exit_code: exit?.code ?? null,
              signal: exit?.signal ?? "SIGTERM",
              killed: true,
            },
          };
        }
        // Same vocabulary the completion report uses: a stop signal ended it on purpose,
        // anything else broke it.
        const status = session.error
          ? `spawn error: ${session.error.message}`
          : exit?.signal != null
            ? `${isStopSignal(exit.signal) ? "stopped by" : "terminated by signal"} ${exit.signal}`
            : `exit code ${exit?.code ?? "unknown"}`;
        return {
          status: "completed",
          note: `[process ${processId} had already exited (${status}); session removed]`,
          structured: {
            running: false,
            process_id: processId,
            output: cappedPending,
            truncated: pendingTruncated,
            exit_code: exit?.code ?? null,
            signal: exit?.signal ?? null,
            killed: true,
          },
        };
      }

      const chars = typeof args["chars"] === "string" ? (args["chars"] as string) : "";
      const empty = chars.length === 0;
      const yieldMs = clampYield(
        args["yield_time_ms"],
        empty ? DEFAULT_EMPTY_POLL_YIELD_MS : DEFAULT_WRITE_YIELD_MS,
        definition.timeoutMs,
      );

      if (signal?.aborted) return { status: "aborted" };

      // Write / interrupt (empty chars just polls). U+0003 mixed with other content errors out
      // rather than being written silently (same as codex): a pipe has no terminal line
      // discipline, so an ETX byte in stdin produces no interruption — the model would just
      // see the command still running.
      if (!empty) {
        if (chars === INTERRUPT) session.interrupt();
        else if (chars.includes(INTERRUPT)) {
          const message =
            '[input_command error: chars mixes U+0003 (Ctrl-C) with other content; send "\\u0003" alone to interrupt]';
          yield delta(message);
          return { status: "fatal", error: { code: "invalid_interrupt", message } };
        } else session.write(chars);
      }

      let collectedOutput = "";
      let outputTruncated = false;
      for await (const chunk of session.collect(yieldMs, signal)) {
        if (!outputTruncated) {
          const remaining = outputCap - collectedOutput.length;
          if (chunk.length <= remaining) {
            collectedOutput += chunk;
          } else {
            if (remaining > 0) collectedOutput += chunk.slice(0, remaining);
            outputTruncated = true;
          }
        }
        yield delta(chunk);
      }

      if (signal?.aborted) return { status: "aborted" };
      if (session.running) {
        return {
          status: "completed",
          note: `[process still running with process_id ${processId}]`,
          structured: {
            running: true,
            process_id: processId,
            output: collectedOutput,
            truncated: outputTruncated,
          },
        };
      }
      // Already exited: clean up the registry and report the exit status.
      manager.remove(processId);
      if (session.error) {
        return {
          status: "fatal",
          note: `[spawn error: ${session.error.message}]`,
          error: { code: "spawn_error", message: session.error.message },
        };
      }
      const exitResult = resultForExit(session.exit);
      return {
        ...exitResult,
        structured: {
          running: false,
          process_id: processId,
          output: collectedOutput,
          truncated: outputTruncated,
          exit_code: session.exit?.code ?? null,
          signal: session.exit?.signal ?? null,
        },
      };
    },
  };
}
