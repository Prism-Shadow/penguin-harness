// @vitest-environment jsdom
// The parts the cards in a reply are made of: OptionList, Sparkline, ClockFace, Progress `variant`.
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { OptionList, OptionListItem, OptionListTitle } from "../src/components/option-list"

let host: HTMLElement
let root: Root
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const list = (props: React.ComponentProps<typeof OptionList>) => (
  <OptionList aria-label="Store" {...props}>
    <OptionListItem value="file">
      <OptionListTitle>One file</OptionListTitle>
    </OptionListItem>
    <OptionListItem value="server">
      <OptionListTitle>A server</OptionListTitle>
    </OptionListItem>
  </OptionList>
)
const rows = () => [...host.querySelectorAll<HTMLElement>("[data-slot=option-list-item]")]

it("picks at the press, one answer or several, and not while it is closed", () => {
  const pick = vi.fn()
  act(() => root.render(list({ onValueChange: pick })))
  act(() => rows()[1]!.click())
  expect(pick.mock.lastCall![0]).toEqual(["server"])
  act(() => rows()[0]!.click())
  expect(pick.mock.lastCall![0]).toEqual(["file"])

  act(() => root.render(<React.Fragment key="many">{list({ multiple: true, defaultValue: ["file"], onValueChange: pick })}</React.Fragment>))
  act(() => rows()[1]!.click())
  expect(pick.mock.lastCall![0]).toEqual(["file", "server"])

  pick.mockClear()
  act(() => root.render(<React.Fragment key="closed">{list({ disabled: true, value: ["server"], onValueChange: pick })}</React.Fragment>))
  act(() => rows()[0]!.click())
  expect(pick).not.toHaveBeenCalled()
  expect(rows()[1]!.getAttribute("aria-pressed")).toBe("true")
})
