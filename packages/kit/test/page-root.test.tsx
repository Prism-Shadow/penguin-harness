// @vitest-environment jsdom
/** What a Workbench page's root sets up around it (src/workbench/page-root.tsx). */
import { act } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useUnsavedChanges } from "../src/components/unsaved-changes"
import { createRoot } from "../src/workbench/page-root"

const parent = { postMessage: vi.fn() }
const said = () => parent.postMessage.mock.calls.map(([message]) => message)

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("parent", parent)
  document.body.innerHTML = "<div></div><div></div>"
})
afterEach(() => {
  vi.unstubAllGlobals()
  parent.postMessage.mockClear()
})

function Form({ dirty }: { dirty: boolean }) {
  useUnsavedChanges(dirty)
  return null
}

it("tells the app around it that something is unsaved, and that it no longer is, once each", async () => {
  const roots = [...document.querySelectorAll("div")].map((element) => createRoot(element))
  const show = (one: boolean, two: boolean) =>
    act(() => {
      roots[0]!.render(<Form dirty={one} />)
      roots[1]!.render(<Form dirty={two} />)
    })
  await show(false, false)
  expect(said()).toEqual([])
  await show(true, false)
  await show(true, true)
  await show(false, true)
  expect(said()).toEqual([{ type: "penguin:unsaved", unsaved: true }])
  await show(false, false)
  expect(said()).toHaveLength(2)
  expect(said()[1]).toEqual({ type: "penguin:unsaved", unsaved: false })

  await show(true, false)
  window.dispatchEvent(new Event("pagehide"))
  expect(said().at(-1)).toEqual({ type: "penguin:unsaved", unsaved: false })
  await act(() => roots.forEach((root) => root.unmount()))
})
