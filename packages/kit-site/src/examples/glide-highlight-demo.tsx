import { ChevronRightIcon, FolderIcon } from "lucide-react"

import { GlideHighlight, Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@prismshadow/penguin-kit"

const projects = [
  { name: "penguin-harness", path: "~/Developer/penguin-harness" },
  { name: "northwind-api", path: "~/work/northwind-api" },
  { name: "docs-site", path: "~/Developer/docs-site" },
  { name: "infra", path: "~/work/infra" },
]

export default function GlideHighlightDemo() {
  return (
    <GlideHighlight render={<ItemGroup />} className="w-full max-w-sm">
      {projects.map((p) => (
        <Item key={p.name} size="sm" render={<a href="#" />}>
          <ItemMedia variant="icon">
            <FolderIcon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>{p.name}</ItemTitle>
            <ItemDescription>{p.path}</ItemDescription>
          </ItemContent>
          <ItemActions>
            <ChevronRightIcon className="text-muted-foreground size-4" />
          </ItemActions>
        </Item>
      ))}
    </GlideHighlight>
  )
}
