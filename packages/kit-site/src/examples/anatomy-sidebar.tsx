import type * as React from "react"

import { cn } from "@prismshadow/penguin-kit"

/** A labelled region: the part's name in the code face, and how it behaves. */
function Region({
  part,
  note,
  className,
  children,
}: {
  part: string
  note?: string
  className?: string
  children?: React.ReactNode
}) {
  return (
    <div className={cn("flex flex-col gap-2 rounded-lg border p-2.5", className)}>
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <code className="font-mono text-foreground">{part}</code>
        {note && <span className="text-muted-foreground">{note}</span>}
      </div>
      {children}
    </div>
  )
}

export function AnatomySidebar() {
  return (
    <div className="flex w-full max-w-64 flex-col gap-2 rounded-xl border bg-background p-2">
      <div className="px-1 text-xs">
        <code className="font-mono text-foreground">Sidebar</code>
      </div>
      <Region part="SidebarHeader" note="Sticky" className="bg-muted/60" />
      <Region part="SidebarContent" note="Scrolls" className="min-h-56 bg-muted/30">
        <Region part="SidebarGroup" className="min-h-16 border-dashed bg-background" />
        <Region part="SidebarGroup" className="min-h-16 border-dashed bg-background" />
      </Region>
      <Region part="SidebarFooter" note="Sticky" className="bg-muted/60" />
    </div>
  )
}
