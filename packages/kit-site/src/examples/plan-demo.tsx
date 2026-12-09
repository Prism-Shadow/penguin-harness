import type * as React from "react"

import {
  Plan,
  PlanContent,
  PlanDescription,
  PlanHeader,
  PlanProgress,
  PlanStep,
  PlanStepTitle,
  PlanSteps,
  PlanTitle,
  type PlanStepStatus,
} from "@prismshadow/penguin-kit"

const steps: { id: string; title: React.ReactNode; status: PlanStepStatus }[] = [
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

export function PlanDemo() {
  const done = steps.filter((step) => step.status === "done").length
  return (
    <Plan className="max-w-md">
      <PlanHeader>
        <PlanTitle>Plan: migrate to Base UI</PlanTitle>
        <PlanProgress done={done} total={steps.length} />
      </PlanHeader>
      <PlanContent>
        <PlanDescription>
          Swap the primitives one family at a time, so each commit still builds.
        </PlanDescription>
        <PlanSteps>
          {steps.map((step) => (
            <PlanStep key={step.id} status={step.status}>
              <PlanStepTitle>{step.title}</PlanStepTitle>
            </PlanStep>
          ))}
        </PlanSteps>
      </PlanContent>
    </Plan>
  )
}
