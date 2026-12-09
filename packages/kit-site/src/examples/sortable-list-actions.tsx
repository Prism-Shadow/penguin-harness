"use client"

import * as React from "react"
import { XIcon } from "lucide-react"

import {
  Button,
  SortableItem,
  SortableItemHandle,
  SortableItemLabel,
  SortableList,
} from "@prismshadow/penguin-kit"

export function SortableListActions() {
  const [order, setOrder] = React.useState(["Read the issue", "Write a failing test", "Fix the bug", "Open a pull request"])
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <SortableList value={order} onValueChange={setOrder} aria-label="Plan">
        {order.map((step, i) => (
          <SortableItem key={step} value={step}>
            <SortableItemHandle />
            <span className="text-muted-foreground w-4 text-xs tabular-nums">{i + 1}</span>
            <SortableItemLabel>{step}</SortableItemLabel>
            <Button variant="ghost" size="icon-xs" aria-label={`Remove ${step}`} onClick={() => setOrder((o) => o.filter((s) => s !== step))}>
              <XIcon />
            </Button>
          </SortableItem>
        ))}
      </SortableList>
    </div>
  )
}
