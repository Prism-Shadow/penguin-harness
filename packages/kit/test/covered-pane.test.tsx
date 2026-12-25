// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it } from "vitest"
import { CoveredPane } from "../src/components/covered-pane"

// A cover over a pane: what is under it stays and can't be reached, and focus crosses with it.
let root: Root
let host: HTMLDivElement
const show = (node: React.ReactNode) => act(() => root.render(node))
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === name)!
const pane = (cover: React.ReactNode, props: Partial<React.ComponentProps<typeof CoveredPane>> = {}) => (
  <>
    <CoveredPane cover={cover} {...props}>
      <button>Save</button>
      <button>Other</button>
    </CoveredPane>
    <button>Outside</button>
  </>
)

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it("keeps what is under the cover mounted and out of reach", () => {
  show(pane(null))
  const save = button("Save")
  expect(save.closest("[inert]")).toBeNull()
  show(pane(<p>Away</p>))
  expect(button("Save")).toBe(save)
  expect(save.closest("[inert]")).not.toBeNull()
  expect(host.querySelector("[role=status]")!.textContent).toBe("Away")
})

it("moves focus to the cover's first control and gives it back", () => {
  show(pane(null))
  button("Save").focus()
  show(pane(<button>Reconnect</button>))
  expect(document.activeElement).toBe(button("Reconnect"))
  show(pane(null))
  expect(document.activeElement).toBe(button("Save"))
})

it("gives focus back where returnFocus says", () => {
  const props = { returnFocus: () => button("Other") }
  show(pane(null, props))
  button("Save").focus()
  show(pane(<button>Reconnect</button>, props))
  show(pane(null, props))
  expect(document.activeElement).toBe(button("Other"))
})

it("never takes focus from elsewhere on the page", () => {
  show(pane(null))
  button("Outside").focus()
  show(pane(<button>Reconnect</button>))
  expect(document.activeElement).toBe(button("Outside"))
  show(pane(null))
  expect(document.activeElement).toBe(button("Outside"))
})

it("hands focus to the next control when the cover drops the one that had it", () => {
  show(pane(<button key="a">Reconnect</button>))
  act(() => button("Reconnect").focus())
  show(pane(<button key="b">Stop</button>))
  expect(document.activeElement).toBe(button("Stop"))
})
