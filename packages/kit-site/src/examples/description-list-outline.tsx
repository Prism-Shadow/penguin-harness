import {
  Badge,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

const machine = machines.buildBox

export function DescriptionListOutline() {
  return (
    <DescriptionList variant="outline" className="w-full max-w-md">
      <DescriptionListItem>
        <DescriptionListTerm>Status</DescriptionListTerm>
        <DescriptionListDetails>
          <Badge variant="success">Online</Badge>
        </DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Operating system</DescriptionListTerm>
        <DescriptionListDetails>Ubuntu 26.04</DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Connection</DescriptionListTerm>
        <DescriptionListDetails>
          SSH, <code className="font-mono">{machine.address}</code>
        </DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Active sessions</DescriptionListTerm>
        <DescriptionListDetails>{machine.sessions}</DescriptionListDetails>
      </DescriptionListItem>
    </DescriptionList>
  )
}
