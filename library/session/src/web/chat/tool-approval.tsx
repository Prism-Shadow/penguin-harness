/**
 * The question whether a waiting call may run, with its answers and their keys (approval-keys.ts).
 * It stands under the group of its call, which may be folded. It asks about the whole call, as the
 * approval itself carries it, and never a copy that history has folded.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { Confirmation, ConfirmationAction, ConfirmationActions } from "@prismshadow/penguin-kit";
import { EARLY_RING, S, approvalKey, useStood } from "@prismshadow/penguin-web/internal";
import type { PendingApproval, ToolCallItem } from "@prismshadow/penguin-web/internal";

import { refreshApprovalKeys, useApprovalKey, useApprovalKeys } from "./approval-keys";
import { ApprovalRequest, HEAD, RequestStart } from "./approval-request";
import type { StreamRenderContext } from "./message-stream";
import { Presence } from "./presence";

function Question({
  asked,
  onDecide,
  children,
}: {
  /** The question itself, by its id where it has one: the same call asked again is another one. */
  asked: string | PendingApproval;
  onDecide: (decision: "allow" | "deny") => Promise<void>;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const counts = useStood(ref, asked, HEAD);
  const live = useApprovalKeys(ref);
  const keys = { allow: useApprovalKey("allow", live), deny: useApprovalKey("deny", live) };
  return (
    <Confirmation ref={ref} state="approval-requested" shortcutsLive={live} className={EARLY_RING}>
      {children}
      <ConfirmationActions>
        <RequestStart card={ref} />
        <ConfirmationAction
          size="default"
          decision="deny"
          {...keys.deny}
          onClick={() => counts() && onDecide("deny")}
        >
          {S.chat.deny}
        </ConfirmationAction>
        <ConfirmationAction
          size="default"
          decision="allow"
          {...keys.allow}
          onClick={() => counts() && onDecide("allow")}
        >
          {S.chat.approve}
        </ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  );
}

export function ToolApproval({ item, ctx }: { item: ToolCallItem; ctx: StreamRenderContext }) {
  // By the origin chain and the call's id: a child's call may have the id of one of its parent's.
  const pending = ctx.pendingApprovals.get(approvalKey(ctx.origin, item.toolCallId));
  // Answered: the question is on its way out, and the keys go on to the next one.
  const waits = pending !== undefined;
  useEffect(() => {
    if (!waits) refreshApprovalKeys();
  }, [waits]);
  return (
    <Presence show={waits} className="@container pt-1 pb-2" inert={!waits}>
      {pending && (
        <Question
          asked={pending.id ?? pending}
          onDecide={(d) => ctx.onApprove(item.toolCallId, d, ctx.origin, pending.id)}
        >
          <ApprovalRequest
            tool={item.name}
            argsJson={pending.toolCall.payload.arguments}
            outside={pending.outside}
            // Not the approval mode: a person who allowed everything would not know why it asks.
            rule={pending.reason?.kind === "policy" ? pending.reason.rule : undefined}
          />
        </Question>
      )}
    </Presence>
  );
}
