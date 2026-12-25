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

it("leaves the focus on the row where both stand side by side", () => {
  narrow = false
  row().focus()
  act(() => row().click())
  expect(document.activeElement).toBe(row())
})
