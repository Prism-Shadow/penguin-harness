/**
 * The row under a message the model has not answered yet: something stands where the answer will
 * be from the moment the message does, and after a few seconds it says for how long.
 *
 * It is the run's own head without steps (work-group.tsx), in the same place, and it leaves in
 * the very update that brings the first step or the first words.
 */
import { useEffect, useState } from "react";
import { ActivityGroup } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

/** How long an answer may take before the row says for how long it has been waiting. */
const SAY_HOW_LONG_MS = 5_000;

/** What happens between a message and its answer, or after a finished one. */
const HOUSEKEEPING: ReadonlySet<ChatItem["kind"]> = new Set([
  "compaction",
  "mcp_connect",
  "model_change",
]);

/** What a silent model is waited on for: the item it has to answer, and since when. */
export interface Awaited {
  id: number;
  /** Epoch ms; undefined where the item carries no time. */
  sinceMs?: number | undefined;
}

/** When the pair of messages behind an item closed, when both ends are known. */
function endOf(item: { beginTsMs?: number; durationMs?: number }): number | undefined {
  return item.beginTsMs === undefined ? undefined : item.beginTsMs + (item.durationMs ?? 0);
}

/**
 * What the run is waiting on the model for, or null: the transcript ends on something the model
 * has yet to answer (a message, a steer, a notice handed to it, a finished preparation), and no
 * step above it still runs. A run that has begun its answer says so itself.
 */
export function awaitedAnswer(items: readonly ChatItem[], running: boolean): Awaited | null {
  const last = items.at(-1);
  if (!running || last === undefined) return null;
  // A compaction or a change of model right after a reply is housekeeping: nothing is owed.
  const before = items.findLast((item) => !HOUSEKEEPING.has(item.kind));
  if (before?.kind === "task_stats" || before?.kind === "assistant_text") return null;
  let sinceMs: number | undefined;
  switch (last.kind) {
    case "user_text":
    case "user_image":
    case "user_steering":
    case "background_notice":
      sinceMs = last.atMs;
      break;
    case "compaction":
    case "mcp_connect":
      if (last.running) return null;
      sinceMs = endOf(last);
      break;
    case "model_change":
      break;
    default:
      return null;
  }
  // A steer may land while a tool still works: the group above says "Running" for both.
  const working = items.findLast((item) => item.kind === "tool_call" || item.kind === "user_text");
  if (working?.kind === "tool_call" && !working.outputComplete) return null;
  return { id: last.id, sinceMs };
}

export function WaitingRow({ awaited }: { awaited: Awaited }) {
  // An item with no time of its own is waited on from when the row stood.
  const [stoodAt] = useState(() => Date.now());
  const sinceMs = awaited.sinceMs ?? stoodAt;
  const left = sinceMs + SAY_HOW_LONG_MS - Date.now();
  const [late, setLate] = useState(left <= 0);
  useEffect(() => {
    if (late) return;
    const id = setTimeout(() => setLate(true), left);
    return () => clearTimeout(id);
    // The wait runs once, from the row's first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [late]);
  return (
    <div data-slot="waiting-row">
      <ActivityGroup
        kind="thinking"
        state="running"
        title={S.chat.awaitingAnswer}
        {...(late ? { startMs: sinceMs } : {})}
      />
    </div>
  );
}
