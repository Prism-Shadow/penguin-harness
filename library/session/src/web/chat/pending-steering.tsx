/**
 * Steering messages sent into the running Task and not delivered yet, drawn at the end of the
 * transcript — where each will appear once the agent takes it in — as the person's own message
 * bubbles (SentMessage, the one drawing every message they send).
 *
 * What says the message is still waiting is a plain line of text in its footer, kept in view:
 * 「待送达」, followed by the count of its images and files (the server's mirror carries counts
 * only; the tiles show once it is delivered). Its actions sit where a delivered message's time
 * would, shown on hover like the rest of a footer: Interrupt sends it now, Recall takes it back
 * into the composer. When it is delivered, the delivered copy takes its place in the same update
 * (pending-steering.ts in the stream), so nothing moves.
 */
import { GlyphIcon, ICONS, InlineIconButton, TextAction } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import type { PendingSteeringInfo } from "@prismshadow/penguin-server/api";

import { SentMessage } from "./message-item";

/** What a pending bubble offers; each action is left out when its handler is. */
export interface PendingSteeringActions {
  /** Stops the run and sends this message right after the turn it cut. */
  onInterrupt?: (steerId: string) => void;
  /** Takes the message back into the composer for editing. */
  onRecall?: (steerId: string) => void;
}

/** The footer's marker: the waiting state, then what the text cannot show. */
function pendingStatus(p: PendingSteeringInfo): string {
  const parts = [S.chat.steerPending];
  if (p.images > 0) parts.push(S.chat.imagesInMessage(p.images));
  if (p.files > 0) parts.push(S.chat.filesInMessage(p.files));
  return parts.join(" · ");
}

export function PendingSteering({
  items,
  onInterrupt,
  onRecall,
}: { items: readonly PendingSteeringInfo[] } & PendingSteeringActions) {
  return (
    <>
      {items.map((p) => (
        <SentMessage
          key={p.id}
          body={p.text}
          status={pendingStatus(p)}
          actions={
            onInterrupt === undefined && onRecall === undefined ? undefined : (
              <>
                {onInterrupt && (
                  <TextAction
                    className="text-xs"
                    data-tooltip={S.chat.interruptQueuedTitle}
                    onClick={() => onInterrupt(p.id)}
                  >
                    {S.chat.interruptQueued}
                  </TextAction>
                )}
                {onRecall && (
                  <InlineIconButton label={S.chat.recallQueued} onClick={() => onRecall(p.id)}>
                    <GlyphIcon d={ICONS.undo} size={13} />
                  </InlineIconButton>
                )}
              </>
            )
          }
        />
      ))}
    </>
  );
}
