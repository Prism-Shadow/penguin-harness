/**
 * - An automatic read permission still permits a CodeMode child read.
 * - A child read that needs a decision ends without publishing a pending request.
 * - A missing approval client denies an entire file plan even in allow-all mode.
 * - A capable client sees one file-plan approval, and its cancellation withdraws the request.
 */
import { expect, it, vi } from "vitest";
import { toolCall } from "@prismshadow/amsp/records";
import { CODEMODE_FILE_PLAN_NAME } from "@prismshadow/amsp";
import type { ApprovalContext } from "@prismshadow/penguin-core";
import {
  ApprovalRegistry,
  makeApprove,
} from "@prismshadow/penguin-library-session/runtime/approvals";

it.each([
  { mode: "read-only", expected: "allow", code: undefined },
  { mode: "always-ask", expected: "deny", code: "approval_unavailable" },
] as const)(
  "handles a CodeMode read under $mode without prompting during preparation",
  async ({ mode, expected, code }) => {
    const registry = new ApprovalRegistry();
    const publishRequest = vi.fn();
    const approve = makeApprove({
      getMode: () => mode,
      toolPermission: () => "r",
      registry,
      publishRequest,
      nestedApprovalSignal: () => new AbortController().signal,
    });
    const context: ApprovalContext = {
      codemode: {
        executionId: "cm_one",
        entrypoint: "tool",
        parentToolCallId: "call_parent",
        phase: "prepare_read",
      },
      outcome: {},
    };
    const read = toolCall({
      name: "read_file",
      toolCallId: "cm_one_c1",
      arguments: '{"file_path":"package.json"}',
    });
    await expect(approve(read, context)).resolves.toBe(expected);
    expect(context.outcome?.code).toBe(code);
    expect(registry.list()).toEqual([]);
    expect(publishRequest).not.toHaveBeenCalled();
  },
);

it.each(["allow", "cancel", "disconnect", "unavailable"] as const)(
  "uses a single file plan decision even in allow-all mode (%s)",
  async (action) => {
    const registry = new ApprovalRegistry();
    const client = new AbortController();
    const run = new AbortController();
    const publishRequest = vi.fn();
    const publishWithdrawal = vi.fn();
    const approve = makeApprove({
      getMode: () => "allow-all",
      toolPermission: () => undefined,
      registry,
      publishRequest,
      publishWithdrawal,
      nestedApprovalSignal: () => (action === "unavailable" ? undefined : client.signal),
    });
    const context: ApprovalContext = {
      codemode: {
        executionId: "cm_one",
        entrypoint: "tool",
        parentToolCallId: "parent",
        phase: "review",
      },
      signal: run.signal,
      outcome: {},
    };
    const plan = toolCall({
      name: CODEMODE_FILE_PLAN_NAME,
      toolCallId: "cm_one_plan",
      arguments: '{"changes":[{"path":"changes.txt","action":"create","diff":"+text"}]}',
    });
    const decision = approve(plan, context);
    if (action !== "unavailable") {
      expect(registry.list()).toEqual([{ toolCall: plan }]);
      expect(publishRequest).toHaveBeenCalledOnce();
      if (action === "allow") registry.decide("cm_one_plan", "allow");
      if (action === "cancel") run.abort();
      if (action === "disconnect") client.abort();
    } else {
      expect(publishRequest).not.toHaveBeenCalled();
    }
    await expect(decision).resolves.toBe(action === "allow" ? "allow" : "deny");
    expect(registry.list()).toEqual([]);
    expect(publishWithdrawal).toHaveBeenCalledTimes(
      action === "cancel" || action === "disconnect" ? 1 : 0,
    );
    if (action === "disconnect" || action === "unavailable") {
      expect(context.outcome?.code).toBe("approval_unavailable");
    }
  },
);
