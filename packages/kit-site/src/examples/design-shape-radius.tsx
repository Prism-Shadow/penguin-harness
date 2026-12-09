"use client"

import * as React from "react"
import { ArchiveIcon, CopyIcon, PencilIcon } from "lucide-react"

import { Badge, Card, CardAction, CardContent, CardHeader, CardTitle, Kbd, cn } from "@prismshadow/penguin-kit"

/** A token label. */
function Token({ children }: { children: React.ReactNode }) {
  return <code className="text-muted-foreground font-mono text-[11px] whitespace-nowrap">{children}</code>
}

/**
 * A label to the right of the part it names, with a leader line from the part's right edge.
 * `reach` is how far the line runs before the label; the labels line up at the menu's edge + 16px.
 */
function Callout({ children, reach, className = cn("top-1/2 -translate-y-1/2") }: { children: React.ReactNode; reach: string; className?: string }) {
  return (
    <span aria-hidden className={`absolute left-full flex items-center gap-1.5 ${className}`}>
      <span className={`border-muted-foreground/60 border-t border-dashed ${reach}`} />
      <Token>{children}</Token>
    </span>
  )
}

/** One nested stack: each surface inside a deeper one takes a smaller radius, labelled at the part. */
export function DesignShapeRadius() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Migrate the docs site</CardTitle>
        <CardAction>
          <Token>radius-xl</Token>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        <span className="flex items-center gap-2">
          <Badge variant="secondary">Running</Badge>
          <Token>full</Token>
        </span>
        <div className="bg-popover relative w-40 rounded-lg p-1 shadow-md ring-1 ring-foreground/10">
          <Callout reach="w-4" className="bottom-1 translate-y-1/2">
            radius-lg
          </Callout>
          <div className="bg-accent relative flex h-7 items-center gap-2 rounded-md px-2 text-sm [&_svg]:size-4">
            <ArchiveIcon aria-hidden />
            Archive
            <Callout reach="w-5">radius-md</Callout>
          </div>
          <div className="flex h-7 items-center gap-2 rounded-md px-2 text-sm [&_svg]:size-4">
            <PencilIcon aria-hidden />
            Rename
            <span className="relative ms-auto flex">
              <Kbd>F2</Kbd>
              <Callout reach="w-7">radius-sm</Callout>
            </span>
          </div>
          <div className="flex h-7 items-center gap-2 rounded-md px-2 text-sm [&_svg]:size-4">
            <CopyIcon aria-hidden />
            Duplicate
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
