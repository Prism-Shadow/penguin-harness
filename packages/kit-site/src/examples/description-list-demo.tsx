import {
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit"

export function DescriptionListDemo() {
  return (
    <DescriptionList className="w-full max-w-md">
      <DescriptionListItem>
        <DescriptionListTerm>Model</DescriptionListTerm>
        <DescriptionListDetails>Opus 5.5</DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Machine</DescriptionListTerm>
        <DescriptionListDetails>build-box-02</DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Workspace</DescriptionListTerm>
        {/* A path breaks after a slash, never inside a name such as penguin-harness. */}
        <DescriptionListDetails className="font-mono text-xs">
          ~/Developer/
          <wbr />
          <span className="whitespace-nowrap">penguin-harness/</span>
          <wbr />
          packages/kit
        </DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Started</DescriptionListTerm>
        <DescriptionListDetails>Today at 09:41</DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Tokens</DescriptionListTerm>
        <DescriptionListDetails>48,210</DescriptionListDetails>
      </DescriptionListItem>
    </DescriptionList>
  )
}
