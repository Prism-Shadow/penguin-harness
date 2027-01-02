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
 * The poll is detachable (the user's "send to background" on the running call): the wait ends
 * at once and the process is left running unattended — its completion report is armed unless
 * one already is (a `run_in_background` launch, an earlier detach), so its exit reaches the
 * conversation as a `[background_task_done]` message — and the call returns a
 * `DETACHED_TOOL_NOTE_PREFIX` note telling the model not to poll it again.
 *
 * Shares the same `CommandSessionManager` injected by Environment with exec_command. An
 * interruption only cancels this poll — **it does not kill the background process** (the process
 * was started independently earlier; interrupting one poll shouldn't kill it as a side effect).
 * Docs: /docs/tools § "Command sessions".
 */
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { DETACHED_TOOL_NOTE_PREFIX } from "../../interfaces/index.js";
import type { EnvironmentServices, ToolDefinitionConfig } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";
import {
  DEFAULT_EMPTY_POLL_YIELD_MS,
  DEFAULT_WRITE_YIELD_MS,
  isStopSignal,
  resultForExit,
} from "./command/index.js";
import type { ManagedSession } from "./command/index.js";
import { afterRunTime, clampYield, collectUntil, runTimeText } from "./background/index.js";
import { armCommandDoneReport } from "./exec-command.js";
import { describeArgumentError } from "./tool-arguments.js";

/** Tool name constant. */
export const INPUT_COMMAND_NAME = "input_command";

/** Ctrl-C: the ETX control character (U+0003). Received alone, it sends SIGINT to the process group instead of writing the byte into stdin (so the command policy exempts it — it is not typed text). */
export const INTERRUPT = String.fromCharCode(3); // U+0003 (ETX)

export function createInputCommandTool(
  definition: ToolDefinitionConfig,
  services?: EnvironmentServices,
): BuiltinTool {
  const manager = services?.commandSessions;
  return {
    name: INPUT_COMMAND_NAME,
    definition,
    detachable: true,
    async *execute(
      args: Record<string, unknown>,
      ctx: ToolExecutionContext,
    ): AsyncGenerator<AmspRecord, ToolResult | void> {
      const { toolCallId, signal, detachSignal } = ctx;
      const delta = (output: string): AmspRecord =>
        partialToolCallOutput({ eventType: "delta", output, toolCallId });

      if (!manager) {
        yield delta("[input_command unavailable: no command session manager configured]");
        return { status: "fatal" };
      }

      const processId = args["process_id"];
      if (typeof processId !== "string" || processId.length === 0) {
        yield delta(
          describeArgumentError(definition, args, { argument: "process_id", kind: "missing" }),
        );
        return { status: "fatal" };
      }
      const session = manager.get(processId);
      if (!session) {
        yield delta(
          `[input_command error: unknown process_id ${processId} (the session may have exited and been cleared)]`,
        );
        return { status: "fatal" };
      }

      // Termination path (kill: true): disarm the report, drain, kill the group, drop the row.
      if (args["kill"] === true) {
        session.clearExitWatchers();
        const pending = session.drainPending();
        if (pending) yield delta(pending);
        const wasRunning = session.running;
        manager.kill(processId);
        if (wasRunning) {
          return {
            status: "completed",
            note: `[process ${processId} killed (SIGTERM to the process group, SIGKILL after a grace period)]`,
          };
        }
        return {
          status: "completed",
          note: `[process ${processId} had already exited (${endedAs(session)}); session removed]`,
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
          yield delta(
            '[input_command error: chars mixes U+0003 (Ctrl-C) with other content; send "\\u0003" alone to interrupt]',
          );
          return { status: "fatal" };
        } else session.write(chars);
      }

      // An exit this call sees is its own result, so a completion report armed for it is off
      // while it waits and comes back when it gives up first.
      const rearm = session.suspendExitWatchers();
      let sawExit = false;
      try {
        // Either an interruption or a detach ends the wait; which one fired is read below.
        for await (const chunk of session.collect(yieldMs, collectUntil(signal, detachSignal))) {
          yield delta(chunk);
        }
        sawExit = !session.running && signal?.aborted !== true;
      } finally {
        if (!sawExit) rearm();
      }

      if (signal?.aborted) return { status: "aborted" };
      if (session.running && detachSignal?.aborted) {
        // Moved to the background by the user mid-poll: nobody is going to poll again, so the
        // exit has to report itself. A process that already carries a report keeps it — a
        // second one would announce the same exit twice.
        if (!session.hasExitReport) armCommandDoneReport(session, processId, services);
        session.reportAwaited = true;
        return {
          status: "completed",
          note:
            `${DETACHED_TOOL_NOTE_PREFIX} with process_id ${processId}; leave it running unattended: ` +
            `do not poll it or send it input — its completion will arrive on its own as a ` +
            `[background_task_done] user message. Move on to other work, or end the turn if ` +
            `nothing else is pending; input_command with kill: true still stops it if the user asks]`,
        };
      }
      if (session.running) {
        return {
          status: "completed",
          note: `[process still running with process_id ${processId}; it has run for ${runTimeText(session.ranMs)}]`,
        };
      }
      // Already exited: clean up the registry (which kills what is left of the process group, so
      // whether somebody stopped the command is read first) and report the exit status.
      const stopped = session.stopRequested;
      manager.remove(processId);
      if (session.error) {
        return { status: "fatal", note: `[spawn error: ${session.error.message}]` };
      }
      if (session.reportSent) {
        // It ended before this call, and its report left with the output: point there instead of
        // giving the end a second time without it.
        return {
          status: "completed",
          note:
            `[process ${processId} had already exited (${endedAs(session)}); its ` +
            `[background_task_done] message has its output]`,
        };
      }
      if (stopped) {
        // Ended from outside while this call waited; the report that would have said so is off.
        return {
          status: "completed",
          note:
            `[process ${processId} ended (${endedAs(session)}): someone stopped it on purpose, it ` +
            `did not crash. Do not restart it unless you are asked to]`,
        };
      }
      return resultForExit(session.exit, session.ranMs, { nameCleanExit: true });
    },
  };
}

/** How a process that is over ended, in the vocabulary of its completion report: a stop signal ended it on purpose, anything else broke it. */
function endedAs({ error, exit, ranMs }: ManagedSession): string {
  if (error) return `spawn error: ${error.message}`;
  const how =
    exit?.signal != null
      ? `${isStopSignal(exit.signal) ? "stopped by" : "terminated by signal"} ${exit.signal}`
      : `exit code ${exit?.code ?? "unknown"}`;
  return how + afterRunTime(ranMs);
}
