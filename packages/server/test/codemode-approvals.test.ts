/**
 * - An automatic read permission still permits a CodeMode child read.
 * - A child read that needs a decision ends without publishing a pending request.
 */
import { expect, it, vi } from "vitest";
import { toolCall } from "@prismshadow/amsp/records";
import type { ApprovalContext } from "@prismshadow/penguin-core";
import { ApprovalRegistry, makeApprove } from "../src/runtime/approvals.js";

it.each([
  { mode: "read-only", expected: "allow", code: undefined },
  { mode: "always-ask", expected: "deny", code: "approval_unavailable" },
] as const)(
  "handles a CodeMode read under $mode with no nested approval client",
  async ({ mode, expected, code }) => {
    const registry = new ApprovalRegistry();
    const publishRequest = vi.fn();
    const approve = makeApprove({
      getMode: () => mode,
      toolPermission: () => "r",
      registry,
      publishRequest,
    });
    const context: ApprovalContext = {
      codemode: { executionId: "cm_one", entrypoint: "tool", parentToolCallId: "call_parent" },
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
