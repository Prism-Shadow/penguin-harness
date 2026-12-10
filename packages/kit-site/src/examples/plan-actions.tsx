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

import { uploadStory } from "../blocks/demo-data"

// The plan of the running session "Fix the flaky upload test" (demo-data `sessions.uploadTest`): the
// test clicked Upload before the file input mounted, and the check runs it 20 times (`uploadStory`).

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
            <PlanStepTitle>
              Run <code className="font-mono">{uploadStory.spec}</code> until it fails
            </PlanStepTitle>
          </PlanStep>
          <PlanStep>
            <PlanStepTitle>Wait for the file input before clicking Upload</PlanStepTitle>
          </PlanStep>
          <PlanStep>
            <PlanStepTitle>
              Check it with <code className="font-mono">{uploadStory.check.command}</code>
            </PlanStepTitle>
          </PlanStep>
        </PlanSteps>
      </PlanContent>
      <PlanFooter>Nothing runs until you press Run plan.</PlanFooter>
    </Plan>
  )
}
