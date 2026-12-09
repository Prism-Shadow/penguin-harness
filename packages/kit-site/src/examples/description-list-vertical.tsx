import {
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit"

export function DescriptionListVertical() {
  return (
    <DescriptionList orientation="vertical" className="w-full max-w-xs">
      <DescriptionListItem>
        <DescriptionListTerm>Commit</DescriptionListTerm>
        <DescriptionListDetails className="font-mono text-xs">
          7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b47f3a9c2b
        </DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Author</DescriptionListTerm>
        <DescriptionListDetails>Mia Chen</DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Message</DescriptionListTerm>
        <DescriptionListDetails>
          Keep the composer's draft when switching sessions
        </DescriptionListDetails>
      </DescriptionListItem>
    </DescriptionList>
  )
}
