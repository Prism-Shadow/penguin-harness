/**
 * A thinking item of the session's stream, as the kit's thinking line (a Trace line with the
 * brain mark, shimmering with a live clock while it streams, then the time it took), opening to
 * the text. How its Request ended is said by the line that follows the reply, not by the
 * thinking. A thinking block from a history window may come folded: the row shows its head and
 * tail and fetches the whole when it is opened (elided-body.tsx).
 */
import { Markdown, TraceIcon } from "@prismshadow/penguin-kit";
import { BrainIcon } from "lucide-react";
import { S, elidedPreview, localWorkTime } from "@prismshadow/penguin-web/internal";
import type { ThinkingItem } from "@prismshadow/penguin-web/internal";

import { ActivityRow, DurationText, type RowDuration } from "./body/transcript-parts";
import { ElidedBodyNote, hasElidedNote } from "./elided-body";

export function SessionThinking({ item }: { item: ThinkingItem }) {
  const streaming = item.streaming;
  const since = localWorkTime(item, item.startedAtMs);
  // No time known (an old record): the row has no figure, and no empty slot for one.
  const duration: RowDuration | undefined = streaming
    ? { live: true, ...(since !== undefined ? { sinceMs: since } : {}) }
    : item.durationMs !== undefined
      ? { live: false, ms: item.durationMs }
      : undefined;
  return (
    <ActivityRow
      mark={
        <TraceIcon>
          <BrainIcon />
        </TraceIcon>
      }
      title={S.chat.thinking}
      {...(streaming ? { status: "running" as const } : {})}
      {...(duration !== undefined ? { meta: <DurationText duration={duration} /> } : {})}
    >
      <Markdown size="sm" streaming={streaming} className="text-muted-foreground">
        {elidedPreview(item.thinking, item.elided, "payload.thinking", "\n\n…\n\n")}
      </Markdown>
      {hasElidedNote(item) && (
        <div className="mt-2">
          <ElidedBodyNote item={item} />
        </div>
      )}
    </ActivityRow>
  );
}
