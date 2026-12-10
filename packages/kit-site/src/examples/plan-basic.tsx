import type * as React from "react"

import {
  CircleCheckIcon,
  CircleDotIcon,
  CircleIcon,
  RouteIcon,
} from "lucide-react"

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

import { testRun } from "../blocks/demo-data"

// The plan of the running session "Migrate settings forms to Field" (demo-data `sessions.migrate`):
// one step per file it changes, all changed by 11:09 (`migrateEvents`), then the `pnpm test` it is
// running now (`testRun.command`, `toolTimes.pnpmTest`).
const steps: { id: string; title: React.ReactNode; status: "done" | "running" | "pending" }[] = [
  { id: "field", title: <>Update <code className="font-mono">field.tsx</code></>, status: "done" },
  { id: "test", title: <>Add <code className="font-mono">field.test.tsx</code></>, status: "done" },
  {
    id: "settings",
    title: (
      <>
        Move <code className="font-mono">settings/page.tsx</code> to{" "}
        <code className="font-mono">Field</code>
      </>
    ),
    status: "done",
  },
  { id: "tests", title: <>Run <code className="font-mono">{testRun.command}</code></>, status: "running" },
]

export function PlanBasic() {
  const done = steps.filter((step) => step.status === "done").length

  return (
    <Trace className="max-w-sm">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <RouteIcon />
            </TraceIcon>
            <TraceTitle>Plan: migrate settings forms to Field</TraceTitle>
            <TraceDescription>{`${done} of ${steps.length} done`}</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {steps.map((step) => (
              <TraceLine
                key={step.id}
                status={step.status === "done" ? undefined : step.status}
              >
                <TraceIcon>
                  {step.status === "done" ? (
                    <CircleCheckIcon />
                  ) : step.status === "running" ? (
                    <CircleDotIcon />
                  ) : (
                    <CircleIcon />
                  )}
                </TraceIcon>
                <TraceTitle>{step.title}</TraceTitle>
              </TraceLine>
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
