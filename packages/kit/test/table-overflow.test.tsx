// @vitest-environment jsdom
/**
 * A table too wide for its box scrolls in it (table.tsx, lib/scroll.ts). Its long cells then stay on
 * one line, which makes it wider than it has to be, so it must not answer for itself whether it fits.
 *
 * - One width of the box has one look of the table, from whichever side it was reached.
 * - A table whose content got narrower is looked at again; one that still does not fit scrolls on.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Table, TableBody, TableCell, TableRow } from "../src"

/** The table's least width with its cells wrapped, and with them on one line. */
const now = { box: 768, wrapped: 640, line: 860 }
let looks: (() => void)[] = []
let root: Root
let host: HTMLElement

const box = () => host.querySelector<HTMLElement>('[data-slot="table-container"]')!
const at = (width: number) => {
  now.box = width
  // The table that got wider or narrower by it is heard of as well.
  for (let i = 0; i < 2; i += 1) for (const look of looks) look()
  return box().getAttribute("data-overflow")
}

beforeEach(() => {
  looks = []
  Object.assign(now, { box: 768, wrapped: 640, line: 860 })
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(look: () => void) {
        looks.push(look)
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => now.box)
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
    const line = this.getAttribute("data-overflow")?.includes("x")
    return Math.max(now.box, line ? now.line : now.wrapped)
  })
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  act(() =>
    root.render(
      <Table>
        <TableBody>
          <TableRow>
            <TableCell data-cell="prose" data-cell-line="">
              A note of one sentence, too long for a short cell.
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    )
  )
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("wraps its cells again once the box has the room for that", () => {
  expect(at(768)).toBe("none")
  const seen = new Map<number, string | null>()
  const visit = (width: number) => {
    const look = at(width)
    expect(look, `${width} px`).toBe(width < 639 ? "x" : "none")
    expect(look, `another way to ${width} px`).toBe(seen.get(width) ?? look)
    seen.set(width, look)
  }
  for (let width = 900; width >= 300; width -= 4) visit(width)
  for (let width = 300; width <= 900; width += 4) visit(width)
  for (const width of [900, 390, 900, 640, 390, 640]) visit(width)
})

it("looks again when its content got narrower, and only then", () => {
  expect(at(600)).toBe("x")
  now.line = 1200
  now.wrapped = 700
  expect(at(600)).toBe("x")
  expect(at(660), "more was written, and it needs that much more").toBe("x")
  expect(at(704)).toBe("none")
  expect(at(600)).toBe("x")
  now.line = 800
  now.wrapped = 580
  expect(at(600), "smaller text").toBe("none")
})

it("lets a cell that people fill wrap, and leaves the others on one line", () => {
  act(() =>
    root.render(
      <Table>
        <TableBody>
          <TableRow>
            <TableCell wrap>ErgonomicMeshOfficeChairWithHeadrest</TableCell>
            <TableCell>$98,765.43</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    ),
  )
  const [name, amount] = host.querySelectorAll('[data-slot="table-cell"]')
  expect(name?.classList).toContain("wrap-anywhere")
  expect(name?.classList).toContain("whitespace-normal")
  expect(name?.hasAttribute("wrap")).toBe(false)
  expect(amount?.classList).not.toContain("wrap-anywhere")
})
