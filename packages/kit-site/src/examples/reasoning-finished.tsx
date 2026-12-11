import { Reasoning, ReasoningContent, ReasoningTrigger } from "@prismshadow/penguin-kit"

import { fixFlakyThoughtSeconds } from "../blocks/demo-data"

export function ReasoningFinished() {
  return (
    <Reasoning duration={fixFlakyThoughtSeconds} className="max-w-md">
      <ReasoningTrigger />
      <ReasoningContent>
        The session list test fails only when a refresh lands between the click and
        the selection: the refresh rebuilds the list and drops the selected row. The
        list should keep its selection across a refresh, and the test should wait for
        the list to settle before it clicks.
      </ReasoningContent>
    </Reasoning>
  )
}
