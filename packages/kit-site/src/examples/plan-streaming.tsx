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
        <PlanTitle>Planning: fix the flaky upload test</PlanTitle>
      </PlanHeader>
      <PlanContent>
        <PlanSteps>
          <PlanStep>
            <PlanStepTitle>Run the upload test until it fails</PlanStepTitle>
          </PlanStep>
          <PlanStep>
            <PlanStepTitle>Find what the test waits on</PlanStepTitle>
          </PlanStep>
        </PlanSteps>
      </PlanContent>
    </Plan>
  )
}
