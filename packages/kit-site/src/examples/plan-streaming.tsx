import {
  Plan,
  PlanContent,
  PlanHeader,
  PlanStep,
  PlanStepTitle,
  PlanSteps,
  PlanTitle,
} from "@prismshadow/penguin-kit"

import { uploadStory } from "../blocks/demo-data"

// The first two steps of plan-actions while the agent is still writing them (`uploadStory`).

export function PlanStreaming() {
  return (
    <Plan isStreaming className="max-w-md">
      <PlanHeader>
        <PlanTitle>Planning: fix the flaky upload test</PlanTitle>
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
        </PlanSteps>
      </PlanContent>
    </Plan>
  )
}
