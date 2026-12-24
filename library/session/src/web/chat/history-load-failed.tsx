/**
 * The transcript's place when a conversation's history could not be read.
 *
 * For a conversation on a machine the server cannot reach right now, the history lives on that
 * machine, so the failure is the machine's state and is said as such: the machine by its alias
 * and where its link stands; while the server brings it back or has stopped trying, the Machines
 * page's own retry row (the attempt and the countdown to it with Retry now and Stop retrying, or
 * where it stopped with Retry, the last failure after its sentence); and in every state one press
 * to the Machines page, where everything else that can be done about the machine lives. The history
 * loads again on its own once the machine is connected. The transport's error — the machine's
 * internal id, a SOCKS port — is kept one fold away for whoever has to diagnose it, never the
 * headline.
 *
 * Anything else is the read's own failure: what failed, the error in words under it, and a Retry.
 *
 * Both are the UI package's one "could not load" notice (`LoadFailed`), so the two states, which
 * replace each other in the same place, read as one surface.
 */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@prismshadow/penguin-kit";
import { ChevronRightIcon, CircleXIcon, ServerIcon } from "lucide-react";
import { exceptionReport, isReportable } from "@prismshadow/penguin-ui";
import { HistoryMachineRetry } from "./history-machine-retry";
import {
  S,
  machineForSession,
  machineLink,
  useFocusAround,
  useMachines,
} from "@prismshadow/penguin-web/internal";

import { machineAway } from "./machine-away";
import { endTyping } from "./type-ahead";
import { LineAction, PaneState, ReportAction } from "./body/transcript-parts";

/** How long a press is still seen after its answer: the same refusal is back within a frame or two. */
const PRESS_SEEN_MS = 400;

/** Whether Retry shows a read: the one a press asked for, never the page's own tries. */
export function usePressSeen(asking: boolean): [pressed: boolean, press: () => void] {
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (!pressed || asking) return;
    const timer = setTimeout(() => setPressed(false), PRESS_SEEN_MS);
    return () => clearTimeout(timer);
  }, [pressed, asking]);
  return [pressed, () => setPressed(true)];
}

export function HistoryLoadFailed({
  projectId,
  sessionId,
  error,
  cause,
  asking = false,
  onRetry,
}: {
  projectId: string | null;
  sessionId: string;
  /** The read's error, in words. */
  error: string;
  /** What the read threw: a defect (not the person's to fix) offers 「[报告问题]」. */
  cause?: unknown;
  /** The history is being read again, by a press or by itself; what failed stands until the answer. */
  asking?: boolean;
  /** Reads the history again. */
  onRetry: () => void;
}) {
  const machines = useMachines();
  const navigate = useNavigate();
  const machineId = machineForSession(sessionId);
  const link = machineId === null ? null : machineLink(machines.state, machines.settled, machineId);
  const away = machineId === null ? null : machineAway(machines.state, machines.settled, machineId);

  // The composer stays out of sight: what the person goes on typing would have nowhere to show.
  useEffect(() => endTyping((id) => id === sessionId), [sessionId]);

  // Back from being away: read the history again, once per return. A failure while the machine
  // still reads as connected waits for a Retry — nothing about it is known to have changed.
  const wasAway = useRef(false);
  useEffect(() => {
    if (link === null || link === "unknown") return;
    if (link !== "connected") {
      wasAway.current = true;
      return;
    }
    if (!wasAway.current) return;
    wasAway.current = false;
    onRetry();
  }, [link, onRetry]);

  // The messages take Retry away with the focus on it.
  const presses = useRef<HTMLDivElement>(null);
  useFocusAround(presses);
  const [pressed, press] = usePressSeen(asking);

  if (away === null) {
    return (
      <PaneState
        icon={<CircleXIcon className="text-destructive" />}
        title={S.chat.historyLoadFailed}
        description={error}
      >
        <div ref={presses} className="flex flex-wrap items-center justify-center gap-2">
          <LineAction
            busy={pressed}
            onClick={() => {
              press();
              onRetry();
            }}
          >
            {S.common.retry}
          </LineAction>
          {isReportable(cause) && (
            <ReportAction
              report={() =>
                exceptionReport(cause, { what: "the conversation's history could not be loaded" })
              }
            />
          )}
        </div>
      </PaneState>
    );
  }

  return (
    <PaneState icon={<ServerIcon />} title={away.headline} description={S.chat.machineAway.hint}>
      {away.retry !== null && <HistoryMachineRetry projectId={projectId} away={away} />}
      <LineAction onClick={() => navigate("/machines")}>
        {S.chat.machineAway.openMachines}
      </LineAction>
      <Collapsible className="w-full text-left">
        <CollapsibleTrigger className="group/details flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronRightIcon className="size-4 motion-chevron group-aria-expanded/details:rotate-90" />
          {S.chat.machineAway.details}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <p className="mt-2 font-mono text-xs break-words text-muted-foreground">{error}</p>
        </CollapsibleContent>
      </Collapsible>
    </PaneState>
  );
}
