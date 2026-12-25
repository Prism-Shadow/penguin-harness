// @vitest-environment jsdom
/**
 * Board: columns of flat cards.
 *
 * - An empty column has no ground and keeps to its title's width; it gets one while a card may be
 *   dropped on it, and then stands as tall as the board.
 * - A card is a button that does not submit a form, or whatever `render` makes of it.
 * - Only an urgent fact is coloured.
 */
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { BoardCard, BoardCardFact, BoardColumn } from "../src/components/board"

const el = (node: React.ReactElement) => {
  document.body.innerHTML = renderToStaticMarkup(node)
  return document.body.firstElementChild!
}

describe("BoardColumn", () => {
  it("has a ground when it holds cards, or while it can take one", () => {
    expect(el(<BoardColumn />).className).toContain("bg-surface")
    expect(el(<BoardColumn empty />).className).not.toContain("bg-surface")
    expect(el(<BoardColumn empty />).className).toContain("flex-none")
    const can = el(<BoardColumn empty drop="can" />)
    expect(can.className).toContain("bg-surface")
    expect(can.className).toContain("h-full")
  })

  it("tells the column under the pointer from the others", () => {
    const over = el(<BoardColumn drop="over" />)
    expect(over.getAttribute("data-drop")).toBe("over")
    expect(over.className).toContain("bg-accent")
    expect(over.className).not.toContain("bg-surface")
  })
})

describe("BoardCard", () => {
  it("is a button that submits nothing", () => {
    expect(el(<BoardCard>Notes</BoardCard>).outerHTML).toMatch(/^<button [^>]*type="button"/)
    expect(el(<BoardCard render={<a href="#notes" />}>Notes</BoardCard>).getAttribute("type")).toBeNull()
  })

  it("colours only the urgent fact", () => {
    expect(el(<BoardCardFact>P2</BoardCardFact>).className).not.toContain("destructive")
    expect(el(<BoardCardFact urgent>P0</BoardCardFact>).className).toContain("text-destructive")
  })
})
