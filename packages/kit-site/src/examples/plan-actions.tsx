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
        <PlanTitle>Plan: add dark mode</PlanTitle>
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
            <PlanStepTitle>Store the theme in a cookie</PlanStepTitle>
          </PlanStep>
          <PlanStep>
            <PlanStepTitle>Read it in the root layout</PlanStepTitle>
          </PlanStep>
          <PlanStep>
            <PlanStepTitle>Add the toggle to the header</PlanStepTitle>
          </PlanStep>
        </PlanSteps>
      </PlanContent>
      <PlanFooter>Nothing runs until you press Run plan.</PlanFooter>
    </Plan>
  )
}
