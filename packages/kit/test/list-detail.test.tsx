// @vitest-environment jsdom
/**
 * A list beside its page (list-detail.tsx).
 *
 * Given a narrow page, where one of the two shows at a time,
 * When a row is chosen,
 * Then the focus goes to the way back, and pressing that asks for the list and puts the focus on the
 *   row it was left from;
 * and side by side, where there is no way back to see, the focus stays where it is.
 */
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it } from "vitest"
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
    return !(this as Element).matches("[data-slot=list-detail-back]") || narrow
  }
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  act(() => root.render(<Page />))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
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
