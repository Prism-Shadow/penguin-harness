/**
 * The conversation's run indicator in the chat toolbar, beside the title, with the word for it
 * from `sm` up (below that only the mark remains, so the title keeps its room), and nothing at
 * all otherwise. Running is quiet: the kit's spinner in the muted ink. Only when the run waits
 * for the person (a tool call asks for approval) does colour arrive: the hourglass in the
 * warning ink, named "Waiting for you" (DESIGN.md Principle 1). Where the call is a subagent's, the
 * status is a button that goes to it, and it stands after the main run has ended too: a subagent in
 * the background can wait long after its parent is done. The conversation on screen is by
 * definition read, so the unread state is the sidebar's affordance for the rows not on screen,
 * and a compaction is told by the stream's own banner rather than repeated here.
 *
 * It carries the `ui-run` hook: the indicator names its state (`data-state="running"` or
 * `"waiting"`) and its parts, the `mark` and the `label`, so a theme may set the state apart its
 * own way. The label is the mark's own accessible name in words, so a theme never makes the
 * mark the only carrier.
 */
import { useRef } from "react";
import { Button, Spinner, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";
import { S, sessionActivityLabel } from "@prismshadow/penguin-web/internal";
import type { SessionActivity } from "@prismshadow/penguin-web/internal";

import { WaitingMark } from "../lib/waiting-mark";
import { Presence, useSwapFade } from "./presence";

export function RunStatus({
  activity,
  waiting = false,
  onShow,
}: {
  activity: SessionActivity;
  /** A tool call of this run waits for the person's approval. */
  waiting?: boolean;
  /** A subagent's call waits: goes to its question. */
  onShow?: (() => void) | undefined;
}) {
  // It fades in when a run starts and out when it ends (DESIGN.md §Motion, presence), holding
  // its last state while it leaves.
  const shown = activity === "running" || onShow !== undefined;
  return (
    <Presence
      show={shown}
      height={false}
      inline
      data-state={waiting ? "waiting" : "running"}
      className="ui-run flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
    >
      {shown && <RunParts waiting={waiting} onShow={onShow} />}
    </Presence>
  );
}

function RunParts({ waiting, onShow }: { waiting: boolean; onShow: (() => void) | undefined }) {
  const markRef = useRef<HTMLSpanElement>(null);
  // Running → waiting and back swaps the mark in place: the new one fades in.
  useSwapFade(markRef, waiting);
  const label = waiting ? S.chat.runWaiting : sessionActivityLabel("running");
  const parts = (
    <>
      <span ref={markRef} data-slot="mark" className="flex shrink-0">
        {waiting ? (
          <span role="status" aria-label={label} className="flex">
            <WaitingMark />
          </span>
        ) : (
          <Spinner aria-label={label} className="size-3.5" />
        )}
      </span>
      {/* That somebody waits is worth its words in a narrower bar than that a turn runs. */}
      <span
        data-slot="label"
        className={
          waiting ? "hidden @md/session-toolbar:inline" : "hidden @xl/session-toolbar:inline"
        }
      >
        {label}
      </span>
    </>
  );
  if (onShow === undefined) return parts;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            data-testid="show-waiting-subagent"
            aria-label={`${label} · ${S.subagentPanel.showWaiting}`}
            // Its padding stands outside the status, so the mark and the word stay where they are
            // when the status turns into a button.
            className="-mx-2 gap-1.5 px-2 font-normal whitespace-nowrap text-muted-foreground"
            onClick={onShow}
          />
        }
      >
        {parts}
      </TooltipTrigger>
      <TooltipContent>{S.subagentPanel.showWaiting}</TooltipContent>
    </Tooltip>
  );
}
