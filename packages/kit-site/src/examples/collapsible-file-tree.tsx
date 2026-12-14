import { ChevronRightIcon, FileIcon, FolderIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"
import { Card, CardContent, CardHeader } from "@prismshadow/penguin-kit"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@prismshadow/penguin-kit"
import { Tabs, TabsList, TabsTrigger } from "@prismshadow/penguin-kit"

type FileTreeItem = { name: string } | { name: string; items: FileTreeItem[] }

export function CollapsibleFileTree() {
  const fileTree: FileTreeItem[] = [
    {
      name: "src",
      items: [
        {
          name: "components",
          items: [
            { name: "attachment.tsx" },
            { name: "breadcrumb.tsx" },
            { name: "collapsible.tsx" },
            { name: "dock.tsx" },
            { name: "field.tsx" },
            { name: "sidebar.tsx" },
          ],
        },
        {
          name: "hooks",
          items: [
            { name: "use-highlighted-code.ts" },
            { name: "use-mobile.ts" },
            { name: "use-theme.ts" },
          ],
        },
        {
          name: "lib",
          items: [{ name: "duration.ts" }, { name: "text.tsx" }, { name: "utils.ts" }],
        },
        {
          name: "styles",
          items: [{ name: "base.css" }, { name: "tokens.css" }],
        },
        { name: "index.ts" },
      ],
    },
    {
      name: "test",
      items: [{ name: "app-shell.test.tsx" }, { name: "dialog-focus.test.tsx" }, { name: "field.test.tsx" }],
    },
    { name: "AGENTS.md" },
    { name: "DESIGN.md" },
    { name: "package.json" },
    { name: "README.md" },
    { name: "tsconfig.json" },
  ]

  const renderItem = (fileItem: FileTreeItem) => {
    if ("items" in fileItem) {
      return (
        <Collapsible key={fileItem.name}>
          <CollapsibleTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className="group w-full justify-start gap-2 transition-none hover:bg-accent hover:text-accent-foreground"
              />
            }
          >
            <ChevronRightIcon className="motion-chevron group-data-panel-open:rotate-90" />
            <FolderIcon />
            {fileItem.name}
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-1 ml-5 style-lyra:ml-4">
            <div className="flex flex-col gap-1">
              {fileItem.items.map((child) => renderItem(child))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )
    }
    return (
      <Button
        key={fileItem.name}
        variant="link"
        size="sm"
        className="w-full justify-start gap-2 text-foreground"
      >
        {/* An empty chevron slot, so file icons sit under folder icons. */}
        <span aria-hidden className="size-3.5 shrink-0" />
        <FileIcon />
        <span>{fileItem.name}</span>
      </Button>
    )
  }

  return (
    <Card className="mx-auto w-full max-w-[16rem] gap-2" size="sm">
      <CardHeader>
        <Tabs defaultValue="explorer">
          <TabsList className="w-full">
            <TabsTrigger value="explorer">Explorer</TabsTrigger>
            <TabsTrigger value="outline">Outline</TabsTrigger>
          </TabsList>
        </Tabs>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-1">
          {fileTree.map((item) => renderItem(item))}
        </div>
      </CardContent>
    </Card>
  )
}
