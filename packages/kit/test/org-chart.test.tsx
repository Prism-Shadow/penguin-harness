// @vitest-environment jsdom
/**
 * The org chart's shape for a width, and what it draws.
 *
 * - A box stands over the middle of its reports, and parts stand as near as every level allows.
 * - Whatever the room, the chart is no wider than it: the deepest level turns into lists first,
 *   whole levels at a time; then a single top's reports are dealt into lists side by side.
 * - Everybody is drawn once, a manager before their reports.
 */
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it } from "vitest"
import { OrgChart, type OrgChartNode } from "../src/components/org-chart"
import { orgChartLayout } from "../src/lib/org-chart-layout"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const of = (id: string, ...children: OrgChartNode[]): OrgChartNode => ({ id, children })
const team = [of("ceo", of("tide", of("lamp"), of("rope")), of("chart"), of("press"))]
const fleet = [
  of("top", ...["a", "b", "c", "d"].map((d) => of(d, ...[1, 2, 3, 4, 5].map((i) => of(`${d}${i}`, ...(i === 1 ? [of(`${d}x`)] : [])))))),
]
const flat = [of("top", ...Array.from({ length: 24 }, (_, i) => of(`p${i}`)))]
const lone = [of("x"), of("y", of("z")), of("w")]
const ids = (nodes: readonly OrgChartNode[]): string[] => nodes.flatMap((n) => [n.id, ...ids(n.children ?? [])])

it("puts a box over the middle of its reports, and cousins side by side", () => {
  const { places, width } = orgChartLayout(team, Infinity)
  const x = Object.fromEntries(places.map((p) => [p.node.id, p.x]))
  expect(x).toEqual({ ceo: 1.5, tide: 0.5, lamp: 0, rope: 1, chart: 1.5, press: 2.5 })
  expect(width).toBe(3.5)
})

it("turns the deepest level into lists first", () => {
  const { places, width } = orgChartLayout(team, 3)
  expect(width).toBe(3)
  expect(places.map((p) => [p.node.id, p.list.map((n) => n.id)])).toEqual([
    ["ceo", []],
    ["tide", ["lamp", "rope"]],
    ["chart", []],
    ["press", []],
  ])
})

it.each([
  ["a team", team],
  ["29 people on four levels", fleet],
  ["24 people under one", flat],
  ["several tops", lone],
])("fits any room with everybody in it: %s", (_name, nodes) => {
  for (const room of [Infinity, 30, 8, 4.5, 4, 3, 2.5, 2, 1]) {
    const { places, lists, width } = orgChartLayout(nodes, room)
    expect(width).toBeLessThanOrEqual(Math.max(1, room))
    const shown = [...places.flatMap((p) => [p.node.id, ...ids(p.list)]), ...lists.flatMap((l) => ids(l.nodes))]
    expect(shown.sort()).toEqual(ids(nodes).sort())
    for (const a of places) {
      for (const b of places) {
        if (a !== b && a.depth === b.depth) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(1)
      }
    }
  }
})

it("gives a chart with deep lists wider boxes, so the last ones keep room for their text", () => {
  // Three plain boxes fit, but not three with a list in a list.
  expect(orgChartLayout(fleet, 3).lists).toHaveLength(2)
  expect(orgChartLayout(flat, 3).lists).toHaveLength(3)
})

it("draws everybody once, in lists as the tree is", async () => {
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  await act(async () => root.render(<OrgChart nodes={team}>{(node) => <button>{node.id}</button>}</OrgChart>))
  expect([...host.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["ceo", "tide", "lamp", "rope", "chart", "press"])
  const lamp = [...host.querySelectorAll("li")].find((li) => li.querySelector("button")!.textContent === "lamp")!
  expect(lamp.parentElement!.closest("li")!.querySelector("button")!.textContent).toBe("tide")
  await act(async () => root.unmount())
  host.remove()
})
