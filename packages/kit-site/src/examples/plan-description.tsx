import { CircleCheckIcon, CircleIcon, RouteIcon } from "lucide-react"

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

import { versions } from "../blocks/demo-data"

// The plan of the running session "Bump Vite and fix the build" (demo-data `sessions.bumpVite`): the
// upgrade made the HMR test flaky, and the session made it wait for the reload (its `summary`).
const steps = [
  `Bump Vite to ${versions.vite}`,
  "Run the build",
  "Make the HMR test wait for the reload",
  "Run the tests",
]
const done = 3

export function PlanDescription() {
  return (
    <Trace className="max-w-sm">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <RouteIcon />
            </TraceIcon>
            <TraceTitle>Plan: bump Vite and fix the build</TraceTitle>
            <TraceDescription>{`${done} of ${steps.length} done`}</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="flex flex-col gap-3">
          <p>
            Bump Vite on its own, so a broken build points at this one
            change.
          </p>
          <Trace>
            {steps.map((step, index) => (
              <TraceLine key={step} status={index >= done ? "pending" : undefined}>
                <TraceIcon>
                  {index < done ? <CircleCheckIcon /> : <CircleIcon />}
                </TraceIcon>
                <TraceTitle>{step}</TraceTitle>
              </TraceLine>
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
