import type * as React from "react"

import { Card, CardContent, cn, Item } from "@prismshadow/penguin-kit"

/** A labelled region: the part's name in the code face, and how it behaves. */
function Region({
  part,
  note,
  variant = "muted",
  className,
  children,
}: {
  part: string
  note?: string
  variant?: "muted" | "outline"
  className?: string
  children?: React.ReactNode
}) {
  return (
    <Item variant={variant} size="xs" className={cn("flex-col items-stretch", className)}>
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <code className="font-mono">{part}</code>
        {note && <span className="text-muted-foreground">{note}</span>}
      </div>
      {children}
    </Item>
  )
}

export function AnatomySidebar() {
  return (
    <Card size="sm" className="w-full max-w-64">
      <CardContent className="flex flex-col gap-2">
        <code className="px-1 font-mono text-xs">Sidebar</code>
        <Region part="SidebarHeader" note="Sticky" />
        <Region part="SidebarContent" note="Scrolls" variant="outline" className="min-h-56">
          <Region part="SidebarGroup" className="min-h-16" />
          <Region part="SidebarGroup" className="min-h-16" />
        </Region>
        <Region part="SidebarFooter" note="Sticky" />
      </CardContent>
    </Card>
  )
}
