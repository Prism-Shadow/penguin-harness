"use client"

import * as React from "react"
import { XIcon } from "lucide-react"

import {
  Button,
  SortableItem,
  SortableItemHandle,
  SortableItemLabel,
  SortableList,
  fadeOut,
} from "@prismshadow/penguin-kit"

import { uploadStory } from "../blocks/demo-data"

// The plan of the upload-test session: the fix goes up as a pull request once it passes every run.
const plan = [
  "Read the upload test",
  "Wait for the file input",
  `Run the test ${uploadStory.check.runs} times`,
  `Open pull request #${uploadStory.pr.number}`,
]

export function SortableListActions() {
  const [order, setOrder] = React.useState(plan)
  // A removed step fades out first; then it leaves and the steps below it glide up into its place
  // on spatial.default (FLIP), as the list's own moves do. Under reduced motion they close up at once.
  const list = React.useRef<HTMLDivElement>(null)
  const tops = React.useRef<Map<string, number> | null>(null)
  const rows = () => Array.from(list.current?.querySelectorAll<HTMLElement>("[data-slot=sortable-list] > [data-slot=sortable-item]") ?? [])
  const remove = (step: string) => {
    const row = rows().find((r) => r.dataset.sortableId === step)
    const leave = () => {
      tops.current = new Map(rows().map((r) => [r.dataset.sortableId!, r.offsetTop]))
      setOrder((o) => o.filter((s) => s !== step))
    }
    const fade = row && fadeOut(row)
    if (fade) fade.finished.then(leave, () => {})
    else leave()
  }
  React.useLayoutEffect(() => {
    const before = tops.current
    tops.current = null
    if (!before || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    for (const row of rows()) {
      const delta = (before.get(row.dataset.sortableId!) ?? row.offsetTop) - row.offsetTop
      if (!delta) continue
      row.style.transition = "none"
      row.style.setProperty("translate", `0 ${delta}px`)
      void row.offsetHeight
      row.style.setProperty("transition", "translate var(--duration-spring-spatial-default) var(--ease-spring-spatial-default)")
      row.style.translate = ""
      row.addEventListener("transitionend", () => (row.style.transition = ""), { once: true })
    }
  }, [order])
  return (
    <div ref={list} className="flex w-full max-w-sm flex-col gap-2">
      <SortableList value={order} onValueChange={setOrder} aria-label="Plan">
        {order.map((step, i) => (
          <SortableItem key={step} value={step}>
            <SortableItemHandle />
            <span className="text-muted-foreground w-4 text-xs tabular-nums">{i + 1}</span>
            <SortableItemLabel>{step}</SortableItemLabel>
            <Button variant="ghost" size="icon-xs" aria-label={`Remove ${step}`} onClick={() => remove(step)}>
              <XIcon />
            </Button>
          </SortableItem>
        ))}
      </SortableList>
    </div>
  )
}
