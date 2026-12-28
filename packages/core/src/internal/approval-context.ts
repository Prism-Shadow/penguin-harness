/** Tells the Human boundary what a call is, from the toolset of the Session that makes it. */
import type { ToolCallPayload } from "@prismshadow/amsp/records";
import type { ApprovalContext, ApproveFn } from "../interfaces/index.js";

/** What the toolset says about a call: its permission level and, for an MCP tool, its target. */
export type CallFacts = Pick<ApprovalContext, "permission" | "target">;

/**
 * `approve` with the facts of every call in its context. A child Session's call arrives with
 * the child's facts and keeps them: they are about the child's toolset, and the parent may have
 * another tool under the same name.
 */
export function withCallFacts(
  approve: ApproveFn,
  factsOf: (call: ToolCallPayload) => CallFacts,
): ApproveFn {
  return (toolCall, context) =>
    approve(
      toolCall,
      context?.permission !== undefined ? context : { ...context, ...factsOf(toolCall.payload) },
    );
}
