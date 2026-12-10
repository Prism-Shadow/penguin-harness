import { Reasoning, ReasoningContent, ReasoningTrigger } from "@prismshadow/penguin-kit"

export function ReasoningFinished() {
  return (
    <Reasoning duration={12} className="max-w-md">
      <ReasoningTrigger />
      <ReasoningContent>
        The session list test fails only when a refresh lands between the click and
        the selection. Waiting for the list to settle before it selects a row removes
        the race, so the fix belongs in the test.
      </ReasoningContent>
    </Reasoning>
  )
}
