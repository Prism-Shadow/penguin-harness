/**
 * The tool calls that wait for the person in an agent a hook started in the background.
 *
 * Such an agent is not among the subagents of the conversation: its records stay in its own Trace,
 * and the subagents panel does not list it. The conversation is then the only place where its
 * question can be answered, so the call stands below the last message, on the card every other
 * call that waits has.
 */
import { S } from "@prismshadow/penguin-web/internal";
import type { ToolCallItem } from "@prismshadow/penguin-web/internal";

import type { StreamRenderContext } from "./message-stream";
import { SessionToolCall } from "./tool-call-card";
import type { PendingApproval } from "./use-session-stream";

/** The approvals no subagent of the conversation (`listed`) asked for, nor the conversation itself. */
export function backgroundApprovals(
  pending: Iterable<PendingApproval>,
  listed: readonly { sessionId: string }[],
): PendingApproval[] {
  const known = new Set(listed.map((child) => child.sessionId));
  return [...pending].filter(({ origin }) => origin?.[0] !== undefined && !known.has(origin[0]));
}

function waitingCall({ toolCall: { payload } }: PendingApproval): ToolCallItem {
  return {
    kind: "tool_call",
    id: 0,
    toolCallId: payload.tool_call_id,
    name: payload.name,
    argumentsText: payload.arguments,
    callStreaming: false,
    callComplete: true,
    output: "",
    outputStreaming: false,
    outputComplete: false,
  };
}

export function BackgroundApprovals({ ctx }: { ctx: StreamRenderContext }) {
  return ctx.backgroundApprovals?.map((approval) => (
    <section
      key={approval.toolCall.payload.tool_call_id}
      aria-label={S.chat.backgroundApproval}
      className="anim-msg my-3"
    >
      <p className="mb-1 text-xs text-fg-muted">{S.chat.backgroundApproval}</p>
      <SessionToolCall item={waitingCall(approval)} ctx={{ ...ctx, origin: approval.origin! }} />
    </section>
  ));
}
