// @vitest-environment jsdom
// CreateMenu: one button, and under it the ways to make the thing.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { CreateMenu } from "../src/components/create-menu"
import { Popover, PopoverContent, PopoverTrigger } from "../src/components/popover"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLDivElement
const form = vi.fn()
const file = vi.fn()

const button = () => host.querySelector<HTMLButtonElement>("[data-slot=create-menu]")!
const ways = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]

beforeEach(async () => {
  form.mockClear()
  file.mockClear()
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  await act(async () =>
    root.render(
      <CreateMenu
        label="New agent"
        ways={[
          { key: "form", title: "Fill in a form", hint: "Name and plugins", hotkey: "n", disabled: true, onSelect: form },
          { key: "file", title: "Import a file", hotkey: "u", onSelect: file },
        ]}
      />
    )
  )
  await act(async () => button().click())
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

describe("CreateMenu", () => {
  it("names what it makes, and shows each way with its line", () => {
    expect(button().textContent).toBe("New agent")
    expect(ways()).toHaveLength(2)
    expect(ways()[0]!.querySelector("[data-slot=item-title]")!.textContent).toBe("Fill in a form")
    expect(ways()[0]!.querySelector("[data-slot=item-description]")!.textContent).toBe("Name and plugins")
    expect(ways()[1]!.querySelector("[data-slot=item-description]")).toBeNull()
  })

  it("runs the way that is pressed, and leaves one that is off alone", async () => {
    await act(async () => ways()[0]!.click())
    expect(form).not.toHaveBeenCalled()
    await act(async () => ways()[1]!.click())
    expect(file).toHaveBeenCalledOnce()
  })

  it("runs a way by its letter while the menu is open", async () => {
    await act(async () => {
      ways()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "u", bubbles: true, cancelable: true }))
    })
    expect(file).toHaveBeenCalledOnce()
  })

  it("opens from a popover, as from the more menu of a narrow page header, which stays", async () => {
    await act(async () =>
      root.render(
        <Popover>
          <PopoverTrigger data-testid="more">More</PopoverTrigger>
          <PopoverContent>
            <CreateMenu label="New agent" ways={[{ key: "file", title: "Import a file", onSelect: file }]} />
          </PopoverContent>
        </Popover>
      )
    )
    await act(async () => host.querySelector<HTMLElement>("[data-testid=more]")!.click())
    await act(async () => document.querySelector<HTMLElement>("[data-slot=create-menu]")!.click())
    expect(document.querySelector("[data-slot=create-menu]")).not.toBeNull()
    await act(async () => ways()[0]!.click())
    expect(file).toHaveBeenCalledOnce()
  })
})
