"use client"

import { EllipsisIcon } from "lucide-react"

import {
  Button,
  InsetGroup,
  InsetGroupAction,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupHeader,
  InsetGroupLabel,
  Item,
  ItemContent,
  ItemTitle,
} from "@prismshadow/penguin-kit"

export function InsetGroupActions() {
  return (
    <InsetGroup className="w-full max-w-lg">
      <InsetGroupHeader>
        <div>
          <InsetGroupLabel>Release bot</InsetGroupLabel>
          <InsetGroupDescription>Runs every weekday at 9:00</InsetGroupDescription>
        </div>
        <InsetGroupAction>
          <Button size="sm" variant="outline">
            Run now
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="More actions">
            <EllipsisIcon />
          </Button>
        </InsetGroupAction>
      </InsetGroupHeader>
      <InsetGroupContent>
        {["Draft the notes", "Check the links"].map((step) => (
          <Item key={step}>
            <ItemContent>
              <ItemTitle>{step}</ItemTitle>
            </ItemContent>
          </Item>
        ))}
      </InsetGroupContent>
    </InsetGroup>
  )
}
