import { PlayIcon } from "lucide-react"

import {
  Button,
  Plan,
  PlanAction,
  PlanContent,
  PlanDescription,
  PlanFooter,
  PlanHeader,
  PlanStep,
  PlanSteps,
  PlanStepTitle,
  PlanTitle,
  PlanTrigger,
} from "@prismshadow/penguin-kit"

export function PlanActions() {
  return (
    <Plan className="max-w-md">
      <PlanHeader>
        <PlanTitle>Plan: fix the flaky upload test</PlanTitle>
        <PlanDescription className="hidden sm:inline">3 steps</PlanDescription>
        <PlanAction>
          <PlanTrigger />
          <Button size="xs" variant="outline">
            <PlayIcon />
            Run plan
          </Button>
        </PlanAction>
      </PlanHeader>
      <PlanContent>
        <PlanSteps>
          <PlanStep>
            <PlanStepTitle>Run the upload test until it fails</PlanStepTitle>
          </PlanStep>
          <PlanStep>
            <PlanStepTitle>Find what the test waits on</PlanStepTitle>
          </PlanStep>
          <PlanStep>
            <PlanStepTitle>Make it wait for the upload to finish</PlanStepTitle>
          </PlanStep>
        </PlanSteps>
      </PlanContent>
      <PlanFooter>Nothing runs until you press Run plan.</PlanFooter>
    </Plan>
  )
}
