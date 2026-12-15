import { CircleCheckIcon } from "lucide-react"

import {
  Badge,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceMeta,
  TraceTarget,
  TraceTitle,
} from "@prismshadow/penguin-kit"

export function SubagentDetails() {
  return (
    <Trace className="max-w-sm">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <CircleCheckIcon />
            </TraceIcon>
            <TraceTitle>Ran the Planner agent</TraceTitle>
            <TraceMeta>48s</TraceMeta>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="secondary" className="font-mono">anthropic/claude-haiku-5.5</Badge>
            <Badge variant="outline" className="font-mono">
              bash
            </Badge>
          </div>
          <p>Find out why the session list e2e is flaky.</p>
          <Trace>
            <TraceLine>
              <TraceIcon>
                <CircleCheckIcon />
              </TraceIcon>
              <TraceTitle>Searched for</TraceTitle>
              <TraceTarget code title="grep -rn refresh packages/web/test">refresh</TraceTarget>
            </TraceLine>
            <TraceLine>
              <TraceIcon>
                <CircleCheckIcon />
              </TraceIcon>
              <TraceTitle>Read</TraceTitle>
              <TraceTarget code>packages/web/test/session-list.spec.ts</TraceTarget>
            </TraceLine>
          </Trace>
          <p>The test fails when a refresh lands between the click and the selection.</p>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
