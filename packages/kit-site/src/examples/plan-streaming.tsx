import {
  Plan,
  PlanContent,
  PlanHeader,
  PlanStep,
  PlanStepTitle,
  PlanSteps,
  PlanTitle,
} from "@prismshadow/penguin-kit"

export function PlanStreaming() {
  return (
    <Plan isStreaming className="max-w-md">
      <PlanHeader>
        <PlanTitle>Planning: add dark mode</PlanTitle>
      </PlanHeader>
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
