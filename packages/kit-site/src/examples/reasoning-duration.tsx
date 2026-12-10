import { BrainIcon } from "lucide-react"

import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { fixFlakyThoughtSeconds } from "../blocks/demo-data"

export function ReasoningDuration() {
  return (
    <Trace className="max-w-sm">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <BrainIcon />
            </TraceIcon>
            <TraceTitle>{`Thought for ${fixFlakyThoughtSeconds}s`}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="whitespace-pre-wrap">
          The session list test fails only when a refresh lands between the
          click and the selection: the refresh rebuilds the list and drops the
          selected row. The list should keep its selection across a refresh,
          and the test should wait for the list to settle before it clicks.
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
