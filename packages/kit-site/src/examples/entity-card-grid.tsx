import { BookOpenIcon, GlobeIcon, NotebookPenIcon, TerminalIcon } from "lucide-react"

import {
  Badge,
  Button,
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardDescription,
  EntityCardFooter,
  EntityCardMedia,
  EntityCardTitle,
} from "@prismshadow/penguin-kit"

import { plugins as catalog } from "../blocks/demo-data"

const plugins = [
  { name: "Web search", description: "Searches the web and cites its sources.", icon: GlobeIcon, tags: ["Search"], installed: catalog.webSearch.installed },
  { name: "Notes", description: "Reads and writes notes in your vault.", icon: NotebookPenIcon, tags: ["Files", "Writing"], installed: catalog.notes.installed },
  { name: "Shell", description: "Runs commands on the session’s machine, with approval.", icon: TerminalIcon, tags: ["Tools"], installed: catalog.shell.installed },
  { name: "Docs", description: "Answers from your team’s handbook.", icon: BookOpenIcon, tags: ["Search"], installed: catalog.docs.installed },
]

export function EntityCardGrid() {
  return (
    <div className="grid w-full grid-cols-1 gap-3 @xl:grid-cols-2 sm:grid-cols-2">
      {plugins.map((plugin) => (
        <EntityCard key={plugin.name}>
          <EntityCardMedia>
            <plugin.icon />
          </EntityCardMedia>
          <EntityCardContent>
            <EntityCardTitle render={<button type="button" />}>{plugin.name}</EntityCardTitle>
            <EntityCardDescription>{plugin.description}</EntityCardDescription>
            <EntityCardFooter>
              {plugin.tags.map((tag) => (
                <Badge key={tag} variant="secondary">
                  {tag}
                </Badge>
              ))}
            </EntityCardFooter>
          </EntityCardContent>
          <EntityCardActions>
            <Button variant={plugin.installed ? "ghost" : "outline"} size="sm">
              {plugin.installed ? "Remove" : "Install"}
            </Button>
          </EntityCardActions>
        </EntityCard>
      ))}
    </div>
  )
}
