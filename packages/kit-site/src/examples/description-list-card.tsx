import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit"

import { release } from "../blocks/demo-data"

export function DescriptionListCard() {
  return (
    <Card size="sm" className="w-full max-w-xs">
      <CardHeader>
        <CardTitle>{`Release ${release.current}`}</CardTitle>
        <CardDescription>Published to the stable channel.</CardDescription>
      </CardHeader>
      <CardContent>
        <DescriptionList size="sm">
          <DescriptionListItem>
            <DescriptionListTerm>Version</DescriptionListTerm>
            <DescriptionListDetails>{release.current}</DescriptionListDetails>
          </DescriptionListItem>
          <DescriptionListItem>
            <DescriptionListTerm>Next release</DescriptionListTerm>
            <DescriptionListDetails>{`${release.next}, in draft`}</DescriptionListDetails>
          </DescriptionListItem>
        </DescriptionList>
      </CardContent>
    </Card>
  )
}
