"use client"

import * as React from "react"

import {
  Button,
  Plan,
  PlanContent,
  PlanHeader,
  PlanStep,
  PlanStepTitle,
  PlanSteps,
  PlanTitle,
  type PlanStepStatus,
} from "@prismshadow/penguin-kit"

// "build‑box‑02" is written with a non-breaking hyphen (U+2011): a machine name never splits.
const initial = [
  { id: "read", title: "Read the failing test", status: "done" },
  { id: "repro", title: "Reproduce it on build‑box‑02", status: "running" },
  { id: "fix", title: "Pass the backoff to the uploader", status: "pending" },
] satisfies { id: string; title: string; status: PlanStepStatus }[]

export function MotionPlan() {
  const [steps, setSteps] = React.useState<{ id: string; title: string; status: PlanStepStatus }[]>(initial)
  // The agent revises its plan: a step lands between two others.
  const insert = () =>
    setSteps((s) =>
      s.some((x) => x.id === "env")
        ? s.filter((x) => x.id !== "env")
        : [...s.slice(0, 2), { id: "env", title: "Compare .env.ci with .env.local", status: "pending" }, ...s.slice(2)]
    )
  const reorder = () => setSteps((s) => [...s.slice(0, 1), ...s.slice(1).reverse()])
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={insert} data-motion-action="insert">
          Revise the plan
        </Button>
        <Button variant="outline" size="sm" onClick={reorder} data-motion-action="reorder">
          Reorder
        </Button>
      </div>
      <Plan>
        <PlanHeader>
          <PlanTitle>Fix the flaky upload test</PlanTitle>
        </PlanHeader>
        <PlanContent>
          <PlanSteps data-motion-target>
            {steps.map((s) => (
              <PlanStep key={s.id} status={s.status}>
                <PlanStepTitle>{s.title}</PlanStepTitle>
              </PlanStep>
            ))}
          </PlanSteps>
        </PlanContent>
      </Plan>
    </div>
  )
}
