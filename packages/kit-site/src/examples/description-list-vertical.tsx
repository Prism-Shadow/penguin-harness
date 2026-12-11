import {
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit"

import { person, sessions } from "../blocks/demo-data"

export function DescriptionListVertical() {
  return (
    <DescriptionList orientation="vertical" className="w-full max-w-xs">
      <DescriptionListItem>
        <DescriptionListTerm>Session</DescriptionListTerm>
        <DescriptionListDetails>Fix flaky e2e in session list</DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Started by</DescriptionListTerm>
        <DescriptionListDetails>{person.name}</DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Wants to run</DescriptionListTerm>
        <DescriptionListDetails className="font-mono text-xs">
          {sessions.fixFlaky.waitingFor?.command}
        </DescriptionListDetails>
      </DescriptionListItem>
    </DescriptionList>
  )
}
