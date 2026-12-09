import {
  Badge,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit"

export function DescriptionListBordered() {
  return (
    <DescriptionList variant="bordered" className="w-full max-w-md">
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
        <DescriptionListDetails>SSH, key ending in 4f60</DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Last seen</DescriptionListTerm>
        <DescriptionListDetails>2 minutes ago</DescriptionListDetails>
      </DescriptionListItem>
    </DescriptionList>
  )
}
