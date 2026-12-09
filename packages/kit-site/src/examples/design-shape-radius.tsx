"use client"

import * as React from "react"
import { ArchiveIcon, PencilIcon } from "lucide-react"

import { Badge, Card, CardAction, CardContent, CardHeader, CardTitle, Kbd } from "@prismshadow/penguin-kit"

/** A token label beside the surface it names. */
function Token({ children }: { children: React.ReactNode }) {
  return <code className="text-muted-foreground w-fit font-mono text-[11px] whitespace-nowrap">{children}</code>
}

/** One nested stack: each surface inside a deeper one takes a smaller radius, labelled with its token. */
export function DesignShapeRadius() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Migrate the docs site</CardTitle>
        <CardAction>
          <Token>radius-xl</Token>
        </CardAction>
      </CardHeader>
      <CardContent className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3">
        <Badge variant="secondary" className="w-fit">
          Running
        </Badge>
        <Token>full</Token>
        <div className="bg-popover rounded-lg p-1 shadow-md ring-1 ring-foreground/10">
          <div className="bg-accent flex h-7 items-center gap-2 rounded-md px-2 text-sm [&_svg]:size-4">
            <ArchiveIcon aria-hidden />
            Archive
            <Kbd className="ms-auto">⌘E</Kbd>
          </div>
          <div className="flex h-7 items-center gap-2 rounded-md px-2 text-sm [&_svg]:size-4">
            <PencilIcon aria-hidden />
            Rename
            <Kbd className="ms-auto">F2</Kbd>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Token>radius-lg menu</Token>
          <Token>radius-md item</Token>
          <Token>radius-sm key</Token>
        </div>
      </CardContent>
    </Card>
  )
}
