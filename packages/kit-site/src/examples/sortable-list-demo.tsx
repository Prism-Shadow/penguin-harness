"use client"

import * as React from "react"

import { SortableItem, SortableItemHandle, SortableItemLabel, SortableList } from "@prismshadow/penguin-kit"

import { models as catalog } from "../blocks/demo-data"

const models: Record<string, string> = {
  opus: catalog.opus.name,
  sonnet: catalog.sonnet.name,
  haiku: catalog.haiku.name,
  local: "Local model on this Mac",
}

export function SortableListDemo() {
  const [order, setOrder] = React.useState(Object.keys(models))
  return (
    <SortableList value={order} onValueChange={setOrder} aria-label="Fallback order" className="w-full max-w-xs">
      {order.map((id) => (
        <SortableItem key={id} value={id}>
          <SortableItemHandle />
          <SortableItemLabel>{models[id]}</SortableItemLabel>
        </SortableItem>
      ))}
    </SortableList>
  )
}
