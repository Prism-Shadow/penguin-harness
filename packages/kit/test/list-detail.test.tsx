// @vitest-environment jsdom
/**
 * A list beside its page (list-detail.tsx).
 *
 * Given a narrow page, where one of the two shows at a time,
 * When a row is chosen,
 * Then the focus goes to the way back, and pressing that asks for the list and puts the focus on the
 *   row it was left from;
 * and a width that hides the row or the way back that has the focus hands it to the other one;
 * and side by side, where there is no way back to see, the focus stays where it is.
 */
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import {
  ListDetail,
  ListDetailBack,
  ListDetailContent,
  ListDetailList,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "../src"

let root: Root
let host: HTMLElement
let narrow = true
let resized = () => {}

function Page() {
  const [chosen, setChosen] = useState("a")
  const [open, setOpen] = useState(false)
  return (
    <ListDetail open={open} onOpenChange={setOpen}>
      <ListDetailList aria-label="Places">
        <SidebarMenu>
          {["a", "b"].map((id) => (
            <SidebarMenuItem key={id}>
              <SidebarMenuButton
                id={id}
                isActive={id === chosen}
                onClick={() => {
                  setChosen(id)
                  setOpen(true)
                }}
              >
                <span>{id}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </ListDetailList>
      <ListDetailContent>
        <ListDetailBack>Places</ListDetailBack>
        <input />
      </ListDetailContent>
    </ListDetail>
  )
}

const back = () => host.querySelector<HTMLElement>("[data-slot=list-detail-back]")!
const row = () => host.querySelector<HTMLElement>("#b")!

beforeEach(() => {
  Element.prototype.checkVisibility = function () {
    const at = this as Element
    if (at.matches("[data-slot=list-detail-back]")) return narrow
    return !(narrow && at.closest("[data-slot=list-detail][data-open] [data-slot=list-detail-list]"))
  }
  Element.prototype.getClientRects = function () {
    return ((this as Element).checkVisibility() ? [{}] : []) as unknown as DOMRectList
  }
  const Observer = globalThis.ResizeObserver
  vi.stubGlobal(
    "ResizeObserver",
    class extends (Observer ?? class { observe() {} unobserve() {} disconnect() {} }) {
      constructor(told: ResizeObserverCallback) {
        super(told)
        this.told = told
      }
      told: ResizeObserverCallback
      override observe(el: Element) {
        if (el.matches("[data-slot=list-detail]")) resized = () => this.told([], this)
      }
    },
  )
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  act(() => root.render(<Page />))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it("moves the focus to the way back, and from there to the row it was left from", () => {
  narrow = true
  row().focus()
  act(() => row().click())
  expect(document.activeElement).toBe(back())
  act(() => back().click())
  expect(host.querySelector("[data-slot=list-detail]")!.hasAttribute("data-open")).toBe(false)
  expect(document.activeElement).toBe(row())
})

it("keeps what was opened side by side when the page gets narrow, until the way back is pressed", () => {
  narrow = false
  const page = host.querySelector("[data-slot=list-detail]")!
  const field = host.querySelector("input")!
  expect(page.hasAttribute("data-open")).toBe(false)
  act(() => row().click())
  field.value = "typed"
  narrow = true
  expect(page.hasAttribute("data-open")).toBe(true)
  // One of the two is hidden by its class alone: nothing is drawn anew, and no word is lost.
  expect(host.querySelector("[data-slot=list-detail-list]")!.className).toContain("group-data-open/list-detail:hidden")
  expect(host.querySelector("[data-slot=list-detail-content]")!.className).toContain("group-not-data-open/list-detail:hidden")
  act(() => back().click())
  expect(page.hasAttribute("data-open")).toBe(false)
  expect(host.querySelector("input")).toBe(field)
  expect(field.value).toBe("typed")
})

it("leaves the focus on the row where both stand side by side", () => {
  narrow = false
  row().focus()
  act(() => row().click())
  expect(document.activeElement).toBe(row())
})

it("hands the focus on as the page's width hides the row, or the way back", () => {
  narrow = false
  row().focus()
  act(() => row().click())
  narrow = true
  act(() => resized())
  expect(document.activeElement).toBe(back())
  narrow = false
  act(() => resized())
  expect(document.activeElement).toBe(row())
})

it("leaves the focus where the person has put it since", () => {
  narrow = false
  act(() => row().click())
  row().focus()
  row().blur()
  narrow = true
  act(() => resized())
  expect(document.activeElement).toBe(document.body)
})
