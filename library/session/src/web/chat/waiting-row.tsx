/**
 * The row under a message the model has not answered yet, in the place of the answer's first line.
 * After a few seconds it says for how long. It goes in the update that brings the answer, and the
 * transcript keeps its room until the answer fills it (AnswerRoom), so nothing above moves. Its
 * words fade in a moment later: an answer that comes right away has no flash of them.
 */
import { Component, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { TraceLine, TraceMeta, TraceTitle, Typography } from "@prismshadow/penguin-kit";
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
 * What the run waits on the model for: the last item is one the model has to answer, and no step
 * above it still runs. Null when the answer has begun.
 */
export function awaitedAnswer(items: readonly ChatItem[], running: boolean): Awaited | null {
  const last = items.at(-1);
  if (!running || last === undefined) return null;
  if ((last.kind === "compaction" || last.kind === "mcp_connect") && last.running) return null;
  // A Retry sends the ended run's request again and adds nothing to the transcript.
  const end = items.findLast((item) => item.kind !== "task_stats" && !HOUSEKEEPING.has(item.kind));
  if (end !== undefined && "sentAgainAtMs" in end)
    return { id: end.id, sinceMs: end.sentAgainAtMs };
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

interface AnswerRoomProps {
  /** What scrolls; its only child is the transcript's column. */
  viewport: RefObject<HTMLElement | null>;
  waiting: boolean;
}

/**
 * Keeps the transcript as tall as it was with the row until the content is taller by itself. A view
 * at the end would follow one that gets shorter, and pull everything down with it. A class for its
 * snapshot: React takes it before it changes anything on the page.
 */
export class AnswerRoom extends Component<AnswerRoomProps> {
  private release: (() => void) | null = null;

  override getSnapshotBeforeUpdate(prev: AnswerRoomProps): null {
    if (prev.waiting && !this.props.waiting) this.keep();
    return null;
  }

  override componentDidUpdate(prev: AnswerRoomProps): void {
    if (this.props.waiting && !prev.waiting) this.release?.();
  }

  override componentWillUnmount(): void {
    this.release?.();
  }

  override render(): null {
    return null;
  }

  private keep(): void {
    this.release?.();
    const column = this.props.viewport.current?.firstElementChild;
    if (!(column instanceof HTMLElement) || typeof ResizeObserver === "undefined") return;
    const room = column.getBoundingClientRect().height;
    if (room === 0) return;
    let width: number | undefined;
    const grown = new ResizeObserver(([entry]) => {
      const now = entry!.borderBoxSize[0]!;
      width ??= now.inlineSize;
      // In a column of another width the row would have had another height.
      if (now.blockSize > room || now.inlineSize !== width) this.release?.();
    });
    this.release = () => {
      this.release = null;
      grown.disconnect();
      column.style.minHeight = "";
    };
    column.style.minHeight = `${room}px`;
    grown.observe(column);
  }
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
    // Room for the notice of a failure, or a transcript at its end would move up by what that is
    // taller. In a narrow column its buttons have a line of their own and its sentence may take
    // two.
    <div
      data-slot="waiting-row"
      role="status"
      className={`@container mt-2${reached ? "" : " invisible"}`}
    >
      <Typography className="mb-24 flex min-h-lh items-start @xl:mb-10">
        <div className="flex min-w-0 flex-1 animate-in text-sm fade-in-0" style={WORDS_LATER}>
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
      </Typography>
    </div>
  );
}
