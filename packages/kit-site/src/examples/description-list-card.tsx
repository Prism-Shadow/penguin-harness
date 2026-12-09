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

export function DescriptionListCard() {
  return (
    <Card size="sm" className="w-full max-w-xs">
      <CardHeader>
        <CardTitle>Release 0.3.0</CardTitle>
        <CardDescription>Published to the stable channel.</CardDescription>
      </CardHeader>
      <CardContent>
        <DescriptionList size="sm">
          <DescriptionListItem>
            <DescriptionListTerm>Version</DescriptionListTerm>
            <DescriptionListDetails>0.3.0</DescriptionListDetails>
          </DescriptionListItem>
          <DescriptionListItem>
            <DescriptionListTerm>Size</DescriptionListTerm>
            <DescriptionListDetails>84.2 MB</DescriptionListDetails>
          </DescriptionListItem>
          <DescriptionListItem>
            <DescriptionListTerm>Released</DescriptionListTerm>
            <DescriptionListDetails>December 8, 2026</DescriptionListDetails>
          </DescriptionListItem>
        </DescriptionList>
      </CardContent>
    </Card>
  )
}
