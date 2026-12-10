import { approvalDecision, codemodeBegin, codemodeEnd, toolCall } from "@prismshadow/amsp/records";
import { CODEMODE_FILE_PLAN_NAME } from "@prismshadow/amsp";
import type { Environment } from "../environment/environment.js";
import { rejectCodemode, type CodemodeToolExecutorService } from "../environment/tools/codemode.js";
import { pumpOpener } from "../internal/merge-queue.js";
import { createRedactor } from "../security/redactor.js";
import type { ApprovalContext } from "../interfaces/shared.js";
import type { CodemodeMode } from "../state/default-config.js";
import { CODEMODE_TOOL_NAME } from "./catalog.js";
import {
  type CodemodeExecutor,
  type CodemodeToolDispatchOutcome,
  createCodemodeExecutionId,
  validateCodemodeRequest,
} from "./executor.js";

import {
  CODEMODE_DISABLED_MESSAGE,
  type CodemodeDiagnostics,
  type CodemodeResult,
} from "./protocol.js";
import { CodemodeSidecar } from "./sidecar.js";
import { CodemodePlanError, isCodemodeFileTool } from "./file-plan.js";

export function sessionCodemodeTool(options: {
  environment: () => Environment;
  readMode: () => Promise<CodemodeMode>;
  executor: CodemodeExecutor;
  vault: () => Record<string, string>;
  hostPaths: string[];
  dataRoot?: string;
  traceDir: () => string;
}): CodemodeToolExecutorService {
  return {
    ...(options.dataRoot === undefined ? {} : { dataRoot: options.dataRoot }),
    readMode: options.readMode,
    async *execute(request, context) {
      let mode: CodemodeMode;
      try {
        mode = await options.readMode();
      } catch {
        return rejectCodemode(
          "codemode_unavailable",
          "The Session could not read its CodeMode configuration.",
        );
      }
      if (mode === "off") {
        return rejectCodemode("codemode_disabled", CODEMODE_DISABLED_MESSAGE);
      }
      const environment = options.environment();
      if (!environment.getToolConfig(CODEMODE_TOOL_NAME)) {
        return rejectCodemode(
          "codemode_unavailable",
          "CodeMode is unavailable in the current context.",
        );
      }
      const signal = context.signal
        ? AbortSignal.any([context.signal, environment.disposalSignal])
        : environment.disposalSignal;
      if (signal.aborted) {
        return { ...rejectCodemode("aborted", "CodeMode was cancelled."), status: "aborted" };
      }
      const checked = validateCodemodeRequest(request);
      if ("error" in checked) return rejectCodemode(checked.error.code, checked.error.message);

      const catalog = await environment.resolveRuntimeCodemodeCatalog(signal);
      if (signal.aborted) {
        return { ...rejectCodemode("aborted", "CodeMode was cancelled."), status: "aborted" };
      }
      const executionId = createCodemodeExecutionId();
      const parentToolCallId = context.toolCallId;
      const entrypoint: "cli" | "tool" = context.codemodeEntrypoint ?? "tool";
      const event = {
        execution_id: executionId,
        entrypoint: entrypoint as "cli" | "tool",
        parent_tool_call_id: parentToolCallId,
      };
      const ref: NonNullable<ApprovalContext["codemode"]> = {
        executionId,
        entrypoint,
        parentToolCallId,
      };
      const redactor = createRedactor({
        vault: options.vault(),
        hostPaths: options.hostPaths,
        keep: [executionId, parentToolCallId],
      });
      const sidecar = new CodemodeSidecar(options.traceDir, executionId, redactor);
      sidecar.begin(checked.request, parentToolCallId, entrypoint);
      yield codemodeBegin(event);

      let diagnostics: CodemodeDiagnostics | undefined;
      const plan = environment.createCodemodeFilePlan(options.dataRoot);
      const abort = (): CodemodeResult => ({
        ...rejectCodemode("aborted", "CodeMode was cancelled."),
        execution_id: executionId,
        status: "aborted",
        ...(plan.applied > 0 ? { files_applied: plan.applied } : {}),
      });
      const { queue, result } = pumpOpener(async (emit) => {
        try {
          const prepared = await options.executor.execute(checked.request, {
            executionId,
            signal,
            redactor,
            catalog: catalog.entries.map(({ name }) => {
              const { truncated, ...definition } = catalog.describeTool(name);
              return { ...definition, declarationTruncated: truncated };
            }),
            onDiagnostics: (value) => {
              diagnostics = value;
            },
            dispatchTool: async (call) => {
              const started = performance.now();
              const fileTool = isCodemodeFileTool(call.toolName) ? call.toolName : null;
              const mcpTool = call.toolName.startsWith("mcp__");
              const cancelled = {
                ok: false as const,
                status: "cancelled" as const,
                error: { code: "cancelled", message: "The tool call was cancelled." },
              };
              if (call.signal.aborted) return cancelled;
              const tc = toolCall({
                toolCallId: call.toolCallId,
                name: call.toolName,
                arguments: call.canonicalArgsJson,
              });
              const outcome: NonNullable<ApprovalContext["outcome"]> = {};
              const approval = context.approveCodemodeTool;
              call.onPhaseChange("awaiting_approval");
              const decision =
                (fileTool || call.toolName === "read_file" || mcpTool) &&
                catalog.byName.has(call.toolName) &&
                approval
                  ? await approval(tc, {
                      codemode: mcpTool
                        ? ref
                        : { ...ref, phase: fileTool ? "prepare_write" : "prepare_read" },
                      signal: call.signal,
                      outcome,
                    })
                  : "deny";
              if (!call.signal.aborted && !signal.aborted) {
                emit(
                  approvalDecision(decision, tc.payload.tool_call_id, {
                    execution_id: executionId,
                    parent_tool_call_id: parentToolCallId,
                    tool_name: call.toolName,
                  }),
                );
              }
              const run = async (): Promise<CodemodeToolDispatchOutcome> => {
                if (call.signal.aborted) return cancelled;
                if (decision !== "allow") {
                  return {
                    ok: false,
                    status: "denied",
                    error: {
                      code: outcome.code ?? (approval ? "approval_denied" : "approval_unavailable"),
                      message:
                        outcome.message ??
                        (approval
                          ? "The tool call was denied."
                          : "No client can answer the tool approval."),
                    },
                  };
                }
                call.onPhaseChange("executing_io");
                if (fileTool) {
                  try {
                    return {
                      ok: true,
                      structured: await plan.stage(fileTool, call.args, call.signal),
                    };
                  } catch (error) {
                    if (call.signal.aborted) return cancelled;
                    return {
                      ok: false,
                      error:
                        error instanceof CodemodePlanError
                          ? { code: error.code, message: error.message }
                          : {
                              code: "plan_file_unreviewable",
                              message: "The file could not be read for preview.",
                            },
                    };
                  }
                }
                const execution = environment.executeTool({
                  toolCall: tc,
                  signal: call.signal,
                  projection: "codemode",
                  codemodeContext: { executionId, depth: 1 },
                });
                for (;;) {
                  const step = await execution.next();
                  if (!step.done) {
                    continue;
                  }
                  if (call.signal.aborted || step.value.result?.status === "aborted")
                    return cancelled;
                  const error = step.value.result?.error;
                  if (error) return { ok: false, error };
                  return { ok: true, structured: step.value.structured ?? null };
                }
              };
              call.onPhaseChange("queued_concurrency");
              const resolved =
                fileTool && decision === "allow"
                  ? await environment.serializeTool(run)
                  : await run();
              sidecar.tool({
                tool_call_id: call.toolCallId,
                tool: call.toolName,
                arguments: call.canonicalArgsJson,
                decision,
                duration_ms: Math.round(performance.now() - started),
                status: resolved.ok ? (fileTool ? "planned" : "ok") : (resolved.status ?? "error"),
                ...(resolved.ok
                  ? { output: JSON.stringify(resolved.structured) }
                  : { error: resolved.error.message }),
              });
              return resolved;
            },
          });
          if (signal.aborted) return abort();
          if (prepared.status !== "completed") return prepared;
          const preview = plan.preview();
          if (preview.changes.length === 0) return prepared;
          if (prepared.warnings?.some(({ code }) => code === "detached_promises")) {
            throw new CodemodePlanError(
              "plan_incomplete",
              "Await all tool calls before submitting file changes for review.",
            );
          }

          const review = toolCall({
            name: CODEMODE_FILE_PLAN_NAME,
            toolCallId: `${executionId}_plan`,
            arguments: JSON.stringify(preview),
          });
          const started = performance.now();
          const outcome: NonNullable<ApprovalContext["outcome"]> = {};
          const decision =
            (await context.approveCodemodeTool?.(review, {
              codemode: { ...ref, phase: "review" },
              signal,
              outcome,
            })) ?? "deny";
          if (!signal.aborted)
            emit(
              approvalDecision(decision, review.payload.tool_call_id, {
                execution_id: executionId,
                parent_tool_call_id: parentToolCallId,
                tool_name: CODEMODE_FILE_PLAN_NAME,
              }),
            );
          try {
            if (signal.aborted) return abort();
            if (decision !== "allow") {
              throw new CodemodePlanError(
                outcome.code ?? "approval_denied",
                outcome.message ?? "The file changes were declined.",
              );
            }
            if ((await options.readMode()) === "off") {
              throw new CodemodePlanError(
                "codemode_disabled",
                "CodeMode was disabled while the plan was waiting.",
              );
            }
            await plan.apply(signal);
            if (signal.aborted) return abort();
            return { ...prepared, files_applied: plan.applied };
          } finally {
            sidecar.tool({
              tool_call_id: review.payload.tool_call_id,
              tool: CODEMODE_FILE_PLAN_NAME,
              arguments: review.payload.arguments,
              decision,
              duration_ms: Math.round(performance.now() - started),
              status: signal.aborted
                ? "cancelled"
                : decision !== "allow"
                  ? "denied"
                  : plan.applied === preview.changes.length
                    ? "ok"
                    : "error",
              output: JSON.stringify({ files_applied: plan.applied }),
            });
          }
        } catch (error) {
          if (signal.aborted) return abort();
          const detail =
            error instanceof CodemodePlanError
              ? {
                  code: error.code,
                  message: redactor.redactStringWithCap(error.message, 2048).text,
                }
              : {
                  code: "plan_execution_failed",
                  message: "CodeMode could not complete the file plan.",
                };
          return {
            ...rejectCodemode(detail.code, detail.message),
            execution_id: executionId,
            ...(plan.applied > 0 ? { files_applied: plan.applied } : {}),
          };
        }
      });
      for (;;) {
        const message = await queue.next();
        if (!message) break;
        yield message;
      }
      const completed = await result;
      await sidecar.end(completed, diagnostics);
      yield codemodeEnd({
        ...event,
        status: completed.status,
        output_truncated: completed.output_truncated,
        call_count: diagnostics?.totalToolCalls ?? 0,
        ...(completed.error ? { error: completed.error } : {}),
        ...(completed.warnings ? { warnings: completed.warnings } : {}),
      });
      return completed;
    },
  };
}
