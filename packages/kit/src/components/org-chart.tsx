"use client"

import * as React from "react"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { GAP, ITEM_MIN, orgChartLayout, under, type OrgChartNode } from "../lib/org-chart-layout"

const at = (x: number, depth: number, to: number | null) =>
  ({ "--org-chart-x": x, "--org-chart-to": Math.abs(to ?? 0), gridRow: depth + 1 }) as React.CSSProperties
const side = (to: number | null) => (to === null ? undefined : to < 0 ? "before" : to > 0 ? "after" : "above")

/**
 * Who reports to whom: boxes joined by lines, the top one first. It always fits the width it is
 * given: levels that don't fit side by side hang under their box as a list, the deepest first, so
 * the page scrolls down and never sideways. Several tops stand beside each other, without lines.
 *
 * `children` draws a box, usually an `Item`; it is given the box's node.
 */
function OrgChart<T extends OrgChartNode>({
  nodes,
  children,
  className,
  style,
  ref,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  nodes: readonly T[]
  children: (node: T) => React.ReactNode
}) {
  const rootRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(rootRef, ref)
  const [room, setRoom] = React.useState(Infinity)
  React.useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const width = root.clientWidth
      // In steps of half a box, so a dragged edge rarely draws the chart anew.
      if (width > 0) setRoom(Math.max(1, Math.floor(((width / rem + GAP) / (ITEM_MIN + GAP)) * 2) / 2))
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
  }, [])
  const layout = React.useMemo(() => orgChartLayout(nodes, room), [nodes, room])

  const list = (items: readonly OrgChartNode[]) => (
    <ul role="list" data-slot="org-chart-list" className="pk-org-chart-list flex min-w-0 flex-col">
      {items.map((node) => (
        <li key={node.id} data-slot="org-chart-node" className="relative min-w-0">
          {children(node as T)}
          {under(node).length > 0 && list(under(node))}
        </li>
      ))}
    </ul>
  )
  const placeOf = new Map(layout.places.map((place) => [place.node, place]))
  // Lists in lists, as the tree is, though every box stands on the one grid (`contents`).
  const level = (items: readonly OrgChartNode[]) => (
    <ul role="list" className="contents">
      {items.map((node) => {
        const place = placeOf.get(node)!
        const below = under(node).filter((child) => placeOf.has(child))
        return (
          <li key={node.id} className="contents">
            <div
              data-slot="org-chart-node"
              data-line={side(place.to)}
              data-parent={below.length > 0 || (layout.lists.length > 0 && place.depth === 0) ? "" : undefined}
              className="pk-org-chart-place relative flex min-w-0 flex-col"
              style={at(place.x, place.depth, place.to)}
            >
              {children(node as T)}
              {place.list.length > 0 && list(place.list)}
            </div>
            {below.length > 0 && level(below)}
            {place.depth === 0 &&
              layout.lists.map(({ nodes: dealt, x, to }) => (
                <div
                  key={dealt[0]!.id}
                  data-line={side(to)}
                  className="pk-org-chart-place pk-org-chart-hung relative min-w-0"
                  style={at(x, 1, to)}
                >
                  {list(dealt)}
                </div>
              ))}
          </li>
        )
      })}
    </ul>
  )

  return (
    <div
      ref={composedRef}
      role="group"
      data-slot="org-chart"
      data-single={layout.width === 1 && layout.places.some((p) => p.list.length > 0) ? "" : undefined}
      className={cn("pk-org-chart min-w-0", className)}
      style={{ "--org-chart-width": layout.width, ...style } as React.CSSProperties}
      {...props}
    >
      <div className="pk-org-chart-grid grid">{level(nodes)}</div>
    </div>
  )
}

export { OrgChart, type OrgChartNode }
