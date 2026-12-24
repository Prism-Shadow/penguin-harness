// @vitest-environment jsdom
/**
 * What a settings page asks of the kit's parts, so that it needn't reach into them.
 *
 * - Given a select that wraps, its value is no longer held to one line; without, it is.
 * - Given actions that stay beside, they say so to the stylesheet; others don't.
 * - Given a table row where a dragged one would land, it says at which edge.
 * - Given the row in the hand, it follows by the distance it is told and keeps the caller's style.
 * - Given a filled toggle, its icon fills while it is pressed; an ordinary one keeps its outline.
 * - Given a legend in columns, no name is cut and none carries a title of the same words.
 */
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { Item, ItemActions } from "../src/components/item"
import { Select, SelectTrigger, SelectValue } from "../src/components/select"
import { Table, TableBody, TableCell, TableRow } from "../src/components/table"
import { Toggle } from "../src/components/toggle"
import { UsageBar, UsageBarLegend } from "../src/components/usage-bar"

function slot(element: React.ReactElement, name: string) {
  const host = document.createElement("div")
  host.innerHTML = renderToStaticMarkup(element)
  return host.querySelector<HTMLElement>(`[data-slot="${name}"]`)!
}

it("wraps a select's value only when asked", () => {
  const trigger = (wrap: boolean) =>
    slot(
      <Select>
        <SelectTrigger wrap={wrap}>
          <SelectValue placeholder="A mirror" />
        </SelectTrigger>
      </Select>,
      "select-trigger"
    ).className
  expect(trigger(true)).not.toMatch(/whitespace-nowrap|truncate/)
  expect(trigger(false)).toMatch(/whitespace-nowrap.*truncate/)
})

it("tells the stylesheet which actions stay beside the text", () => {
  const actions = (beside?: boolean) => slot(<Item><ItemActions beside={beside}>Change</ItemActions></Item>, "item-actions")
  expect(actions(true).dataset.beside).toBe("")
  expect(actions().dataset.beside).toBeUndefined()
})

it("marks the row's edge where a dragged row would land", () => {
  const row = (drop?: "before" | "after") =>
    slot(<Table><TableBody><TableRow drop={drop}><TableCell>1</TableCell></TableRow></TableBody></Table>, "table-row")
  expect(row("before").dataset.drop).toBe("before")
  expect(row("after").dataset.drop).toBe("after")
  expect(row().hasAttribute("data-drop")).toBe(false)
})

it("moves the row in the hand by what it is told", () => {
  const row = (dragBy?: number) =>
    slot(<Table><TableBody><TableRow dragBy={dragBy} style={{ height: 30 }}><TableCell>1</TableCell></TableRow></TableBody></Table>, "table-row")
  expect(row(-12).style.transform).toBe("translateY(-12px)")
  expect(row(0).hasAttribute("data-dragging")).toBe(true)
  expect(row(0).style.height).toBe("30px")
  expect(row().style.transform).toBe("")
  expect(row().hasAttribute("data-dragging")).toBe(false)
})

it("fills a pressed icon only when asked", () => {
  expect(slot(<Toggle filled aria-label="Pin" />, "toggle").className).toContain("fill-current")
  expect(slot(<Toggle aria-label="Pin" />, "toggle").className).not.toContain("fill-current")
})

it("cuts no name of a legend in columns", () => {
  const label = (columns: boolean) => {
    const item = slot(
      <UsageBar label="Storage" items={[{ key: "chats", label: "Chats and their files", value: 3 }]}>
        <UsageBarLegend columns={columns} />
      </UsageBar>,
      "usage-bar-legend-item"
    )
    return item.querySelector<HTMLElement>(".pk-usage-bar-legend-label")!
  }
  expect(label(true).className).not.toContain("truncate")
  expect(label(true).title).toBe("")
  expect(label(false).className).toContain("truncate")
  expect(label(false).title).toBe("Chats and their files")
})
