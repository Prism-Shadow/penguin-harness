/**
 * The row under a message the model has not answered yet: something stands where the answer will
 * be from the moment the message does, and after a few seconds it says for how long.
 *
 * It is a line of the transcript like the run's own head (body/activity-card.tsx), in the same
 * place and of the same height, and it leaves in the very update that brings the first step or
 * the first words: one line takes the place of the other, and nothing above moves. Its room is
 * there at once; its words fade in a moment later, so an answer that comes right away is not
 * preceded by a flash of them.
 */
import { useState } from "react";
import type { CSSProperties } from "react";
import { TraceLine, TraceMeta, TraceTitle } from "@prismshadow/penguin-kit";
import { S, useServerReach } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

import { DurationText, RunMark, useElapsedPast } from "./body/transcript-parts";

/** How long an answer may take before the row says for how long it has been waiting. */
const SAY_HOW_LONG_MS = 5_000;
/** The row's words come in after this, so a quick answer never shows them. */
const WORDS_AFTER_MS = 250;

const WORDS_LATER = {
  "--tw-animation-delay": `${WORDS_AFTER_MS}ms`,
  "--tw-animation-fill-mode": "backwards",
} as CSSProperties;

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
  const late = useElapsedPast(sinceMs, SAY_HOW_LONG_MS);
  // With the server out of reach nobody knows whether an answer comes: the shell's banner says
  // what is wrong, and the row keeps its room without a word.
  const reached = useServerReach() === "here";
  return (
    <div
      data-slot="waiting-row"
      role="status"
      className={`my-2 flex min-w-0 text-sm${reached ? "" : " invisible"}`}
    >
      <div className="flex min-w-0 flex-1 animate-in fade-in-0" style={WORDS_LATER}>
        <TraceLine status="running">
          <RunMark state="running" />
          <TraceTitle>{S.chat.awaitingAnswer}</TraceTitle>
          {late && (
            // Read out once with the row, not every second.
            <TraceMeta aria-live="off" className="animate-in fade-in-0">
              <DurationText duration={{ live: true, sinceMs }} />
            </TraceMeta>
          )}
        </TraceLine>
      </div>
    </div>
  );
}
