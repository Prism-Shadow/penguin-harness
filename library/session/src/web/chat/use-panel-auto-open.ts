import { useEffect, useRef } from "react";

import { latestTaskHasSubagent, taskStartCount } from "./agent-topology";
import { advancePanelTaskScope, createPanelTaskScope } from "./panel-task-scope";
import type { SessionStreamState } from "./use-session-stream";

/** What the auto-open reads of a conversation's stream. */
export type PanelAutoOpenStream = Pick<
  SessionStreamState,
  "sessionId" | "taskState" | "version" | "model"
>;

/**
 * Agents tab AUTO-OPEN (the one automatic tab action): the pure tracker (advancePanelTaskScope,
 * unit-tested) answers the CURRENT task's first live spawn with one `open`, re-armed at every
 * task boundary so a manual close is respected until the next one.
 *
 * The model is updated in place, so the effect follows `stream.version` and the other values
 * held in state, and reads the model when it runs. Values worked out of the model during a
 * render do not belong in the dependencies: React may render and then drop the result because
 * no state changed, and it keeps the dependencies of the dropped render, so the spawn that
 * render was first to see would never reach the tracker.
 */
export function usePanelAutoOpen(
  stream: PanelAutoOpenStream,
  selectedSessionId: string | null,
  open: () => void,
): void {
  const trackerRef = useRef(createPanelTaskScope());
  const openRef = useRef(open);
  openRef.current = open;
  const { model, sessionId: streamSessionId, taskState, version } = stream;
  useEffect(() => {
    const action = advancePanelTaskScope(trackerRef.current, {
      sessionId: selectedSessionId,
      // The stream trails a switch by one render (still the previous Session's model and
      // state), so the tracker is told whose data it is looking at.
      streamSessionId,
      // Deliberately the LIVE model's items only (never the backfilled prefix): the tracker
      // reads an INCREASE as "the user started a new Task", and a scroll-up backfill growing
      // the count would spuriously re-arm the auto-open mid-conversation. The latest Task
      // always lives in the live tail window, so live-only loses nothing.
      taskCount: taskStartCount(model.items),
      liveSpawn: taskState !== "idle" && latestTaskHasSubagent(model),
    });
    if (action === "autoOpen") openRef.current();
  }, [selectedSessionId, streamSessionId, taskState, version, model]);
}
