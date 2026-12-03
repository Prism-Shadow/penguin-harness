import { codemodeBegin, codemodeEnd, toolCall } from "@prismshadow/amsp/records";
import type { Environment } from "../environment/environment.js";
import { rejectCodemode, type CodemodeToolExecutorService } from "../environment/tools/codemode.js";
import type { ApprovalContext } from "../interfaces/shared.js";
import type { CodemodeMode } from "../state/default-config.js";
import { CODEMODE_TOOL_NAME } from "./catalog.js";
import {
  CodemodeExecutor,
  createCodemodeExecutionId,
  validateCodemodeRequest,
} from "./executor.js";

/** The tools connected to Session governance in the first product slice. */
export const SESSION_CODEMODE_TOOLS = ["read_file"] as const;

export function sessionCodemodeTool(options: {
  environment: () => Environment;
  readMode: () => Promise<CodemodeMode>;
  executor: CodemodeExecutor;
  vault: () => Record<string, string>;
  hostPaths: string[];
}): CodemodeToolExecutorService {
  return {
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
        return rejectCodemode("codemode_disabled", "此 Session 未启用 CodeMode。");
      }
      const environment = options.environment();
      if (!environment.getToolConfig(CODEMODE_TOOL_NAME)) {
        return rejectCodemode(
          "codemode_unavailable",
          "CodeMode is unavailable in the current context.",
        );
      }
      if (context.signal?.aborted) {
        return { ...rejectCodemode("aborted", "CodeMode was cancelled."), status: "aborted" };
      }
      const checked = validateCodemodeRequest(request);
      if ("error" in checked) return rejectCodemode(checked.error.code, checked.error.message);

      const catalog = environment.listCodemodeCatalog();
      const executionId = createCodemodeExecutionId();
      const parentToolCallId = context.toolCallId;
      const event = {
        execution_id: executionId,
        entrypoint: "tool" as const,
        parent_tool_call_id: parentToolCallId,
      };
      yield codemodeBegin(event);

      let callCount = 0;
      let result;
      try {
        result = await options.executor.execute(checked.request, {
          executionId,
          ...(context.signal ? { signal: context.signal } : {}),
          vault: options.vault(),
          hostPaths: options.hostPaths,
          keepIds: [parentToolCallId],
          catalog: catalog.entries.map(({ name }) => {
            const { truncated, ...definition } = catalog.describeTool(name);
            return { ...definition, declarationTruncated: truncated };
          }),
          onDiagnostics: (diagnostics) => {
            callCount = diagnostics.totalToolCalls;
          },
          dispatchTool: async (call) => {
            const tc = toolCall({
              toolCallId: call.toolCallId,
              name: call.toolName,
              arguments: call.canonicalArgsJson,
            });
            const cancelled = {
              ok: false as const,
              status: "cancelled" as const,
              error: { code: "cancelled", message: "The tool call was cancelled." },
            };
            if (call.signal.aborted) return cancelled;
            const outcome: NonNullable<ApprovalContext["outcome"]> = {};
            const approval = context.approveCodemodeTool;
            call.onPhaseChange("awaiting_approval");
            const decision = await approval?.(tc, {
              codemode: { executionId, entrypoint: "tool", parentToolCallId },
              signal: call.signal,
              outcome,
            });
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
            const execution = environment.executeTool({
              toolCall: tc,
              signal: call.signal,
              projection: "codemode",
              codemodeContext: { executionId, depth: 1 },
            });
            for (;;) {
              const step = await execution.next();
              if (!step.done) continue;
              if (call.signal.aborted || step.value.result?.status === "aborted") return cancelled;
              const error = step.value.result?.error;
              if (error) return { ok: false, error };
              return { ok: true, structured: step.value.structured ?? null };
            }
          },
        });
      } catch {
        result = {
          ...rejectCodemode("sandbox_fault", "The CodeMode sandbox could not complete."),
          execution_id: executionId,
        };
      }
      yield codemodeEnd({
        ...event,
        status: result.status,
        output_truncated: result.output_truncated,
        call_count: callCount,
        ...(result.error ? { error: result.error } : {}),
        ...(result.warnings ? { warnings: result.warnings } : {}),
      });
      return result;
    },
  };
}
