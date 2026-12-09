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

const steps: { title: string; status: PlanStepStatus }[] = [
  { title: "Install @base-ui/react", status: "done" },
  { title: "Replace the Radix imports", status: "done" },
  { title: "Rename asChild to render", status: "running" },
  { title: "Update the data-state selectors", status: "pending" },
  { title: "Run the type checker", status: "pending" },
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
            <PlanStep key={step.title} status={step.status}>
              <PlanStepTitle>{step.title}</PlanStepTitle>
            </PlanStep>
          ))}
        </PlanSteps>
      </PlanContent>
    </Plan>
  )
}
