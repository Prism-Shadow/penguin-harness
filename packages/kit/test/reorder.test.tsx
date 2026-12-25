// @vitest-environment jsdom
/**
 * A list put in order by hand (lib/reorder.ts).
 *
 * Given a list of rows,
 * When one is dragged past the middle of others and let go,
 * Then the others make room meanwhile, the caller is told what it now stands beside, and no row
 *   carries a move of the drag any more as the new order goes in;
 * and one let go where it was, or beside the list, changes nothing;
 * and in a list of groups only the headings show while one is in the hand, and all of it after;
 * and outside the list something else can take it, a list of one row included.
 */
import { act, useLayoutEffect, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { useReorder, type ReorderOptions } from "../src"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root
let host: HTMLElement
const told = vi.fn()
const measured = vi.fn()
const rows = () => [...host.querySelectorAll<HTMLElement>("li")]
const order = () => rows().map((row) => row.id).join("")
const moves = () => rows().map((row) => row.style.translate)

function Row({ id }: { id: string }) {
  // As a list that glides reads its rows once they stand in their new order.
  useLayoutEffect(() => measured(moves()))
  return <li id={id}>{id}</li>
}
function List({ ids = ["a", "b", "c"], elsewhere }: { ids?: string[]; elsewhere?: ReorderOptions["elsewhere"] }) {
  const [shown, setShown] = useState(ids)
  const { props } = useReorder({
    itemAt: (target) => target.closest("li"),
    among: rows,
    onReorder: ({ item, beside, after }) => {
      told(item.id, beside.id, after)
      const next = shown.filter((id) => id !== item.id)
      next.splice(next.indexOf(beside.id) + (after ? 1 : 0), 0, item.id)
      setShown(next)
    },
    ...(elsewhere && { elsewhere }),
  })
  return (
    <ul {...props}>
      {shown.map((id) => (
        <Row key={id} id={id} />
      ))}
    </ul>
  )
}

const fire = (on: EventTarget, type: string, x: number, y: number) =>
  act(() => {
    const buttons = type === "pointerup" ? 0 : 1
    on.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: "mouse", buttons, clientX: x, clientY: y })
    )
  })
/** Drags a row, each 20 px high, from its middle to a point. */
const drag = (id: string, x: number, y: number) => {
  const at = order().indexOf(id) * 20 + 10
  fire(document.getElementById(id)!, "pointerdown", 50, at)
  fire(window, "pointermove", x, y)
}

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  // jsdom has no media queries: every one answers yes, so nothing here glides.
  window.matchMedia ??= () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList
})
beforeEach(() => {
  document.elementsFromPoint = () => [document.body]
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.tagName !== "LI") return new DOMRect(0, 0, 100, 60)
    return new DOMRect(0, rows().indexOf(this) * 20, 100, 20)
  })
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  told.mockClear()
  measured.mockClear()
})

it.each([
  ["down", "a", 55, "bca", ["c", true]],
  ["one down", "a", 31, "bac", ["b", true]],
  ["to the top", "c", 5, "cab", ["a", false]],
])("puts a row further %s", (_, id, y, after, beside) => {
  act(() => root.render(<List />))
  drag(id, 50, y)
  expect(moves().some((move) => move !== "" && move !== "0px")).toBe(true)
  measured.mockClear()
  fire(window, "pointerup", 50, y)
  expect(told).toHaveBeenCalledExactlyOnceWith(id, ...beside)
  expect(order()).toBe(after)
  expect(measured).toHaveBeenLastCalledWith(["", "", ""])
  expect(document.querySelector("[data-lifted], .pk-drag-picture")).toBeNull()
})

it.each([
  ["where it was", 50, 16],
  ["beside the list", 300, 55],
])("changes nothing for a row let go %s", (_, x, y) => {
  act(() => root.render(<List />))
  drag("a", x, y)
  fire(window, "pointerup", x, y)
  expect(told).not.toHaveBeenCalled()
  expect(order()).toBe("abc")
})

it("gives a row let go outside to what takes it there", () => {
  const elsewhere = { onMove: vi.fn(() => true), onDrop: vi.fn(), onEnd: vi.fn() }
  act(() => root.render(<List ids={["a"]} elsewhere={elsewhere} />))
  drag("a", 300, 55)
  expect(elsewhere.onMove).toHaveBeenCalledWith(expect.objectContaining({ x: 300, y: 55, target: document.body }))
  // It has left its column.
  expect(document.querySelector<HTMLElement>(".pk-drag-picture")!.style.translate).toBe("250px 45px")
  fire(window, "pointerup", 300, 55)
  expect(elsewhere.onDrop).toHaveBeenCalledExactlyOnceWith(document.getElementById("a"))
  expect(elsewhere.onEnd).toHaveBeenCalledOnce()
  expect(told).not.toHaveBeenCalled()
})

it("folds the groups to their headings while one is in the hand", () => {
  function Groups() {
    const { props } = useReorder({
      itemAt: (target) => target.closest("li"),
      among: rows,
      pictureOf: (item) => item.querySelector("b"),
      bodyOf: (item) => item.querySelector("p"),
      onReorder: told,
    })
    return (
      <ul {...props}>
        {["a", "b"].map((id) => (
          <li key={id} id={id}>
            <b>{id}</b>
            {id === "a" && <p>What it holds</p>}
          </li>
        ))}
      </ul>
    )
  }
  act(() => root.render(<Groups />))
  const body = host.querySelector("p")!
  fire(document.getElementById("b")!, "pointerdown", 50, 30)
  fire(window, "pointermove", 50, 5)
  expect(body.style.height).toBe("0px")
  // The empty place is the heading's, however much the group holds.
  expect(document.querySelector("[data-lifted]")).toBe(host.querySelector("#b b"))
  act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })))
  expect(body.getAttribute("style") || "").toBe("")
  expect(host.querySelector("ul")!.getAttribute("style") || "").toBe("")
  expect(document.querySelector("[data-lifted]")).toBeNull()
  expect(told).not.toHaveBeenCalled()
})
