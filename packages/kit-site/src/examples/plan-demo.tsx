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

import { testRun } from "../blocks/demo-data"

// The plan of the running session "Migrate settings forms to Field" (demo-data `sessions.migrate`):
// one step per file it changes, all changed by 11:09 (`migrateEvents`), then the `pnpm test` it is
// running now (`testRun.command`, `toolTimes.pnpmTest`).
const steps: { id: string; title: React.ReactNode; status: PlanStepStatus }[] = [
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

export function PlanDemo() {
  const done = steps.filter((step) => step.status === "done").length
  return (
    <Plan className="max-w-md">
      <PlanHeader>
        <PlanTitle>Plan: migrate settings forms to Field</PlanTitle>
        <PlanProgress done={done} total={steps.length} />
      </PlanHeader>
      <PlanContent>
        <PlanDescription>
          Move one form at a time, so each commit still builds.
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
