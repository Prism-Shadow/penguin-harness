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

import { uploadStory } from "../blocks/demo-data"

// The plan of the upload-test session: the fix goes up as a pull request once it passes every run.
const plan = [
  "Read the upload test",
  "Wait for the file input before upload",
  `Run the test ${uploadStory.check.runs} times`,
  `Open pull request #${uploadStory.pr.number}`,
]

export function SortableListActions() {
  const [order, setOrder] = React.useState(plan)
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
