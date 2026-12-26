import { ChevronRightIcon, FolderIcon } from "lucide-react"

import { GlideHighlight, Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle, Truncate } from "@prismshadow/penguin-kit"

import { projectPath, projects as names } from "../blocks/demo-data"

// The three projects from the shared demo data, where they live on this machine.
const projects = names.map((name) => ({ name, path: projectPath(name) }))

export default function GlideHighlightDemo() {
  return (
    <GlideHighlight render={<ItemGroup />} restSelector="[aria-current=page]" className="w-full max-w-sm">
      {projects.map((p, i) => (
        <Item key={p.name} size="sm" render={<a href="#" aria-current={i === 1 ? "page" : undefined} />}>
          <ItemMedia variant="icon">
            <FolderIcon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>{p.name}</ItemTitle>
            <ItemDescription className="font-mono">
              <Truncate position="middle">{p.path}</Truncate>
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <ChevronRightIcon className="text-muted-foreground size-4" />
          </ItemActions>
        </Item>
      ))}
    </GlideHighlight>
  )
}
