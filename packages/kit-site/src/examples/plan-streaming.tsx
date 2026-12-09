import {
  Plan,
  PlanContent,
  PlanStep,
  PlanSteps,
  PlanStepTitle,
  PlanTitle,
  PlanTrigger,
} from "@prismshadow/penguin-kit"

export function PlanStreaming() {
  return (
    <Plan isStreaming className="max-w-md">
      <PlanTrigger>
        <PlanTitle>Planning: add dark mode</PlanTitle>
      </PlanTrigger>
      <PlanContent>
        <PlanSteps>
          <PlanStep>
            <PlanStepTitle>Store the theme in a cookie</PlanStepTitle>
          </PlanStep>
          <PlanStep>
            <PlanStepTitle>Read it in the root layout</PlanStepTitle>
          </PlanStep>
        </PlanSteps>
      </PlanContent>
    </Plan>
  )
}
