import {
  Plan,
  PlanContent,
  PlanDescription,
  PlanProgress,
  PlanStep,
  PlanSteps,
  PlanStepTitle,
  PlanTitle,
  PlanTrigger,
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
      <PlanTrigger>
        <PlanTitle>Plan: migrate to Base UI</PlanTitle>
        <PlanProgress done={done} total={steps.length} />
      </PlanTrigger>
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
