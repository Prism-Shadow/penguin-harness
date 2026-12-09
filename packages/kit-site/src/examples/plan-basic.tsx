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

const steps: { id: string; title: React.ReactNode; status: "done" | "running" | "pending" }[] = [
  { id: "install", title: <>Install <code className="font-mono">@base-ui/react</code></>, status: "done" },
  { id: "imports", title: "Replace the Radix imports", status: "done" },
  {
    id: "render",
    title: (
      <>
        Rename <code className="font-mono">asChild</code> to{" "}
        <code className="font-mono">render</code>
      </>
    ),
    status: "running",
  },
  {
    id: "selectors",
    title: (
      <>
        Update the <code className="font-mono">data-state</code> selectors
      </>
    ),
    status: "pending",
  },
  { id: "types", title: "Run the type checker", status: "pending" },
]

export function PlanBasic() {
  const done = steps.filter((step) => step.status === "done").length

  return (
    <Trace className="max-w-sm">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status="running">
            <TraceIcon>
              <RouteIcon />
            </TraceIcon>
            <TraceTitle>Plan: migrate to Base UI</TraceTitle>
            <TraceDescription>
              {done} of {steps.length} done
            </TraceDescription>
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
