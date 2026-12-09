"use client"

import * as React from "react"
import { ArchiveIcon, CopyIcon, PencilIcon } from "lucide-react"

import { Badge, Card, CardAction, CardContent, CardHeader, CardTitle, Kbd } from "@prismshadow/penguin-kit"

/** A token label, set right beside the part it names. */
function Token({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <code className={`text-muted-foreground font-mono text-[11px] whitespace-nowrap ${className}`}>{children}</code>
}

/** One nested stack: each surface inside a deeper one takes a smaller radius, labelled beside the part. */
export function DesignShapeRadius() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Migrate the docs site</CardTitle>
        <CardAction>
          <Token>radius-xl</Token>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4 pb-4">
        <span className="flex items-center gap-2">
          <Badge variant="secondary">Running</Badge>
          <Token>full</Token>
        </span>
        <div className="relative mb-5">
          <div className="bg-popover w-52 rounded-lg p-1 shadow-md ring-1 ring-foreground/10">
            <div className="bg-accent flex h-7 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap [&_svg]:size-4">
              <ArchiveIcon aria-hidden />
              Archive
              <Token className="ms-auto">radius-md</Token>
            </div>
            <div className="flex h-7 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap [&_svg]:size-4">
              <PencilIcon aria-hidden />
              Rename
              <span className="ms-auto flex items-center gap-1.5">
                <Token>radius-sm</Token>
                <Kbd>F2</Kbd>
              </span>
            </div>
            <div className="flex h-7 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap [&_svg]:size-4">
              <CopyIcon aria-hidden />
              Duplicate
            </div>
          </div>
          {/* Just under the menu's bottom-right corner, the corner it measures. */}
          <Token className="absolute top-full right-0 mt-1">radius-lg</Token>
        </div>
      </CardContent>
    </Card>
  )
}
