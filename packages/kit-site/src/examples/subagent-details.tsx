import { CircleCheckIcon } from "lucide-react"

import { Badge } from "@prismshadow/penguin-kit"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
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
            <TraceDescription>48s</TraceDescription>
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
              <TraceTitle>Ran <code className="font-mono">grep -rn refresh packages/web/test</code></TraceTitle>
            </TraceLine>
            <TraceLine>
              <TraceIcon>
                <CircleCheckIcon />
              </TraceIcon>
              <TraceTitle>Ran <code className="font-mono">sed -n 40,50p packages/web/test/session-list.spec.ts</code></TraceTitle>
            </TraceLine>
          </Trace>
          <p>The test fails when a refresh lands between the click and the selection.</p>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
