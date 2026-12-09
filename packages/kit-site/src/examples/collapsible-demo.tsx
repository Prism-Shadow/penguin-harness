"use client"

import * as React from "react"
import { ChevronsUpDownIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@prismshadow/penguin-kit"

export default function CollapsibleDemo() {
  const [isOpen, setIsOpen] = React.useState(false)

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={setIsOpen}
      className="flex w-[350px] flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-4 px-4">
        <h3 className="text-sm font-semibold">Fix the flaky upload test</h3>
        <CollapsibleTrigger
          render={<Button variant="ghost" size="icon" className="size-8" />}
        >
          <ChevronsUpDownIcon />
          <span className="sr-only">Session details</span>
        </CollapsibleTrigger>
      </div>
      <div className="flex items-center justify-between rounded-md border px-4 py-2 text-sm">
        <span className="text-muted-foreground">Status</span>
        <span className="font-medium">Finished</span>
      </div>
      <CollapsibleContent className="flex flex-col gap-2">
        <div className="flex items-center justify-between rounded-md border px-4 py-2 text-sm">
          <span className="text-muted-foreground">Model</span>
          <span className="font-medium">Claude Sonnet 5.5</span>
        </div>
        <div className="flex items-center justify-between rounded-md border px-4 py-2 text-sm">
          <span className="text-muted-foreground">Machine</span>
          <span className="font-medium">build-box-02</span>
        </div>
        <div className="flex items-center justify-between rounded-md border px-4 py-2 text-sm">
          <span className="text-muted-foreground">Cost</span>
          <span className="font-medium tabular-nums">$0.84</span>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
