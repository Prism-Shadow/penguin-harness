"use client"

import * as React from "react"
import { ChevronsUpDownIcon } from "lucide-react"

import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit"

export default function CollapsibleDemo() {
  const [isOpen, setIsOpen] = React.useState(false)

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={setIsOpen}
      className="flex w-full max-w-sm flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-sm font-semibold">Draft release notes for 0.3</h3>
        <CollapsibleTrigger
          render={<Button variant="ghost" size="icon-sm" />}
        >
          <ChevronsUpDownIcon />
          <span className="sr-only">Chat details</span>
        </CollapsibleTrigger>
      </div>
      <DescriptionList>
        <DescriptionListItem>
          <DescriptionListTerm>Status</DescriptionListTerm>
          <DescriptionListDetails>Finished</DescriptionListDetails>
        </DescriptionListItem>
      </DescriptionList>
      <CollapsibleContent>
        <DescriptionList>
          <DescriptionListItem>
            <DescriptionListTerm>Model</DescriptionListTerm>
            <DescriptionListDetails>Claude Haiku 5.5</DescriptionListDetails>
          </DescriptionListItem>
          <DescriptionListItem>
            <DescriptionListTerm>Machine</DescriptionListTerm>
            <DescriptionListDetails>This machine</DescriptionListDetails>
          </DescriptionListItem>
          <DescriptionListItem>
            <DescriptionListTerm>Cost</DescriptionListTerm>
            <DescriptionListDetails>$0.05</DescriptionListDetails>
          </DescriptionListItem>
        </DescriptionList>
      </CollapsibleContent>
    </Collapsible>
  )
}
