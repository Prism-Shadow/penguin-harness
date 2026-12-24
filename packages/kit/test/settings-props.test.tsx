// @vitest-environment jsdom
/**
 * What a settings page asks of the kit's parts, so that it needn't reach into them.
 *
 * - Given a select that wraps, its value is no longer held to one line; without, it is.
 * - Given actions that stay beside, they say so to the stylesheet; others don't.
 * - Given a table row where a dragged one would land, it says at which edge.
 * - Given a filled toggle, its icon fills while it is pressed; an ordinary one keeps its outline.
 */
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { Item, ItemActions } from "../src/components/item"
import { Select, SelectTrigger, SelectValue } from "../src/components/select"
import { Table, TableBody, TableCell, TableRow } from "../src/components/table"
import { Toggle } from "../src/components/toggle"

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

it("fills a pressed icon only when asked", () => {
  expect(slot(<Toggle filled aria-label="Pin" />, "toggle").className).toContain("fill-current")
  expect(slot(<Toggle aria-label="Pin" />, "toggle").className).not.toContain("fill-current")
})

it("keeps the drop line at the foot of the last row, which has no rule of its own", () => {
  const css = readFileSync(`${import.meta.dirname}/../src/styles/style-penguin.css`, "utf8")
  expect(css).toContain("[&_tr:last-child:not([data-drop])>:where(td,th)]:shadow-[inset_0_-1px_0_transparent]")
})
