import { FilePenIcon, PencilIcon } from "lucide-react"

import {
  Button,
  Kbd,
  KbdGroup,
  Plan,
  PlanContent,
  PlanFooter,
  PlanHeader,
  PlanStep,
  PlanSteps,
  PlanStepTitle,
  PlanTitle,
} from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../blocks/demo-data"

const steps = [
  "Start the refresh 30 seconds before expiry",
  "Retry a 401 once, with the new token",
  "Add a test that moves the clock past expiry",
]

const files = tokenRefresh.files.map((f) => f.path)

// Each approve button names how the agent runs next, so "yes" never changes the mode by surprise.
export function PatternPlanPreview() {
  return (
    <Plan className="w-full max-w-md">
      <PlanHeader>
        <PlanTitle>Plan: refresh before expiry</PlanTitle>
      </PlanHeader>
      <PlanContent>
        <PlanSteps>
          {steps.map((step) => (
            <PlanStep key={step}>
              <PlanStepTitle>{step}</PlanStepTitle>
            </PlanStep>
          ))}
        </PlanSteps>
        <div className="mt-3 flex flex-col gap-1">
          <span className="text-muted-foreground text-xs">Will change</span>
          {files.map((file) => (
            <span key={file} className="flex items-center gap-1.5 text-xs">
              <FilePenIcon className="text-muted-foreground size-3.5" />
              <code className="font-mono">{file}</code>
            </span>
          ))}
        </div>
      </PlanContent>
      <PlanFooter>Nothing changes until you approve.</PlanFooter>
      {/* One layout by the room it has: wide, Edit and Keep planning at the start and the two
          approvals together at the end; narrow, the approvals stack full width (primary first)
          over Edit and Keep planning. The ghost Edit is pulled out by its padding, onto the edge. */}
      <div className="@container/plan-actions mt-3">
        <div className="flex flex-col gap-2 @min-[35rem]/plan-actions:flex-row-reverse @min-[35rem]/plan-actions:items-center">
          <div className="flex flex-col-reverse gap-2 @min-[35rem]/plan-actions:flex-row">
            <Button size="sm" variant="outline" className="rounded-full px-3">
              Approve, ask before edits
            </Button>
            <Button size="sm" className="rounded-full px-3">
              Approve, allow edits
            </Button>
          </div>
          <div className="flex items-center gap-2 @min-[35rem]/plan-actions:me-auto">
            <Button size="sm" variant="ghost" className="-ms-3.25 rounded-full px-3">
              <PencilIcon data-icon="inline-start" />
              Edit
              <KbdGroup aria-hidden="true"><Kbd>⌃</Kbd><Kbd>G</Kbd></KbdGroup>
            </Button>
            <Button size="sm" variant="outline" className="rounded-full px-3">
              Keep planning
            </Button>
          </div>
        </div>
      </div>
    </Plan>
  )
}
