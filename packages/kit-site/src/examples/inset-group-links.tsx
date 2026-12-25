import { MapIcon, NotebookPenIcon } from "lucide-react"

import {
  Button,
  InsetGroup,
  InsetGroupContent,
  InsetGroupHeader,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

const updates = [
  { icon: MapIcon, name: "Map maker", line: "Turns a list of addresses into a map." },
  { icon: NotebookPenIcon, name: "Meeting notes", line: "Writes notes with times from a recording." },
]

export function InsetGroupLinks() {
  return (
    <InsetGroup className="w-full max-w-lg">
      <InsetGroupHeader>
        <InsetGroupLabel>Updates</InsetGroupLabel>
        <Button size="sm" variant="outline">
          Update all
        </Button>
      </InsetGroupHeader>
      <InsetGroupContent>
        {updates.map(({ icon: Icon, name, line }) => (
          <Item key={name}>
            <ItemMedia variant="icon">
              <Icon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle render={<button type="button" />}>{name}</ItemTitle>
              <ItemDescription>{line}</ItemDescription>
            </ItemContent>
            <ItemActions compact>
              <Button size="sm" variant="outline" aria-label={`Update ${name}`}>
                Update
              </Button>
            </ItemActions>
          </Item>
        ))}
      </InsetGroupContent>
    </InsetGroup>
  )
}
