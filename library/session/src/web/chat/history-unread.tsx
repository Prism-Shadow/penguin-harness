/**
 * The one line over a conversation that stays on screen though its newest state could not be read,
 * with Retry. The page asks again by itself behind it, and the line goes with the answer.
 *
 * It floats at the head of the transcript, as the button back to the latest does at its foot: no row
 * moves when it comes or goes, and the end, where a reply is read, stays clear.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";
import { S, type UnreadHistory } from "@prismshadow/penguin-web/internal";
import { usePressSeen } from "./history-load-failed";
import { LineAction } from "./body/transcript-parts";
import { usePresence } from "./presence";

export function HistoryUnread({
  unread,
  onRetry,
}: {
  unread: UnreadHistory | null;
  onRetry: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const shown = unread !== null;
  if (!usePresence(ref, shown, false)) return null;
  return <Line ref={ref} shown={shown} asking={unread?.asking ?? false} onRetry={onRetry} />;
}

function Line({
  ref,
  shown,
  asking,
  onRetry,
}: {
  ref: RefObject<HTMLDivElement | null>;
  shown: boolean;
  asking: boolean;
  onRetry: () => void;
}) {
  const [pressed, press] = usePressSeen(asking);
  // The messages take Retry away with the focus on it: the transcript has it then.
  useLayoutEffect(() => {
    const el = ref.current;
    if (shown || !el?.contains(document.activeElement)) return;
    el.parentElement
      ?.querySelector<HTMLElement>("[data-slot=message-scroller-viewport]")
      ?.focus({ preventScroll: true });
  }, [ref, shown]);
  return (
    <div
      ref={ref}
      role="status"
      data-history-unread=""
      inert={!shown || undefined}
      className="absolute inset-x-0 top-2 z-raised mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-2 rounded-lg border bg-popover py-1 pr-1 pl-3 text-sm text-popover-foreground shadow-sm"
    >
      <span className="min-w-0">{S.chat.historyUnread}</span>
      <LineAction
        busy={pressed}
        onClick={() => {
          press();
          onRetry();
        }}
      >
        {S.common.retry}
      </LineAction>
    </div>
  );
}
